# 04 — Roadmap de Implementação

Este documento registra a evolução real do **Diário — Vida em Conjunto** entre as Fases 1 e 15.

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
- **Fase 8 — Novos Jogos e Polimento de Turnos:** adição de motores plugáveis ao `GAME_ENGINES`: `tictactoe` (Jogo da Velha), `checkers` (Dama), `quiz` (Quiz com resposta secreta), `sudoku` (cooperativo com modo lápis, desfazer e dicas), `termo` (cooperativo, diário e livre) e `battleship` (Batalha Naval com ocultação de frota). *(O legado não registrado `connect4_engine.py` foi posteriormente removido na Fase 15.)*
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

## Fase 14 — Notas de Voz, Agenda Unificada, Favoritos no Diário e Desenho e Adivinha
- **Notas de voz (`008_audio_notes.sql`):** tabela `audio_uploads`, endpoints `POST /api/v1/audio`, `POST /api/v1/audio/base64` e `GET /api/v1/audio/{audio_id}`, suporte em `posts` e `time_capsules`, e mascaramento de `audio_upload_id` em `v_time_capsules_public` com bloqueio `403 CAPSULE_LOCKED`. Integração nativa com `expo-av`.
- **Agenda unificada (`009_calendar_events.sql`):** tabela `calendar_events`, endpoints `/api/v1/calendar` e `/api/v1/calendar/events` mesclando compromissos próprios com marcos, cápsulas, planejador e lugares, e evento WebSocket `calendar.updated`.
- **Favoritos no Diário (`010_post_favorites.sql`):** coluna `is_favorite` em `posts` com filtro `?favorite=` em `GET /api/v1/posts`.
- **11º jogo oficial (`drawguess` — Desenho e Adivinha):** motor registrado em `GAME_ENGINES` com ocultação da palavra secreta em `GET /api/v1/games/{game_id}` e no WebSocket `game.moved`.
- **Status do dia com expiração diária:** regra de expiração diária para `users.status_note` / `status_updated_at` no fuso `America/Sao_Paulo`.

---

## Fase 15 — Listas Múltiplas, Desejos, Trilha Sonora, Viagens, Reações, Etiquetas e Exportação Legível
*(Sem novos jogos — permanecem os 11 motores oficiais em `GAME_ENGINES`.)*

- **Múltiplas listas personalizadas (`011_checklist_lists.sql`):** tabela `checklist_lists` com cores da paleta Papel e Tinta (`#B85D43`, `#4A6B82`, `#C28E36`, `#3D6B4F`, `#6B665E`) e coluna `list_id` em `checklist_items`. Lista padrão `Geral` criada automaticamente na leitura, proteção `400 LAST_LIST` e sincronização via `checklist.updated`.
- **Lista de Desejos e Presentes (`012_wishlist.sql`):** tabela `wishlist_items` (`for_role`, `url`, `price_hint`, `notes`, `status`, `is_secret`). Itens com `is_secret = 1` ficam visíveis apenas para o autor e nunca disparam broadcast WebSocket (`wishlist.updated`).
- **Trilha Sonora do Casal (`013_soundtrack.sql`):** tabela `soundtrack_tracks` com link externo, data da memória, nota pessoal e favoritas, atualizada em tempo real via `soundtrack.updated`.
- **Diário de Viagens (`014_trips.sql`):** tabela `trips` agregando fotos, registros do Diário e lugares pelo período `start_date..end_date`, com opção de criar automaticamente uma lista vinculada de roteiro e malas em `checklist_lists` (`trips.updated`).
- **Reações lineares e fixação no widget (`015_post_reactions.sql`):** tabela `post_reactions` (`heart`, `bookmark`, `quote`), toggle via `POST /api/v1/posts/{id}/reactions` (`post.updated`) e fixação rápida via `POST /api/v1/posts/{id}/pin-widget` (`widget.updated`).
- **Etiquetas `#tag` transversais (`016_entity_tags.sql`):** tabela `entity_tags` compartilhada entre `post`, `photo` e `item`, rotas `/api/v1/tags*`, suporte a `?tag=` e grupo `photos` em `GET /api/v1/search`.
- **Exportação legível `.zip`:** rota `GET /api/v1/export/archive.zip` (`export_archive.py`) gerando arquivos `.md` legíveis acompanhados de fotos e áudios liberados, excluindo cápsulas lacradas e desejos secretos do outro parceiro.
- **Limpeza de legado:** remoção dos arquivos não registrados `connect4_engine.py` e `Connect4Board.tsx`.
- **Aniversários anuais no Calendário:** marcos `past` e `recurring_annual` passam a exibir `Aniversário de 1 ano`, `2 anos`, etc., na Agenda mensal (`GET /api/v1/calendar`).
- **Reorganização da navegação desktop com menu `MAIS`:** barra superior enxuta com 7 abas principais (`Diário`, `Fotos`, `Estante`, `Lista`, `Agenda`, `Cápsulas`, `Jogos`) mais botão `MAIS` abrindo modal com `Lugares`, `Marcos`, `Edições`, `Desejos`, `Trilha`, `Viagens` e `Perfil`.

---

## Próximos Passos Planejados (Pós-Fase 15)
- Novo build nativo Android (`eas build --profile preview --platform android`) caso ainda não tenha sido gerado após a inclusão de `expo-av` e permissão de microfone.
- Avaliação de futura extensão iOS (WidgetKit) consumindo o mesmo contrato `/api/v1/widget/latest`.
