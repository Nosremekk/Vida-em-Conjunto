# 01 — Arquitetura do Sistema

## 1. Visão Geral

O projeto é um aplicativo e site privado para um casal (exatamente 2 usuários: `partner_a` e `partner_b`), projetado para rodar em **self-hosting** dentro de uma VPS Linux acessível via VPN/Tailscale, mantendo configuração 100% agnóstica para futura publicação open-source no GitHub.

### Princípios arquiteturais
- **Simplicidade operacional:** 3 contêineres leves (`caddy`, `api`, e opcionalmente `web` estático servido pelo próprio Caddy). Consumo alvo: `< 400 MB` de RAM em idle e `< 1 GB` em pico.
- **Zero dependências externas obrigatórias:** não requer Postgres, Redis, S3 ou APIs pagas.
- **Portabilidade total:** tudo é parametrizado por `.env`; dados persistentes ficam isolados em um único volume (`/data`).
- **Mobile + Web em codebase único:** Expo / React Native gera tanto o bundle Expo Web quanto o APK Android (com widget nativo via `react-native-android-widget`), mantendo fronteiras limpas para futura extensão iOS (WidgetKit).

---

## 2. Diagrama de Fluxos

```mermaid
flowchart LR
    subgraph Clientes
        A["App Android (Expo + Widget Nativo)"]
        W["Navegador (Expo Web)"]
    end

    subgraph Rede["Rede Privada (Tailscale / VPN)"]
        C["Caddy (Reverse Proxy + HTTPS + Static Web)"]
    end

    subgraph Host["Contêiner Backend"]
        API["FastAPI (Python 3.12)\nREST /api/v1 + WS /ws/v1"]
        IMG["Pillow\n(WebP + Thumb + Strip EXIF)"]
        CHS["python-chess\n(Validação FEN/PGN)"]
    end

    subgraph Persistente["Volume /data"]
        DB[("SQLite WAL\n/data/app.db")]
        UP[("Uploads Locais\n/data/uploads")]
    end

    A <-->|"HTTPS / WSS"| C
    W <-->|"HTTPS / WSS"| C
    C -->|"/api/v1, /ws/v1"| API
    C -->|"/*"| W
    API --> IMG
    API --> CHS
    API <-->|"SQL explícito"| DB
    IMG --> UP
    API --> UP
```

### Fluxo de requisição típica
1. O cliente (App Android ou Expo Web) acessa o domínio/IP configurado no Caddy.
2. O Caddy termina TLS (quando habilitado no `.env`), serve os arquivos estáticos do Expo Web e encaminha `/api/v1/*` e `/ws/v1` para o FastAPI.
3. O FastAPI valida o JWT (HTTP `Authorization: Bearer ...` ou token na query/subprotocolo do WebSocket), executa regras de negócio em `services/` e consulta/persiste via SQL explícito em `repositories/`.
4. Uploads de imagem passam por validação real com `Pillow`, remoção de metadados EXIF, compressão para WebP (`max_width = 1600px`) e geração de miniatura (`max_width = 480px`) em `/data/uploads`.
5. Eventos em tempo real (lance de xadrez, novo recado, atualização de widget) são publicados via `ConnectionManager` em memória do FastAPI para o outro parceiro conectado.

---

## 3. Componentes e Responsabilidades

| Componente | Responsabilidade |
|---|---|
| `caddy` | Reverse proxy, headers de segurança, compressão (`zstd`/`gzip`), entrega dos arquivos estáticos do Expo Web e encaminhamento WebSocket. |
| `api` (FastAPI) | Autenticação JWT/refresh, CRUD de coleções/itens/feed/recados/cápsulas, processamento de imagens (`Pillow`), motor de validação de xadrez (`python-chess`), agregações de retrospectiva e broker WebSocket em memória. |
| `/data/app.db` | SQLite em modo WAL com `foreign_keys = ON`. Armazena todos os metadados, usuários, jogos e histórico. |
| `/data/uploads` | Armazena arquivos `.webp` (original redimensionado e thumbnail), organizados em subpastas (`covers/`, `posts/`, `capsules/`, `avatars/`). |
| `mobile` (Expo) | Interface única para Android e Web seguindo `docs/05-design-system.md`. Módulo isolado em `src/widgets/` para o widget Android. |
| `scripts/backup.sh` | Rotina agendável (cron/systemd timer) para backup atômico do SQLite via `.backup` + compactação de `/data/uploads`. |

---

## 4. Estratégia de Sincronização dos Widgets (Tela Inicial)

Como o app roda em rede privada (Tailscale/VPN) e deve funcionar sem depender de serviços pagos, a atualização dos widgets segue uma estratégia híbrida de **push + fallback de polling**:

1. **Disparo no backend:** quando um post ou recado é salvo com `send_to_widget = true`, o backend atualiza a tabela `widget_state` (slots `latest_any` e `latest_partner_a`/`latest_partner_b`) e emite o evento WebSocket `widget.updated`.
2. **Push opcional (melhor esforço):**
   - Se `EXPO_PUSH_ENABLED=true` e o parceiro possuir token em `device_push_tokens`, o backend envia uma notificação *data-only* leve (sem expor conteúdo sensível no payload de push — apenas `slot`, `post_id` e `updated_at`) via Expo Push Service.
   - Se o ambiente estiver 100% offline/air-gapped (`EXPO_PUSH_ENABLED=false`), nenhum tráfego sai para fora da VPN.
