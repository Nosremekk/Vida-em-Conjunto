# 01 — Arquitetura do Sistema

## 1. Visão Geral

O **Diário — Vida em Conjunto** é um aplicativo e site privado para um casal (exatamente 2 usuários: `partner_a` e `partner_b`), projetado para rodar em **self-hosting** em uma VPS Linux acessível via VPN/Tailscale, com configuração 100% agnóstica para futura publicação open-source.

### Princípios arquiteturais
- **Simplicidade operacional:** 2 contêineres principais (`caddy` e `api`), com serviço opcional `ntfy` sob o perfil Docker `ntfy`. Consumo alvo inferior a 400 MB de RAM em idle e abaixo de 1 GB em pico.
- **Zero dependências externas obrigatórias:** não requer PostgreSQL, Redis, S3, Firebase ou APIs pagas.
- **Portabilidade total:** tudo é parametrizado via `.env`; dados persistentes ficam isolados em um único volume (`/data`).
- **Mobile e Web em codebase único:** Expo SDK 52 / React Native gera tanto o bundle estático Expo Web quanto o APK Android (com widgets nativos via `react-native-android-widget`, notas de voz nativas via `expo-av` e atualizações OTA via `expo-updates`), mantendo fronteiras limpas para futura extensão iOS (WidgetKit).

---

## 2. Diagrama de Fluxos

```mermaid
flowchart LR
    subgraph Clientes
        A["App Android (Expo SDK 52 + Widgets + OTA)"]
        W["Navegador (Expo Web)"]
    end

    subgraph Rede["Rede Privada (Tailscale / VPN)"]
        C["Caddy (Reverse Proxy + HTTPS + Static Web)"]
    end

    subgraph Host["Contêiner Backend"]
        API["FastAPI (Python 3.12)\nREST /api/v1 + WS /ws/v1"]
        IMG["Pillow\n(WebP + Thumb + Data EXIF + Strip EXIF)"]
        ENG["GAME_ENGINES\n(11 motores plugáveis)"]
        NTFY["NtfyService / PushService\n(opcionais)"]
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
    API --> ENG
    API --> NTFY
    API <-->|"SQL explícito"| DB
    IMG --> UP
    API --> UP
```

### Fluxo de requisição típica
1. O cliente (App Android ou Expo Web) acessa o endereço configurado no Caddy.
2. O Caddy termina TLS (quando habilitado no `.env`), serve o bundle estático de `mobile/dist/` e encaminha `/api/v1/*` e `/ws/v1` para o FastAPI.
3. O FastAPI valida o JWT (header `Authorization: Bearer ...` ou token na query/primeiro frame do WebSocket), executa regras de negócio em `services/` e consulta/persiste via SQL explícito em `repositories/`.
4. Uploads de imagem passam por validação real com `Pillow`, leitura opcional da data EXIF original (`exif_date` para o álbum de fotos), remoção de metadados sensíveis, redimensionamento/compressão para WebP (`max_width = 1600px`) e geração de miniatura (`max_width = 480px`) em `/data/uploads`. Há suporte a multipart (`/api/v1/uploads`) e fallback base64 (`/api/v1/uploads/base64`).
5. Uploads de áudio (notas de voz curtas de até 60s, limite de 6 MB) são validados por MIME/extensão e duração em `/api/v1/audio` e `/api/v1/audio/base64`, e gravados em `/data/uploads/audio/`.
6. Eventos em tempo real são distribuídos via `ConnectionManager` em memória do FastAPI para os clientes conectados.

---

## 3. Componentes e Responsabilidades

| Componente | Responsabilidade |
|---|---|
| `caddy` | Reverse proxy, headers de segurança, compressão, entrega do bundle estático Expo Web e proxy WebSocket. |
| `api` (FastAPI) | Autenticação JWT e refresh rotativo, CRUD de todos os módulos, processamento de imagens (`Pillow`), validação e entrega segura de áudio, 11 motores de jogos (`GAME_ENGINES`), retrospectivas, Caderno do Ano (HTML), calendário unificado, busca global e broker WebSocket em memória. |
| `/data/app.db` | SQLite em modo WAL com `foreign_keys = ON`. Migrações versionadas de `001` a `010` executadas automaticamente no startup (`lifespan`). |
| `/data/uploads` | Arquivos `.webp` (principal e `_thumb`) em `avatars/`, `covers/`, `posts/`, `capsules/` e arquivos de áudio em `audio/`. |
| `ntfy` (opcional) | Serviço self-hosted sob o perfil Docker `ntfy` para notificações discretas sem Firebase/FCM. |
| `mobile` (Expo SDK 52) | Interface única para Android e Web seguindo exclusivamente o tema claro **Papel e Tinta**. Widgets nativos isolados em `src/widgets/`. |
| `scripts/backup.sh` | Backup atômico do SQLite via `.backup` + `PRAGMA integrity_check` + compactação tar.gz de `/data/uploads` com retenção configurável. |
| `scripts/deploy-release.sh` | Pipeline unificado de validação (`pytest`, `ruff`, `tsc`), export Expo Web, sincronização com o servidor, rebuild opcional da API (`--skip-api`) e publicação OTA no branch `preview` (`--skip-ota`). |

