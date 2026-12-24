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
3. O FastAPI valida o JWT (header `Authorization: Bearer ...` ou token na query/primeiro frame do WebSocket), executa regras de negócio em `services/` (ou diretamente nos routers de módulos compactos) e consulta/persiste via SQL explícito.
4. Uploads de imagem passam por validação real com `Pillow`, leitura opcional da data EXIF original (`exif_date` para o álbum de fotos), remoção de metadados sensíveis, redimensionamento/compressão para WebP (`max_width = 1600px`) e geração de miniatura (`max_width = 480px`) em `/data/uploads`. Há suporte a multipart (`/api/v1/uploads`) e fallback base64 (`/api/v1/uploads/base64`).
5. Uploads de áudio (notas de voz curtas de até 60s, limite de 6 MB) são validados por MIME/extensão e duração em `/api/v1/audio` e `/api/v1/audio/base64`, e gravados em `/data/uploads/audio/`.
6. Eventos em tempo real são distribuídos via `ConnectionManager` em memória do FastAPI para os clientes conectados — com exceção estrita de itens secretos de `wishlist_items`, que nunca geram broadcast.

---

## 3. Componentes e Responsabilidades

| Componente | Responsabilidade |
|---|---|
| `caddy` | Reverse proxy, headers de segurança, compressão, entrega do bundle estático Expo Web e proxy WebSocket. |
| `api` (FastAPI) | Autenticação JWT e refresh rotativo, CRUD de todos os módulos, processamento de imagens (`Pillow`), validação e entrega segura de áudio, 11 motores de jogos (`GAME_ENGINES`), retrospectivas, Caderno do Ano (HTML), arquivo legível (`.zip`), calendário unificado (com aniversários anuais de marcos passados), múltiplas listas, desejos, trilha sonora, viagens, reações, etiquetas transversais, busca global e broker WebSocket em memória. |
| `/data/app.db` | SQLite em modo WAL com `foreign_keys = ON`. Migrações versionadas de `001` a `016` executadas automaticamente no startup (`lifespan`). |
| `/data/uploads` | Arquivos `.webp` (principal e `_thumb`) em `avatars/`, `covers/`, `posts/`, `capsules/` e arquivos de áudio em `audio/`. |
| `ntfy` (opcional) | Serviço self-hosted sob o perfil Docker `ntfy` para notificações discretas sem Firebase/FCM. |
| `mobile` (Expo SDK 52) | Interface única para Android e Web seguindo exclusivamente o tema claro **Papel e Tinta**. Widgets nativos isolados em `src/widgets/`. |
| `scripts/backup.sh` | Backup atômico do SQLite via `.backup` + `PRAGMA integrity_check` + compactação tar.gz de `/data/uploads` com retenção configurável. |
| `scripts/deploy-release.sh` | Pipeline unificado de validação (`pytest`, `ruff`, `tsc`), export Expo Web, sincronização com o servidor, rebuild opcional da API (`--skip-api`) e publicação OTA no branch `preview` (`--skip-ota`). |

### Routers registrados no backend (`backend/app/main.py`)
`health`, `auth`, `uploads`, `audio`, `collections`, `posts`, `capsules`, `calendar`, `retrospectives`, `export_archive`, `milestones`, `places`, `photos`, `checklist`, `wishlist`, `soundtrack`, `trips`, `tags`, `search`, `games` e `ws`.

### Telas principais no frontend (`mobile/src/screens/`)
`LoginScreen`, `FeedScreen`, `PhotosScreen`, `CollectionsScreen`, `ChecklistScreen`, `CalendarScreen`, `CapsulesScreen`, `GamesScreen`, `PlacesScreen`, `MilestonesScreen`, `RetrospectivesScreen`, `WishlistScreen`, `SoundtrackScreen`, `TripsScreen` e `ProfileScreen`.

