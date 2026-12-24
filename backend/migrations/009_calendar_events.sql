-- =====================================================================
-- 009 — Calendário Unificado do Casal (calendar_events)
-- =====================================================================
CREATE TABLE IF NOT EXISTS calendar_events (
    id          TEXT PRIMARY KEY,
    title       TEXT NOT NULL,
    event_date  TEXT NOT NULL,
    event_time  TEXT,
    category    TEXT NOT NULL DEFAULT 'encontro' CHECK (
        category IN ('viagem', 'jantar', 'show', 'encontro', 'outro')
    ),
    notes       TEXT,
    created_by  TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_calendar_events_date ON calendar_events(event_date ASC);

CREATE TRIGGER IF NOT EXISTS trg_calendar_events_updated_at
AFTER UPDATE ON calendar_events
FOR EACH ROW
WHEN NEW.updated_at = OLD.updated_at
BEGIN
    UPDATE calendar_events
    SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE id = NEW.id;
END;