### Routers registrados no backend (`backend/app/main.py`)
`health`, `auth`, `uploads`, `audio`, `collections`, `posts`, `capsules`, `calendar`, `retrospectives`, `milestones`, `places`, `photos`, `checklist`, `search`, `games` e `ws`.

---

## 4. Arquitetura de Jogos Plugáveis (`GAME_ENGINES`)

O módulo de jogos não cria tabelas nem rotas específicas por jogo:
- Todos os jogos compartilham as tabelas genéricas `games` e `game_moves` (migração `002_pluggable_games.sql`).
- Cada jogo implementa a interface `GameEngine` (`backend/app/games/base.py`) e é registrado em `GAME_ENGINES` (`backend/app/games/registry.py`).
- Atualmente há **11 motores oficiais registrados**:
  - `chess` (Xadrez — `python-chess`, FEN/PGN)
  - `checkers` (Dama)
  - `tictactoe` (Jogo da Velha)
  - `battleship` (Batalha Naval — com ocultação de frota por jogador)
  - `quiz` (Quiz — resposta secreta ocultada até o parceiro responder)
  - `sudoku` (Sudoku cooperativo com lápis, desfazer e dicas)
  - `termo` (Termo cooperativo, diário e livre)
  - `hangman` (Forca — com ocultação da palavra secreta)
  - `crossword` (Palavras Cruzadas cooperativas `5x5`, `7x7` e `9x9`)
  - `stop` (Stop síncrono em tempo real com categorias customizáveis)
  - `drawguess` (Desenho e Adivinha — com ocultação da palavra secreta para quem adivinha)
- O arquivo `backend/app/games/connect4_engine.py` existe no repositório como legado não registrado em `GAME_ENGINES`.
- Para jogos com informação privada (`battleship`, `hangman`, `drawguess`), tanto `GET /api/v1/games/{game_id}` quanto o broadcast WebSocket (`game.moved`) mascaram o estado secreto antes de enviar.

---

## 5. Estratégia de Sincronização dos Widgets (Tela Inicial)

Os widgets nativos Android (`react-native-android-widget`) usam estratégia híbrida de **evento em tempo real + fallback de polling**:

- **`CoupleNoteWidget`:** exibe o último recado, foto ou rabisco enviado ao widget (`GET /api/v1/widget/latest`).
- **`MilestonesWidget`:** exibe a contagem regressiva do próximo marco ou dias juntos a partir de `/api/v1/milestones`.

Fluxo:
1. Quando um post é criado/atualizado com `send_to_widget = true`, o backend atualiza `widget_state` (slots `latest_any`, `latest_partner_a`, `latest_partner_b`) e emite `widget.updated` via WebSocket.
2. **Push opcional:** se `EXPO_PUSH_ENABLED=true`, o `PushNotificationService` envia push data-only sem expor texto sensível; se `NTFY_URL` / `NTFY_ENABLED` estiver ativo, o `NtfyService` publica notificação discreta no tópico privado.
3. **Fallback de polling e cache local:** os widgets respeitam `updatePeriodMillis` do Android (`1800000` ms para `CoupleNoteWidget`, `3600000` ms para `MilestonesWidget`), oferecem atualização ao abrir o app em foreground e preservam o último estado em cache local caso a VPN esteja offline.
4. **Notas de voz nativas e OTA:** o app usa `expo-av` (gravação/reprodução de áudio), `expo-file-system` (cache e upload/download local) e `expo-updates` (OTA no branch `preview`). Alterações que envolvem módulos nativos, permissões em `app.json` (como `expo-av` e microfone) ou widgets exigem novo `eas build --platform android --profile preview`.

---

