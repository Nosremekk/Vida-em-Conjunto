-- =====================================================================
-- 003 — Datas e Marcos (milestones) + Caderno de Lugares (places)
-- =====================================================================
CREATE TABLE IF NOT EXISTS milestones (
    id           TEXT PRIMARY KEY,
    title        TEXT NOT NULL,
    description  TEXT,
    event_date   TEXT NOT NULL,
    kind         TEXT NOT NULL CHECK (kind IN ('past', 'upcoming', 'recurring_annual')),
    created_by   TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_milestones_event_date ON milestones(event_date ASC);

CREATE TRIGGER IF NOT EXISTS trg_milestones_updated_at
AFTER UPDATE ON milestones
FOR EACH ROW
WHEN NEW.updated_at = OLD.updated_at
BEGIN
    UPDATE milestones
    SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE id = NEW.id;
END;

CREATE TABLE IF NOT EXISTS places (
    id               TEXT PRIMARY KEY,
    name             TEXT NOT NULL,
    category         TEXT NOT NULL CHECK (
        category IN ('restaurante', 'cafe', 'parque', 'viagem', 'outro')
    ),
    location_text    TEXT,
    status           TEXT NOT NULL DEFAULT 'quero_ir' CHECK (status IN ('quero_ir', 'fomos')),
    visit_date       TEXT,
    photo_upload_id  TEXT REFERENCES uploads(id) ON DELETE SET NULL,
    rating_a         REAL CHECK (rating_a IS NULL OR (rating_a >= 0.0 AND rating_a <= 10.0)),
    rating_b         REAL CHECK (rating_b IS NULL OR (rating_b >= 0.0 AND rating_b <= 10.0)),
    notes_a          TEXT,
    notes_b          TEXT,
    created_by       TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_places_status ON places(status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_places_category ON places(category);

CREATE VIEW IF NOT EXISTS v_place_stats AS
SELECT
    p.*,
    CASE
        WHEN p.rating_a IS NOT NULL AND p.rating_b IS NOT NULL
            THEN ROUND((p.rating_a + p.rating_b) / 2.0, 2)
        WHEN p.rating_a IS NOT NULL THEN p.rating_a
        WHEN p.rating_b IS NOT NULL THEN p.rating_b
        ELSE NULL
    END AS rating_avg
FROM places p;

CREATE TRIGGER IF NOT EXISTS trg_places_updated_at
AFTER UPDATE ON places
FOR EACH ROW
WHEN NEW.updated_at = OLD.updated_at
BEGIN
    UPDATE places
    SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE id = NEW.id;
END;
