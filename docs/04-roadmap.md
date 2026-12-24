# 04 — Roadmap de Implementação

Este documento registra a evolução real do **Diário — Vida em Conjunto** entre as Fases 1 e 14.

---

## Fases 1 a 6 — Fundação, Núcleo Editorial e Primeiro Jogo
- **Fase 1 — Infraestrutura, Setup e Autenticação:** estrutura `backend/`, `mobile/`, `scripts/`, `compose.yaml`, `Caddyfile`, `.env.example`, SQLite em modo WAL com migração `001_initial.sql`, limite estrito de 2 usuários (`trg_users_max_two`), Argon2id, JWT, refresh rotativo e tema claro base **Papel e Tinta**.
- **Fase 2 — Uploads (`Pillow`), Coleções Dinâmicas e Planejador:** `POST /api/v1/uploads` (WebP, thumbnail e strip de EXIF), CRUD de `collections` e `collection_items`, `v_collection_item_stats`, histórico `collection_item_history` e endpoint `/planner` com bloqueio `403` para edição cruzada de notas/resenhas.
- **Fase 3 — Feed, Recados e WebSocket Base:** endpoints de `posts` (`diary` e `note`), `post_comments`, `widget_state` e WebSocket `/ws/v1` com eventos `post.created` e `widget.updated`.
- **Fase 4 — Cápsula do Tempo:** endpoints `/api/v1/capsules` apoiados na view `v_time_capsules_public` e trava `403 CAPSULE_LOCKED` no acesso direto a uploads lacrados.
- **Fase 5 — Retrospectivas Configuráveis:** endpoint `GET /api/v1/retrospectives` (`weekly`, `monthly`, `semiannual`, `annual`, `custom`) com top notas e maiores divergências.
- **Fase 6 — Arquitetura Plugável de Jogos e Xadrez:** migração `002_pluggable_games.sql`, interface `GameEngine`, registro `GAME_ENGINES` e primeiro motor oficial (`chess` com `python-chess`, FEN/PGN e suporte em tempo real via WebSocket).

---

## Fases 7 a 10 — Widgets Nativos, Expansão de Jogos e Cadernos do Casal
- **Fase 7 — Widgets Nativos Android, Backup e Deploy:** `CoupleNoteWidget` e `MilestonesWidget` (`react-native-android-widget`), suporte opcional a push/notificações `ntfy` self-hosted, `scripts/backup.sh` (backup atômico WAL + uploads) e pipeline de deploy.
- **Fase 8 — Novos Jogos e Polimento de Turnos:** adição de motores plugáveis ao `GAME_ENGINES`: `tictactoe` (Jogo da Velha), `checkers` (Dama), `quiz` (Quiz com resposta secreta), `sudoku` (cooperativo com modo lápis, desfazer e dicas), `termo` (cooperativo, diário e livre) e `battleship` (Batalha Naval com ocultação de frota). *(O arquivo `connect4_engine.py` permaneceu fora do registro oficial.)*
- **Fase 9 — Datas e Marcos e Caderno de Lugares:** migração `003_milestones_and_places.sql` (`milestones`, `places`, `v_place_stats`) e telas dedicadas de Marcos e Lugares.
- **Fase 10 — Lista Compartilhada, Busca Global, Rabiscos e Status do Dia:** migração `004_checklist.sql` (`checklist_items` com tempo real `checklist.updated`), migração `005_status_note.sql` (`users.status_note` e `status_updated_at`), busca unificada (`GET /api/v1/search`), caderno de desenho livre (**Rabisco**) no Feed, lembrete **"Neste dia"** (`GET /api/v1/feed/on-this-day`), `forca` (`hangman`), **Palavras Cruzadas** (`crossword`) e suporte a cache leve offline.

---