## 6. Segurança e Cápsula do Tempo

A garantia de sigilo das cápsulas lacradas é **estritamente do servidor**:
- `time_capsules` armazena `release_at` em UTC.
- A view SQL `v_time_capsules_public` mascara `payload_text`, `payload_json`, `photo_upload_id` e `audio_upload_id` com `NULL` enquanto `release_at > now_utc`.
- `GET /api/v1/uploads/{upload_id}` verifica se a imagem pertence a cápsula lacrada e retorna `403 CAPSULE_LOCKED`.
- `GET /api/v1/audio/{audio_id}` faz a mesma verificação para notas de voz e retorna `403 CAPSULE_LOCKED`.
- Senhas são armazenadas com hash Argon2id; refresh tokens são persistidos apenas como hash SHA-256 com rotação a cada uso e limpeza automática de expirados no startup.
- Nota de status do dia (`users.status_note` + `status_updated_at`) segue janela diária no fuso `America/Sao_Paulo`.
- Nenhum segredo, token ou IP pessoal é versionado no repositório; o script de deploy carrega credenciais opcionalmente de `~/.config/diario-release.env`.

---

## 7. Design Agnóstico para Self-Hosting

- `compose.yaml` usa volumes relativos/nomeados e variáveis `${VAR}`.
- `Caddyfile` lê `{$APP_DOMAIN}` (padrão `:80` para rede privada/VPN).
- Principais variáveis em `.env`:
  - `APP_DOMAIN`, `APP_ENV`, `TIMEZONE`
  - `JWT_SECRET_KEY`, `JWT_ACCESS_MINUTES`, `JWT_REFRESH_DAYS`
  - `PARTNER_A_USERNAME`, `PARTNER_A_DISPLAY_NAME`, `PARTNER_A_PASSWORD`, `PARTNER_A_ACCENT_COLOR`
  - `PARTNER_B_USERNAME`, `PARTNER_B_DISPLAY_NAME`, `PARTNER_B_PASSWORD`, `PARTNER_B_ACCENT_COLOR`
  - `DATA_DIR`, `MAX_UPLOAD_MB`, `CORS_ORIGINS`
  - `EXPO_PUSH_ENABLED`, `NTFY_ENABLED`, `NTFY_URL`, `NTFY_BASE_URL`, `NTFY_TOPIC`, `NTFY_TOKEN`
  - `BACKUP_RETENTION_DAYS`
- Compatível com `docker compose up -d` e `podman compose up -d`.

---

## 8. Decisões Técnicas e Trade-offs

| Decisão | Alternativa considerada | Motivo da escolha | Trade-off aceito |
|---|---|---|---|
| **SQLite em modo WAL** | PostgreSQL | Zero serviço extra, baixo uso de RAM, backup atômico em arquivo único, ideal para 2 usuários. | Um escritor por vez (mitigado com `busy_timeout = 5000` e transações curtas). |
| **SQL explícito e Pydantic** | ORM (SQLAlchemy/Tortoise) | Controle total sobre views de mascaramento, queries agregadas e zero overhead. | Mais SQL manual nos repositories. |
| **WebSocket em memória** | Redis Pub/Sub | Dispensa serviço adicional; processo único do Uvicorn atende perfeitamente 2 clientes. | Não escala horizontalmente entre múltiplos workers. |
| **Uploads em disco (Pillow + áudio)** | MinIO / S3 | Sem infraestrutura extra, WebP otimizado, remoção de EXIF e validação de áudio local. | Backup precisa incluir `/data/uploads` além de `app.db`. |
| **Motores plugáveis de jogos** | Tabelas/rotas por jogo | Adicionar um novo jogo exige apenas registrar uma classe `GameEngine`. | Estado de cada jogo fica serializado em JSON dentro de `games.state_json`. |
| **Calendário unificado sob demanda** | Tabela duplicada de eventos | `calendar_events` guarda apenas compromissos próprios; marcos, cápsulas, planejador e lugares são mesclados na leitura. | Query de leitura consolida múltiplas fontes por mês. |
| **Retrospectivas e Caderno do Ano sob demanda** | Tabelas pré-agregadas | Volume de dados de um casal é pequeno; queries indexadas respondem rápido e refletem edições imediatas. | Requer índices compostos em datas e favoritos. |
| **Limite estrito de 2 usuários** | Multi-tenant | Elimina complexidade de convites, grupos e isolamento entre contas. | Cada casal sobe sua própria instância. |
