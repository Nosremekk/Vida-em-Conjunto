-- =====================================================================
-- 013 — Trilha Sonora do Casal (soundtrack_tracks)
-- =====================================================================
CREATE TABLE IF NOT EXISTS soundtrack_tracks (
    id           TEXT PRIMARY KEY,
    title        TEXT NOT NULL,
    artist       TEXT NOT NULL,
    link_url     TEXT,
    memory_date  TEXT,
    why_note     TEXT,
    is_favorite  INTEGER NOT NULL DEFAULT 0 CHECK (is_favorite IN (0, 1)),
    created_by   TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_soundtrack_fav_date
ON soundtrack_tracks(is_favorite DESC, memory_date DESC, created_at DESC);

CREATE TRIGGER IF NOT EXISTS trg_soundtrack_tracks_updated_at
AFTER UPDATE ON soundtrack_tracks
FOR EACH ROW
WHEN NEW.updated_at = OLD.updated_at
BEGIN
    UPDATE soundtrack_tracks
    SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE id = NEW.id;
END;