- **Desktop / Web (`width > 768`):** 7 abas principais no topo (`Diário`, `Fotos`, `Estante`, `Lista`, `Agenda`, `Cápsulas`, `Jogos`) mais o botão **`MAIS`** abrindo modal com `Lugares`, `Marcos`, `Edições`, `Desejos`, `Trilha`, `Viagens` e `Perfil`.
- **Mobile:** 4 abas primárias (`Diário`, `Estante`, `Jogos`, `Cápsulas`) mais o menu `Mais` (`Agenda`, `Fotos`, `Lista`, `Lugares`, `Viagens`, `Marcos`, `Edições`, `Desejos`, `Trilha`, `Perfil`).

---

## 4. Arquitetura de Jogos Plugáveis (`GAME_ENGINES`)

O módulo de jogos não cria tabelas nem rotas específicas por jogo e permanece estável na Fase 15 (**sem novos jogos**):
- Todos os jogos compartilham as tabelas genéricas `games` e `game_moves` (migração `002_pluggable_games.sql`).
- Cada jogo implementa a interface `GameEngine` (`backend/app/games/base.py`) e é registrado em `GAME_ENGINES` (`backend/app/games/registry.py`).
- Há **11 motores oficiais registrados**:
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
- Para jogos com informação privada (`battleship`, `hangman`, `drawguess`), tanto `GET /api/v1/games/{game_id}` quanto o broadcast WebSocket (`game.moved`) mascaram o estado secreto antes de enviar.

---

## 5. Agregação de Módulos da Fase 15

- **Múltiplas listas (`checklist_lists`):** a aba Lista deixou de ser única. Na primeira leitura, o backend garante a existência de uma lista padrão (`Geral`, cor `#B85D43`) e vincula itens legados com `list_id IS NULL`. Cada viagem criada com `create_checklist = true` pode gerar automaticamente uma lista vinculada (`Viagem: <título>`).
- **Diário de viagens (`trips`):** não duplica fotos, posts ou lugares. Os detalhes de viagem (`GET /api/v1/trips/{trip_id}`) agregam dinamicamente registros de `photos`, `posts` e `v_place_stats` cuja data esteja entre `start_date` e `end_date`, além dos itens da lista vinculada em `checklist_items`.
- **Etiquetas transversais (`entity_tags`):** tabela polimórfica (`entity_type IN ('post', 'photo', 'item')`) compartilhada entre Diário, Álbum de Fotos e Estante, permitindo filtragem unificada via `GET /api/v1/search?tag=`.
- **Reações discretas e fixação no widget (`post_reactions`):** toggle idempotente em `POST /api/v1/posts/{id}/reactions` (`heart`, `bookmark`, `quote`) com broadcast `post.updated`, e ação dedicada `POST /api/v1/posts/{id}/pin-widget` para destacar qualquer registro diretamente em `widget_state`.
- **Aniversários anuais na Agenda:** `GET /api/v1/calendar` projeta automaticamente marcos `past` e `recurring_annual` em anos subsequentes (`Aniversário de 1 ano`, `2 anos`, etc.), ajustando datas como 29 de fevereiro para o último dia do mês em anos não bissextos.

---

## 6. Estratégia de Sincronização dos Widgets (Tela Inicial)

Os widgets nativos Android (`react-native-android-widget`) usam estratégia híbrida de **evento em tempo real + fallback de polling**:

- **`CoupleNoteWidget`:** exibe o último recado, foto ou rabisco enviado ao widget (`GET /api/v1/widget/latest`).
- **`MilestonesWidget`:** exibe a contagem regressiva do próximo marco ou dias juntos a partir de `/api/v1/milestones`.

Fluxo:
1. Quando um post é criado/atualizado com `send_to_widget = true` ou fixado via `POST /api/v1/posts/{id}/pin-widget`, o backend atualiza `widget_state` (slots `latest_any`, `latest_partner_a`, `latest_partner_b`) e emite `widget.updated` via WebSocket.
2. **Push opcional:** se `EXPO_PUSH_ENABLED=true`, o `PushNotificationService` envia push data-only sem expor texto sensível; se `NTFY_URL` / `NTFY_ENABLED` estiver ativo, o `NtfyService` publica notificação discreta no tópico privado.
3. **Fallback de polling e cache local:** os widgets respeitam `updatePeriodMillis` do Android (`1800000` ms para `CoupleNoteWidget`, `3600000` ms para `MilestonesWidget`), oferecem atualização ao abrir o app em foreground e preservam o último estado em cache local caso a VPN esteja offline.
4. **Notas de voz nativas e OTA:** o app usa `expo-av` (gravação/reprodução de áudio), `expo-file-system` (cache e upload/download local) e `expo-updates` (OTA no branch `preview`). Alterações que envolvem módulos nativos, permissões em `app.json` ou widgets exigem novo `eas build --platform android --profile preview`.

