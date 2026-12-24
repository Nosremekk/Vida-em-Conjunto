# 02 — Schema do Banco de Dados (SQLite WAL)

Este documento reflete o schema real do banco `/data/app.db`, composto pelas migrações versionadas em `backend/migrations/001` a `010`.

---

## 1. PRAGMAs e Convenções

Aplicados em toda conexão com `/data/app.db`:

```sql
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;
```

Convenções:
- Timestamps em **ISO-8601 UTC**: `YYYY-MM-DDTHH:MM:SS.fffZ`.
- Datas civis (`taken_date`, `event_date`, `visit_date`): `YYYY-MM-DD` (referência `America/Sao_Paulo` onde aplicável).
- IDs principais: UUIDv4 em `TEXT` (ou inteiro autoincremento em `collection_item_history` e `game_moves`).
- Booleanos: `INTEGER` (`0` ou `1`).
- Notas (`rating_a`, `rating_b`): `REAL` entre `0.0` e `10.0`.

---

## 2. Histórico de Migrações (`backend/migrations/`)

| Arquivo | Descrição |
|---|---|
| `001_initial.sql` | Tabelas base (`schema_migrations`, `uploads`, `users`, `refresh_tokens`, `collections`, `collection_items`, `collection_item_history`, `posts`, `post_comments`, `widget_state`, `device_push_tokens`, `time_capsules`, `games`, `game_moves`), views iniciais e triggers de `updated_at`. |
| `002_pluggable_games.sql` | Recria `games` e `game_moves` no formato genérico para arquitetura plugável (`game_type`, `players_json`, `state_json`, `history_json`, `move_json`, `state_after_json`). |
| `003_milestones_and_places.sql` | Cria `milestones`, `places`, a view `v_place_stats` e triggers de `updated_at`. |
| `004_checklist.sql` | Cria `checklist_items` para a Lista compartilhada. |
| `005_status_note.sql` | Adiciona `status_note` e `status_updated_at` em `users` (nota curta de status do dia, até 24 caracteres). |
| `006_photos.sql` | Cria `photos` com vínculo opcional a `places` e `posts`, além de backfill idempotente de imagens/rabiscos já enviados. |
| `007_favorites.sql` | Adiciona `is_favorite` em `photos` e `collection_items`, cria índices e recria a view `v_collection_item_stats`. |
| `008_audio_notes.sql` | Cria `audio_uploads`, adiciona `audio_upload_id` em `posts` e `time_capsules` e recria `v_time_capsules_public` mascarando também `audio_upload_id` antes de `release_at`. |
| `009_calendar_events.sql` | Cria `calendar_events` para compromissos próprios do calendário unificado e trigger `trg_calendar_events_updated_at`. |
| `010_post_favorites.sql` | Adiciona `is_favorite` em `posts` e índice `idx_posts_favorite`. |

---

## 3. Tabelas Atuais (Estado Pós-Migração `010`)

### 3.1 `schema_migrations`
| Coluna | Tipo | Restrições |
|---|---|---|
| `version` | `TEXT` | `PRIMARY KEY` |
| `applied_at` | `TEXT` | `NOT NULL DEFAULT now UTC` |

### 3.2 `uploads`
Armazena metadados das imagens processadas pelo `Pillow`.
- Colunas: `id` (PK), `uploaded_by`, `kind` (`'avatar' | 'cover' | 'post' | 'capsule'`), `storage_path` (`UNIQUE`), `thumb_path`, `mime_type` (`'image/webp' | 'image/jpeg' | 'image/png'`), `width` (`> 0`), `height` (`> 0`), `size_bytes` (`> 0`), `sha256`, `created_at`.
- Índices: `idx_uploads_kind`, `idx_uploads_created_at`.

### 3.3 `audio_uploads` *(migração 008)*
Armazena metadados das notas de voz curtas (até 60s; limite 6 MB).
- Colunas: `id` (PK), `uploaded_by`, `storage_path` (`UNIQUE`), `mime_type`, `duration_sec` (`DEFAULT 0`), `size_bytes` (`> 0`), `sha256`, `created_at`.
- Índice: `idx_audio_uploads_created_at`.

### 3.4 `users` *(atualizada pela migração 005)*
Exatamente 2 registros, garantido pelo trigger `trg_users_max_two`.
- Colunas: `id` (PK), `role` (`UNIQUE`, `'partner_a' | 'partner_b'`), `username` (`UNIQUE`), `display_name`, `password_hash`, `accent_color`, `avatar_upload_id` (FK `uploads.id ON DELETE SET NULL`), `status_note`, `status_updated_at`, `created_at`, `updated_at`.
- Regra de domínio da nota de status: até 24 caracteres, com expiração diária no fuso `America/Sao_Paulo` (Fase 14).

### 3.5 `refresh_tokens`
- Colunas: `id` (PK), `user_id` (FK `users.id ON DELETE CASCADE`), `token_hash` (`UNIQUE`, SHA-256), `device_name`, `expires_at`, `revoked_at`, `created_at`.
- Índices: `idx_refresh_tokens_user`, `idx_refresh_tokens_expires`.

