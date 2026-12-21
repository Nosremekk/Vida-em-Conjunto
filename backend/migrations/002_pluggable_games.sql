-- =====================================================================
-- 002 — Evolução de games e game_moves para arquitetura plugável
-- =====================================================================
DROP TRIGGER IF EXISTS trg_games_updated_at;
DROP TABLE IF EXISTS game_moves;
DROP TABLE IF EXISTS games;

CREATE TABLE IF NOT EXISTS games (
    id                  TEXT PRIMARY KEY,
    game_type           TEXT NOT NULL,
    mode                TEXT NOT NULL CHECK (mode IN ('live', 'async')),
    status              TEXT NOT NULL DEFAULT 'active' CHECK (
        status IN ('active', 'finished', 'draw', 'resigned', 'aborted')
    ),
    players_json        TEXT NOT NULL DEFAULT '{}',
    state_json          TEXT NOT NULL DEFAULT '{}',
    history_json        TEXT NOT NULL DEFAULT '[]',
    turn_user_id        TEXT REFERENCES users(id) ON DELETE RESTRICT,
    winner_user_id      TEXT REFERENCES users(id) ON DELETE RESTRICT,
    termination_reason  TEXT,
    last_move_at        TEXT,
    created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_games_status ON games(status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_games_type_status ON games(game_type, status, updated_at DESC);

CREATE TABLE IF NOT EXISTS game_moves (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id           TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    move_number       INTEGER NOT NULL CHECK (move_number > 0),
    played_by         TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    move_json         TEXT NOT NULL,
    state_after_json  TEXT NOT NULL,
    created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE(game_id, move_number)
);

CREATE INDEX IF NOT EXISTS idx_game_moves_game ON game_moves(game_id, move_number ASC);

CREATE TRIGGER IF NOT EXISTS trg_games_updated_at
AFTER UPDATE ON games
FOR EACH ROW
WHEN NEW.updated_at = OLD.updated_at
BEGIN
    UPDATE games
    SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE id = NEW.id;
END;