---

## 7. Segurança, Cápsula do Tempo e Desejos Secretos

A garantia de sigilo é **estritamente do servidor**:
- **Cápsula do Tempo:** `time_capsules` armazena `release_at` em UTC. A view SQL `v_time_capsules_public` mascara `payload_text`, `payload_json`, `photo_upload_id` e `audio_upload_id` com `NULL` enquanto `release_at > now_utc`. Tanto `GET /api/v1/uploads/{upload_id}` quanto `GET /api/v1/audio/{audio_id}` retornam `403 CAPSULE_LOCKED` se a mídia pertencer a cápsula ainda lacrada.
- **Lista de Desejos secreta:** registros de `wishlist_items` com `is_secret = 1` são filtrados em todas as leituras (`is_secret = 0 OR created_by = ?`), retornam `404` em `PATCH`/`DELETE` para o outro parceiro e **nunca** disparam broadcast `wishlist.updated` no WebSocket (inclusive na transição de secreto para público ou vice-versa).
- **Exportação legível `.zip`:** a rota `GET /api/v1/export/archive.zip` (`export_archive.py`) exclui cápsulas lacradas e desejos secretos pertencentes ao outro parceiro.
- **Credenciais e sessões:** senhas armazenadas com hash Argon2id; refresh tokens persistidos apenas como hash SHA-256 com rotação a cada uso e limpeza automática de expirados no startup.
- **Status do dia:** `users.status_note` + `status_updated_at` seguem janela diária no fuso `America/Sao_Paulo`.
- **Segredos fora do repositório:** nenhum segredo, token ou IP pessoal é versionado; o script de deploy carrega variáveis opcionalmente de `~/.config/diario-release.env`.

---

## 8. Design Agnóstico para Self-Hosting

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

## 9. Decisões Técnicas e Trade-offs

| Decisão | Alternativa considerada | Motivo da escolha | Trade-off aceito |
|---|---|---|---|
| **SQLite em modo WAL** | PostgreSQL | Zero serviço extra, baixo uso de RAM, backup atômico em arquivo único, ideal para 2 usuários. | Um escritor por vez (mitigado com `busy_timeout = 5000` e transações curtas). |
| **SQL explícito e Pydantic** | ORM (SQLAlchemy/Tortoise) | Controle total sobre views de mascaramento, queries agregadas e zero overhead. | Mais SQL manual. |
| **WebSocket em memória** | Redis Pub/Sub | Dispensa serviço adicional; processo único do Uvicorn atende perfeitamente 2 clientes. | Não escala horizontalmente entre múltiplos workers. |
| **Uploads em disco (Pillow + áudio)** | MinIO / S3 | Sem infraestrutura extra, WebP otimizado, remoção de EXIF e validação de áudio local. | Backup precisa incluir `/data/uploads` além de `app.db`. |
| **Motores plugáveis de jogos** | Tabelas/rotas por jogo | Adicionar um novo jogo exige apenas registrar uma classe `GameEngine`. | Estado de cada jogo fica serializado em JSON dentro de `games.state_json`. |
| **Viagens e Calendário agregados sob demanda** | Tabelas duplicadas | `trips` e `calendar_events` guardam apenas metadados próprios; fotos, posts, lugares, marcos e cápsulas são cruzados na leitura. | Queries de leitura consolidam múltiplas tabelas. |
| **Etiquetas polimórficas (`entity_tags`)** | Tabelas de tags separadas | Uma única tabela e API para `post`, `photo` e `item`, facilitando busca cruzada `?tag=`. | Validação de existência da entidade feita na aplicação (sem FK física polimórfica). |
| **Limite estrito de 2 usuários** | Multi-tenant | Elimina complexidade de convites, grupos e isolamento entre contas. | Cada casal sobe sua própria instância. |