### 3.6 `collections`
- Colunas: `id` (PK), `slug` (`UNIQUE`), `name`, `description`, `kind` (`'movie' | 'series' | 'book' | 'album' | 'music' | 'place' | 'quote' | 'joke' | 'custom'`), `icon_name` (`DEFAULT 'book-open'`), `default_sort` (`'updated_desc' | 'rating_avg_desc' | 'consumed_desc' | 'title_asc' | 'planned_asc'`), `metadata_schema_json`, `is_archived` (`0 | 1`), `created_by` (FK `users.id`), `created_at`, `updated_at`.
- Índices: `idx_collections_kind`, `idx_collections_archived`.

### 3.7 `collection_items` *(atualizada pela migração 007)*
- Colunas: `id` (PK), `collection_id` (FK `collections.id ON DELETE CASCADE`), `title`, `subtitle`, `status` (`'planejado' | 'em_andamento' | 'concluido'`), `metadata_json`, `cover_upload_id` (FK `uploads.id ON DELETE SET NULL`), `rating_a` (`0.0..10.0`), `rating_b` (`0.0..10.0`), `review_a`, `review_b`, `planned_for`, `consumed_at`, `is_favorite` (`INTEGER NOT NULL DEFAULT 0`), `created_by`, `updated_by`, `created_at`, `updated_at`.
- Índices: `idx_items_collection_status`, `idx_items_consumed_at`, `idx_items_planned_for`, `idx_items_updated_at`, `idx_collection_items_favorite`.

### 3.8 `collection_item_history`
- Colunas: `id` (`INTEGER PRIMARY KEY AUTOINCREMENT`), `item_id` (FK `collection_items.id ON DELETE CASCADE`), `changed_by` (FK `users.id`), `action` (`'created' | 'updated' | 'rated' | 'status_changed' | 'reviewed'`), `diff_json`, `created_at`.
- Índice: `idx_item_history_item`.

### 3.9 `posts` *(atualizada pelas migrações 008 e 010)*
- Colunas: `id` (PK), `author_id` (FK `users.id`), `kind` (`'diary' | 'note'`), `body`, `photo_upload_id` (FK `uploads.id ON DELETE SET NULL`), `audio_upload_id` (FK `audio_uploads.id ON DELETE SET NULL`), `send_to_widget` (`0 | 1`), `is_favorite` (`INTEGER NOT NULL DEFAULT 0`), `taken_at`, `created_at`, `updated_at`.
- Índices: `idx_posts_created_at`, `idx_posts_kind_created`, `idx_posts_widget`, `idx_posts_audio_upload`, `idx_posts_favorite`.

### 3.10 `post_comments`
- Colunas: `id` (PK), `post_id` (FK `posts.id ON DELETE CASCADE`), `author_id` (FK `users.id`), `body`, `created_at`, `updated_at`.
- Índice: `idx_post_comments_post`.

### 3.11 `widget_state` e `device_push_tokens`
- `widget_state`: `slot` (PK: `'latest_any' | 'latest_partner_a' | 'latest_partner_b'`), `post_id` (FK `posts.id ON DELETE SET NULL`), `author_id` (FK `users.id ON DELETE SET NULL`), `updated_at`.
- `device_push_tokens` *(observação: o nome físico da tabela no SQLite é `device_push_tokens`)*: `id` (PK), `user_id` (FK `users.id ON DELETE CASCADE`), `platform` (`'android' | 'ios' | 'web'`), `push_token` (`UNIQUE`), `device_name`, `is_active` (`0 | 1`), `created_at`, `updated_at`.
- Índice: `idx_push_tokens_user`.

### 3.12 `time_capsules` *(atualizada pela migração 008)*
- Colunas: `id` (PK), `author_id` (FK `users.id`), `title`, `teaser`, `kind` (`'message' | 'photo' | 'collection_snapshot'`), `release_at` (UTC ISO-8601), `payload_text`, `payload_json`, `photo_upload_id` (FK `uploads.id ON DELETE SET NULL`), `audio_upload_id` (FK `audio_uploads.id ON DELETE SET NULL`), `collection_id` (FK `collections.id ON DELETE SET NULL`), `opened_at`, `created_at`, `updated_at`.
- Índices: `idx_capsules_release_at`, `idx_capsules_audio_upload`.

### 3.13 `games` e `game_moves` *(migração 002)*
Estrutura genérica compartilhada por todos os 11 motores registrados em `GAME_ENGINES`:
- `games`: `id` (PK), `game_type` (`TEXT NOT NULL`), `mode` (`'live' | 'async'`), `status` (`'active' | 'finished' | 'draw' | 'resigned' | 'aborted'`), `players_json`, `state_json`, `history_json`, `turn_user_id` (FK `users.id`), `winner_user_id` (FK `users.id`), `termination_reason`, `last_move_at`, `created_at`, `updated_at`.
  - Índices: `idx_games_status`, `idx_games_type_status`.
