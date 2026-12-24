-- Migração 011: Múltiplas listas personalizáveis na aba Lista

CREATE TABLE IF NOT EXISTS checklist_lists (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    color       TEXT NOT NULL DEFAULT '#B85D43',
    position    INTEGER NOT NULL DEFAULT 0,
    created_by  TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_checklist_lists_order
    ON checklist_lists (position ASC, created_at ASC);

ALTER TABLE checklist_items
    ADD COLUMN list_id TEXT REFERENCES checklist_lists(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_checklist_items_list
    ON checklist_items (list_id, is_done, created_at DESC);
