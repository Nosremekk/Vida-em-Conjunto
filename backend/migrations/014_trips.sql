-- =====================================================================
-- 014 — Diário de Viagens (trips)
-- =====================================================================
CREATE TABLE IF NOT EXISTS trips (
    id                 TEXT PRIMARY KEY,
    title              TEXT NOT NULL,
    destination        TEXT,
    start_date         TEXT NOT NULL,
    end_date           TEXT NOT NULL,
    cover_upload_id    TEXT REFERENCES uploads(id) ON DELETE SET NULL,
    checklist_list_id  TEXT REFERENCES checklist_lists(id) ON DELETE SET NULL,
    notes              TEXT,
    created_by         TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_trips_dates
    ON trips(start_date DESC, end_date DESC);

CREATE TRIGGER IF NOT EXISTS trg_trips_updated_at
AFTER UPDATE ON trips
FOR EACH ROW
WHEN NEW.updated_at = OLD.updated_at
BEGIN
    UPDATE trips
    SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE id = NEW.id;
END;