## Fase 11 — OTA (`expo-updates`), Release Automatizado e Refinos de Jogos
- Integração do `expo-updates` para entregas OTA no branch `preview` sem rebuild desnecessário do APK.
- Script unificado `scripts/deploy-release.sh` (testes, `ruff`, `tsc`, export Expo Web, sync, API e OTA opcional).
- Grades densas e tabuleiro responsivo em **Palavras Cruzadas** (`5x5`, `7x7` e `9x9`).
- Reorganização do hub de jogos com separação entre Jogos do Dia (com sequência), Cooperativos e Competitivos.

---

## Fase 12 — Álbum de Fotos, EXIF e Modo Slide
- Migração `006_photos.sql` criando `photos` com backfill idempotente de fotos e rabiscos do Diário e de Lugares.
- Extração de data original via EXIF no `Pillow` (`exif_date`) antes da remoção de metadados sensíveis.
- Fallback de upload em base64 (`POST /api/v1/uploads/base64`) e uso de `expo-file-system` para confiabilidade no Android.
- Endpoints `/api/v1/photos`, `/api/v1/photos/memories` e `/api/v1/photos/{photo_id}/context` (**"Nesse mesmo dia"** cruzando diário, marcos, lugares e cápsulas).
- Sincronização em tempo real via evento `photos.updated`.

---

## Fase 13 — Polimento Papel e Tinta, Favoritos, Edições e Stop
- Migração `007_favorites.sql` adicionando `is_favorite` em `photos` e `collection_items` (com recriação de `v_collection_item_stats` e endpoint `GET /api/v1/items/favorites`).
- Resumo ampliado em **Edições** (fotos, marcos e timeline semanal) e exportação imprimível do **Caderno do Ano** (`GET /api/v1/retrospectives/year-book/{year}`).
- Assets oficiais **Papel e Tinta** (`icon.png`, `adaptive-icon.png`, `splash.png`) e alinhamento rigoroso de filtros e barras de busca (`height: 34`).
- Adição do jogo **Stop** (`stop`) síncrono em tempo real via WebSocket com categorias customizáveis e conferência interativa.
- Correção de fuso horário em datas civis `YYYY-MM-DD`.

---

## Fase 14 — Notas de Voz, Agenda Unificada, Favoritos no Diário e Desenho e Adivinha *(em finalização)*
- **Notas de voz (`008_audio_notes.sql`):** tabela `audio_uploads`, endpoints `POST /api/v1/audio`, `POST /api/v1/audio/base64` e `GET /api/v1/audio/{audio_id}`, suporte em `posts` e `time_capsules`, e mascaramento de `audio_upload_id` em `v_time_capsules_public` com bloqueio `403 CAPSULE_LOCKED`. Integração nativa com `expo-av` (requer novo `eas build` Android para ativar permissão de microfone e módulo nativo).
- **Agenda unificada (`009_calendar_events.sql`):** tabela `calendar_events`, endpoints `/api/v1/calendar` e `/api/v1/calendar/events` mesclando compromissos próprios com marcos, cápsulas, planejador e lugares, e evento WebSocket `calendar.updated`.
- **Favoritos no Diário (`010_post_favorites.sql`):** coluna `is_favorite` em `posts` com filtro `?favorite=` em `GET /api/v1/posts`.
- **11º jogo oficial (`drawguess` — Desenho e Adivinha):** motor registrado em `GAME_ENGINES` com ocultação da palavra secreta em `GET /api/v1/games/{game_id}` e no WebSocket `game.moved`.
- **Status do dia com expiração diária:** regra de expiração diária para `users.status_note` / `status_updated_at` no fuso `America/Sao_Paulo`.
- **Alinhamento documental:** atualização completa de `docs/01` a `docs/05` e `README.md`.

---

## Próximos Passos Planejados (Pós-Fase 14)
- Novo build nativo Android (`eas build --profile preview --platform android`) para habilitar `expo-av` e permissão de microfone no APK.
- Avaliação de futura extensão iOS (WidgetKit) consumindo o mesmo contrato `/api/v1/widget/latest`.
