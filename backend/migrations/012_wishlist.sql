-- =====================================================================
-- 012 — Lista de Desejos e Presentes (wishlist_items)
-- =====================================================================
CREATE TABLE IF NOT EXISTS wishlist_items (
    id          TEXT PRIMARY KEY,
    title       TEXT NOT NULL,
    for_role    TEXT NOT NULL DEFAULT 'both' CHECK (
        for_role IN ('partner_a', 'partner_b', 'both')
    ),
    url         TEXT,
    price_hint  TEXT,
    notes       TEXT,
    status      TEXT NOT NULL DEFAULT 'aberto' CHECK (
        status IN ('aberto', 'comprado', 'entregue')
    ),
    is_secret   INTEGER NOT NULL DEFAULT 0 CHECK (is_secret IN (0, 1)),
    created_by  TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_wishlist_role_secret
    ON wishlist_items(for_role, is_secret, created_at DESC);

CREATE TRIGGER IF NOT EXISTS trg_wishlist_items_updated_at
AFTER UPDATE ON wishlist_items
FOR EACH ROW
WHEN NEW.updated_at = OLD.updated_at
BEGIN
    UPDATE wishlist_items
    SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE id = NEW.id;
END;
