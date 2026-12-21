-- Migração 004: Checklist compartilhada (Lista)

CREATE TABLE IF NOT EXISTS checklist_items (
    id          TEXT PRIMARY KEY,
    text        TEXT NOT NULL,
    is_done     INTEGER NOT NULL DEFAULT 0 CHECK (is_done IN (0, 1)),
    created_by  TEXT NOT NULL REFERENCES users(id),
    done_by     TEXT REFERENCES users(id),
    created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    done_at     TEXT
);

CREATE INDEX IF NOT EXISTS idx_checklist_done_created
    ON checklist_items (is_done, created_at DESC);
