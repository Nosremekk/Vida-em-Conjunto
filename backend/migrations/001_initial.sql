-- =====================================================================
-- 0. Controle de migrações
-- =====================================================================
CREATE TABLE IF NOT EXISTS schema_migrations (
    version     TEXT PRIMARY KEY,
    applied_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- =====================================================================
-- 1. Uploads locais (referenciados por avatars, capas, posts, cápsulas)
-- =====================================================================
CREATE TABLE IF NOT EXISTS uploads (
    id            TEXT PRIMARY KEY,
    uploaded_by   TEXT,
    kind          TEXT NOT NULL CHECK (kind IN ('avatar', 'cover', 'post', 'capsule')),
    storage_path  TEXT NOT NULL UNIQUE,
    thumb_path    TEXT,
    mime_type     TEXT NOT NULL CHECK (mime_type IN ('image/webp', 'image/jpeg', 'image/png')),
    width         INTEGER NOT NULL CHECK (width > 0),
    height        INTEGER NOT NULL CHECK (height > 0),
    size_bytes    INTEGER NOT NULL CHECK (size_bytes > 0),
    sha256        TEXT NOT NULL,
    created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_uploads_kind ON uploads(kind);
CREATE INDEX IF NOT EXISTS idx_uploads_created_at ON uploads(created_at DESC);

-- =====================================================================
-- 2. Usuários (exatamente 2 parceiros: partner_a e partner_b)
-- =====================================================================
CREATE TABLE IF NOT EXISTS users (
    id                TEXT PRIMARY KEY,
    role              TEXT NOT NULL UNIQUE CHECK (role IN ('partner_a', 'partner_b')),
    username          TEXT NOT NULL UNIQUE,
    display_name      TEXT NOT NULL,
    password_hash     TEXT NOT NULL,
    accent_color      TEXT NOT NULL,
    avatar_upload_id  TEXT REFERENCES uploads(id) ON DELETE SET NULL,
    created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TRIGGER IF NOT EXISTS trg_users_max_two
BEFORE INSERT ON users
WHEN (SELECT COUNT(*) FROM users) >= 2
BEGIN
    SELECT RAISE(ABORT, 'Máximo de 2 usuários permitido nesta instância.');
END;

-- =====================================================================
-- 3. Refresh tokens (apenas hash SHA-256 armazenado)
-- =====================================================================
CREATE TABLE IF NOT EXISTS refresh_tokens (
    id           TEXT PRIMARY KEY,
    user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash   TEXT NOT NULL UNIQUE,
    device_name  TEXT,
    expires_at   TEXT NOT NULL,
    revoked_at   TEXT,
    created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user ON refresh_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_expires ON refresh_tokens(expires_at);

-- =====================================================================
-- 4. Coleções dinâmicas (categorias fixas ou livres criadas pelo casal)
-- =====================================================================
CREATE TABLE IF NOT EXISTS collections (
    id                    TEXT PRIMARY KEY,
    slug                  TEXT NOT NULL UNIQUE,
    name                  TEXT NOT NULL,
    description           TEXT,
    kind                  TEXT NOT NULL CHECK (
        kind IN ('movie', 'series', 'book', 'album', 'music', 'place', 'quote', 'joke', 'custom')
    ),
    icon_name             TEXT NOT NULL DEFAULT 'book-open',
    default_sort          TEXT NOT NULL DEFAULT 'updated_desc' CHECK (
        default_sort IN ('updated_desc', 'rating_avg_desc', 'consumed_desc', 'title_asc', 'planned_asc')
    ),
    metadata_schema_json  TEXT NOT NULL DEFAULT '{}',
    is_archived           INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
    created_by            TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at            TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at            TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_collections_kind ON collections(kind);
CREATE INDEX IF NOT EXISTS idx_collections_archived ON collections(is_archived);

-- =====================================================================
-- 5. Itens de coleção (fichas catalográficas + planejador + notas)
-- =====================================================================
CREATE TABLE IF NOT EXISTS collection_items (
    id               TEXT PRIMARY KEY,
    collection_id    TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
    title            TEXT NOT NULL,
    subtitle         TEXT,
    status           TEXT NOT NULL DEFAULT 'planejado' CHECK (
        status IN ('planejado', 'em_andamento', 'concluido')
    ),
    metadata_json    TEXT NOT NULL DEFAULT '{}',
    cover_upload_id  TEXT REFERENCES uploads(id) ON DELETE SET NULL,
    rating_a         REAL CHECK (rating_a IS NULL OR (rating_a >= 0.0 AND rating_a <= 10.0)),
    rating_b         REAL CHECK (rating_b IS NULL OR (rating_b >= 0.0 AND rating_b <= 10.0)),
    review_a         TEXT,
    review_b         TEXT,
    planned_for      TEXT,
    consumed_at      TEXT,
    created_by       TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    updated_by       TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_items_collection_status ON collection_items(collection_id, status);
CREATE INDEX IF NOT EXISTS idx_items_consumed_at ON collection_items(consumed_at DESC);
CREATE INDEX IF NOT EXISTS idx_items_planned_for ON collection_items(planned_for ASC);
CREATE INDEX IF NOT EXISTS idx_items_updated_at ON collection_items(updated_at DESC);

CREATE VIEW IF NOT EXISTS v_collection_item_stats AS
SELECT
    ci.*,
    CASE
        WHEN ci.rating_a IS NOT NULL AND ci.rating_b IS NOT NULL
            THEN ROUND((ci.rating_a + ci.rating_b) / 2.0, 2)
        WHEN ci.rating_a IS NOT NULL THEN ci.rating_a
        WHEN ci.rating_b IS NOT NULL THEN ci.rating_b
        ELSE NULL
    END AS rating_avg,
    CASE
        WHEN ci.rating_a IS NOT NULL AND ci.rating_b IS NOT NULL
            THEN ROUND(ABS(ci.rating_a - ci.rating_b), 2)
        ELSE NULL
    END AS rating_diff
FROM collection_items ci;

-- =====================================================================
-- 6. Histórico de atualização dos itens
-- =====================================================================
CREATE TABLE IF NOT EXISTS collection_item_history (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    item_id     TEXT NOT NULL REFERENCES collection_items(id) ON DELETE CASCADE,
    changed_by  TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    action      TEXT NOT NULL CHECK (action IN ('created', 'updated', 'rated', 'status_changed', 'reviewed')),
    diff_json   TEXT NOT NULL DEFAULT '{}',
    created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_item_history_item ON collection_item_history(item_id, created_at DESC);

-- =====================================================================
-- 7. Feed, Diário & Recados
-- =====================================================================
CREATE TABLE IF NOT EXISTS posts (
    id               TEXT PRIMARY KEY,
    author_id        TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    kind             TEXT NOT NULL CHECK (kind IN ('diary', 'note')),
    body             TEXT NOT NULL,
    photo_upload_id  TEXT REFERENCES uploads(id) ON DELETE SET NULL,
    send_to_widget   INTEGER NOT NULL DEFAULT 0 CHECK (send_to_widget IN (0, 1)),
    taken_at         TEXT,
    created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_posts_created_at ON posts(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_posts_kind_created ON posts(kind, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_posts_widget ON posts(send_to_widget, created_at DESC);

CREATE TABLE IF NOT EXISTS post_comments (
    id          TEXT PRIMARY KEY,
    post_id     TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    author_id   TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    body        TEXT NOT NULL,
    created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_post_comments_post ON post_comments(post_id, created_at ASC);

-- =====================================================================
-- 8. Estado materializado dos widgets de tela inicial
-- =====================================================================
CREATE TABLE IF NOT EXISTS widget_state (
    slot        TEXT PRIMARY KEY CHECK (slot IN ('latest_any', 'latest_partner_a', 'latest_partner_b')),
    post_id     TEXT REFERENCES posts(id) ON DELETE SET NULL,
    author_id   TEXT REFERENCES users(id) ON DELETE SET NULL,
    updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS device_push_tokens (
    id           TEXT PRIMARY KEY,
    user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    platform     TEXT NOT NULL CHECK (platform IN ('android', 'ios', 'web')),
    push_token   TEXT NOT NULL UNIQUE,
    device_name  TEXT,
    is_active    INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_push_tokens_user ON device_push_tokens(user_id, is_active);

-- =====================================================================
-- 9. Cápsula do Tempo (conteúdo oculto até release_at)
-- =====================================================================
CREATE TABLE IF NOT EXISTS time_capsules (
    id               TEXT PRIMARY KEY,
    author_id        TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    title            TEXT NOT NULL,
    teaser           TEXT,
    kind             TEXT NOT NULL CHECK (kind IN ('message', 'photo', 'collection_snapshot')),
    release_at       TEXT NOT NULL,
    payload_text     TEXT,
    payload_json     TEXT,
    photo_upload_id  TEXT REFERENCES uploads(id) ON DELETE SET NULL,
    collection_id    TEXT REFERENCES collections(id) ON DELETE SET NULL,
    opened_at        TEXT,
    created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_capsules_release_at ON time_capsules(release_at ASC);

CREATE VIEW IF NOT EXISTS v_time_capsules_public AS
SELECT
    tc.id,
    tc.author_id,
    tc.title,
    tc.teaser,
    tc.kind,
    tc.release_at,
    tc.collection_id,
    tc.opened_at,
    tc.created_at,
    tc.updated_at,
    CASE
        WHEN tc.release_at <= strftime('%Y-%m-%dT%H:%M:%fZ', 'now') THEN 1
        ELSE 0
    END AS is_unlocked,
    CASE
        WHEN tc.release_at <= strftime('%Y-%m-%dT%H:%M:%fZ', 'now') THEN tc.payload_text
        ELSE NULL
    END AS payload_text,
    CASE
        WHEN tc.release_at <= strftime('%Y-%m-%dT%H:%M:%fZ', 'now') THEN tc.payload_json
        ELSE NULL
    END AS payload_json,
    CASE
        WHEN tc.release_at <= strftime('%Y-%m-%dT%H:%M:%fZ', 'now') THEN tc.photo_upload_id
        ELSE NULL
    END AS photo_upload_id
FROM time_capsules tc;

-- =====================================================================
-- 10. Joguinhos (Xadrez com FEN + PGN)
-- =====================================================================
CREATE TABLE IF NOT EXISTS games (
    id                  TEXT PRIMARY KEY,
    game_type           TEXT NOT NULL DEFAULT 'chess' CHECK (game_type IN ('chess')),
    mode                TEXT NOT NULL CHECK (mode IN ('live', 'async')),
    status              TEXT NOT NULL DEFAULT 'active' CHECK (
        status IN ('active', 'checkmate', 'draw', 'resigned', 'aborted')
    ),
    white_user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    black_user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    fen                 TEXT NOT NULL,
    pgn                 TEXT NOT NULL DEFAULT '',
    turn_user_id        TEXT REFERENCES users(id) ON DELETE RESTRICT,
    winner_user_id      TEXT REFERENCES users(id) ON DELETE RESTRICT,
    termination_reason  TEXT,
    last_move_uci       TEXT,
    last_move_at        TEXT,
    created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    CHECK (white_user_id <> black_user_id)
);

CREATE INDEX IF NOT EXISTS idx_games_status ON games(status, updated_at DESC);

CREATE TABLE IF NOT EXISTS game_moves (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id      TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    move_number  INTEGER NOT NULL CHECK (move_number > 0),
    played_by    TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    uci          TEXT NOT NULL,
    san          TEXT NOT NULL,
    fen_after    TEXT NOT NULL,
    created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE(game_id, move_number)
);

CREATE INDEX IF NOT EXISTS idx_game_moves_game ON game_moves(game_id, move_number ASC);

-- =====================================================================
-- 11. Triggers de updated_at
-- =====================================================================
CREATE TRIGGER IF NOT EXISTS trg_users_updated_at
AFTER UPDATE ON users
FOR EACH ROW
WHEN NEW.updated_at = OLD.updated_at
BEGIN
    UPDATE users
    SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_collections_updated_at
AFTER UPDATE ON collections
FOR EACH ROW
WHEN NEW.updated_at = OLD.updated_at
BEGIN
    UPDATE collections
    SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_collection_items_updated_at
AFTER UPDATE ON collection_items
FOR EACH ROW
WHEN NEW.updated_at = OLD.updated_at
BEGIN
    UPDATE collection_items
    SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_posts_updated_at
AFTER UPDATE ON posts
FOR EACH ROW
WHEN NEW.updated_at = OLD.updated_at
BEGIN
    UPDATE posts
    SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_post_comments_updated_at
AFTER UPDATE ON post_comments
FOR EACH ROW
WHEN NEW.updated_at = OLD.updated_at
BEGIN
    UPDATE post_comments
    SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_device_push_tokens_updated_at
AFTER UPDATE ON device_push_tokens
FOR EACH ROW
WHEN NEW.updated_at = OLD.updated_at
BEGIN
    UPDATE device_push_tokens
    SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_time_capsules_updated_at
AFTER UPDATE ON time_capsules
FOR EACH ROW
WHEN NEW.updated_at = OLD.updated_at
BEGIN
    UPDATE time_capsules
    SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_games_updated_at
AFTER UPDATE ON games
FOR EACH ROW
WHEN NEW.updated_at = OLD.updated_at
BEGIN
    UPDATE games
    SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE id = NEW.id;
END;