- `game_moves`: `id` (`INTEGER PRIMARY KEY AUTOINCREMENT`), `game_id` (FK `games.id ON DELETE CASCADE`), `move_number` (`> 0`, `UNIQUE(game_id, move_number)`), `played_by` (FK `users.id`), `move_json`, `state_after_json`, `created_at`.
  - Índice: `idx_game_moves_game`.

### 3.14 `milestones` *(migração 003)*
- Colunas: `id` (PK), `title`, `description`, `event_date` (`YYYY-MM-DD`), `kind` (`'past' | 'upcoming' | 'recurring_annual'`), `created_by` (FK `users.id`), `created_at`, `updated_at`.
- Índice: `idx_milestones_event_date`.

### 3.15 `places` *(migração 003)*
- Colunas: `id` (PK), `name`, `category` (`'restaurante' | 'cafe' | 'parque' | 'viagem' | 'outro'`), `location_text`, `status` (`'quero_ir' | 'fomos'`), `visit_date` (`YYYY-MM-DD`), `photo_upload_id` (FK `uploads.id ON DELETE SET NULL`), `rating_a` (`0.0..10.0`), `rating_b` (`0.0..10.0`), `notes_a`, `notes_b`, `created_by` (FK `users.id`), `created_at`, `updated_at`.
- Índices: `idx_places_status`, `idx_places_category`.

### 3.16 `checklist_items` *(migração 004)*
- Colunas: `id` (PK), `text`, `is_done` (`0 | 1`), `created_by` (FK `users.id`), `done_by` (FK `users.id`), `created_at`, `done_at`.
- Índice: `idx_checklist_done_created`.

### 3.17 `photos` *(migrações 006 e 007)*
- Colunas: `id` (PK), `upload_id` (FK `uploads.id`), `caption`, `taken_date` (`YYYY-MM-DD`), `kind` (`'photo' | 'sketch'`), `place_id` (FK `places.id ON DELETE SET NULL`), `post_id` (FK `posts.id ON DELETE SET NULL`), `is_favorite` (`INTEGER NOT NULL DEFAULT 0`), `created_by` (FK `users.id`), `created_at`, `updated_at`.
- Índices: `idx_photos_taken_date`, `idx_photos_place`, `idx_photos_kind`, `idx_photos_upload`, `idx_photos_favorite`.
- A migração `006_photos.sql` executa backfill idempotente a partir de `posts` (com `photo_upload_id IS NOT NULL`, classificando `body = 'Rabisco'` como `kind = 'sketch'`) e de `places` (com `photo_upload_id IS NOT NULL`).

### 3.18 `calendar_events` *(migração 009)*
- Colunas: `id` (PK), `title`, `event_date` (`YYYY-MM-DD`), `event_time` (`HH:MM`, opcional), `category` (`'viagem' | 'jantar' | 'show' | 'encontro' | 'outro'`), `notes`, `created_by` (FK `users.id`), `created_at`, `updated_at`.
- Índice: `idx_calendar_events_date`.

---

## 4. Views SQL

### 4.1 `v_collection_item_stats` *(recriada na migração 007)*
Expõe todas as colunas de `collection_items` (incluindo `is_favorite`) com `rating_avg` (média das notas preenchidas, arredondada em 2 casas) e `rating_diff` (diferença absoluta quando ambas as notas existem).

### 4.2 `v_place_stats` *(criada na migração 003)*
Expõe todas as colunas de `places` com `rating_avg` calculada entre `rating_a` e `rating_b`.

### 4.3 `v_time_capsules_public` *(recriada na migração 008)*
View obrigatória para leitura de cápsulas. Calcula `is_unlocked` (`release_at <= now_utc`) e retorna `NULL` para:
- `payload_text`
- `payload_json`
- `photo_upload_id`
- `audio_upload_id`

enquanto a cápsula estiver lacrada.

---

## 5. Triggers

- `trg_users_max_two`: impede inserção de um terceiro usuário na tabela `users`.
- Triggers de `updated_at` (executados quando `NEW.updated_at = OLD.updated_at`):
  - `trg_users_updated_at`
  - `trg_collections_updated_at`
  - `trg_collection_items_updated_at`
  - `trg_posts_updated_at`
  - `trg_post_comments_updated_at`
  - `trg_device_push_tokens_updated_at`
  - `trg_time_capsules_updated_at`
  - `trg_games_updated_at`
  - `trg_milestones_updated_at`
  - `trg_places_updated_at`
  - `trg_calendar_events_updated_at`

---

## 6. Política de Backup e Manutenção

- **Backup atômico:** `scripts/backup.sh` executa `sqlite3 app.db ".timeout 5000" ".backup '...'"`, valida com `PRAGMA integrity_check;` e compacta `/data/uploads` em `.tar.gz`, aplicando retenção por `BACKUP_RETENTION_DAYS` (padrão `30`).
- **Limpeza de sessões:** no startup da API, `cleanup_expired_refresh_tokens` remove refresh tokens vencidos/revogados antigos.