3. **Fallback de polling (garantia):**
   - No Android (`react-native-android-widget`), o `widgetTaskHandler` executa atualização periódica configurada em `updatePeriodMillis` (padrão recomendado: 30 minutos pelo limite do Android) + botão discreto de atualização manual no próprio widget + refresh imediato quando o app entra em foreground.
   - O widget consome exclusivamente `GET /api/v1/widget/latest`, que responde em `< 15 ms` lendo `widget_state`.
   - O widget mantém o último estado renderizado em cache local seguro (`AsyncStorage`/storage nativo) caso a VPN/Tailscale esteja temporariamente desconectada.
4. **Preparação para iOS futuro:**
   - O contrato `GET /api/v1/widget/latest` e o modelo de dados (`WidgetPayload`) são independentes de plataforma.
   - Na futura extensão iOS (WidgetKit), basta adicionar um target Swift que leia o mesmo endpoint via App Groups/token compartilhado, sem alterar o backend.

---

## 5. Estratégia de Cápsula do Tempo

A garantia de que o conteúdo só aparece após `release_at` é **exclusivamente do backend**:
- `time_capsules` armazena o conteúdo e o timestamp `release_at` em UTC.
- Uma view SQL (`v_time_capsules_public`) mascara `payload_text`, `payload_json` e `photo_upload_id` com `NULL` enquanto `release_at > now_utc`.
- `GET /api/v1/uploads/{id}` verifica explicitamente se o `upload_id` está vinculado a uma cápsula ainda bloqueada; em caso positivo, retorna `403 Forbidden`.
- Mesmo o autor da cápsula, uma vez lacrada, só recebe os metadados de contagem regressiva até a data de liberação (evita spoilers acidentais e mantém a simplicidade de regras).

---

## 6. Design Agnóstico para GitHub / Docker (Self-Hosting)

Para permitir futura publicação open-source sem vazar dados pessoais:
- `compose.yaml` usa exclusivamente volumes relativos/nomeados (`./data:/data` ou volume Docker `app_data:/data`) e variáveis `${VAR}`.
- `Caddyfile` lê `{$APP_DOMAIN}` (padrão `:80` para uso local/VPN sem domínio público).
- `.env.example` documenta todas as variáveis com placeholders seguros:
  - `APP_DOMAIN`, `APP_ENV`, `TIMEZONE`
  - `JWT_SECRET_KEY`, `JWT_ACCESS_MINUTES`, `JWT_REFRESH_DAYS`
  - `PARTNER_A_USERNAME`, `PARTNER_A_DISPLAY_NAME`, `PARTNER_A_PASSWORD`
  - `PARTNER_B_USERNAME`, `PARTNER_B_DISPLAY_NAME`, `PARTNER_B_PASSWORD`
  - `DATA_DIR`, `MAX_UPLOAD_MB`, `CORS_ORIGINS`
  - `EXPO_PUSH_ENABLED` (padrão `false`)
  - `BACKUP_RETENTION_DAYS`
- Compatível tanto com `docker compose up -d` quanto com `podman compose up -d`.

---

## 7. Decisões Técnicas e Trade-offs

| Decisão | Alternativa considerada | Motivo da escolha | Trade-off aceito |
|---|---|---|---|
| **SQLite em modo WAL** | PostgreSQL | Zero serviço extra, `< 20 MB` de RAM, backup em um único arquivo, ideal para 2 usuários e baixo volume de escrita. | Apenas 1 escritor por vez (totalmente aceitável para 2 pessoas; mitigado com `busy_timeout = 5000` e transações curtas). |
| **SQL explícito + Pydantic** | SQLAlchemy / Tortoise ORM | Controle total sobre queries, views de mascaramento da cápsula e zero abstração opaca ou overhead. | Um pouco mais de código SQL manual nos repositories. |
| **WebSocket em memória no FastAPI** | Redis Pub/Sub | Elimina container e dependência extra; processo único do Uvicorn (`--workers 1`) é mais que suficiente para 2 clientes. | Não escala horizontalmente em múltiplos workers/nós (não é objetivo deste projeto). |
| **Uploads em disco + Pillow (WebP)** | MinIO / S3 | Sem infraestrutura adicional, compressão eficiente e remoção automática de EXIF antes de salvar. | Backup precisa incluir a pasta `/data/uploads` além do `app.db`. |
| **Push opcional + Polling no widget** | Apenas FCM/Expo Push obrigatório | Funciona 100% dentro da Tailscale/VPN sem depender de nuvem externa quando desligado. | Sem push, a atualização automática no widget segue a janela do sistema operacional (~30 min) ou toque manual. |
| **Retrospectivas calculadas sob demanda** | Tabela pré-agregada com cron | Dataset pequeno (centenas/poucos milhares de itens); queries parametrizadas rodam em milissegundos e sempre refletem edições recentes. | Se o acervo crescer para dezenas de milhares de itens em décadas, índices compostos já cobrem bem. |
| **Estática/Web servida pelo Caddy** | Container Node separado em produção | Economiza RAM e reduz superfície de falha; Expo Web exporta HTML/JS/CSS estáticos puros. | Mudanças no frontend exigem rebuild do bundle estático. |
| **Limite estrito de 2 usuários** | Multi-tenant / múltiplos casais | Reduz drasticamente complexidade de permissões, convites e isolamento de dados. | Se um terceiro casal quiser usar, deve subir sua própria instância Docker (alinhado ao modelo self-hosted). |
