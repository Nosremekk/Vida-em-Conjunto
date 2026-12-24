-- 008_audio_notes.sql
-- Notas de voz curtas (até 60s) para Diário (posts) e Cápsulas do Tempo (time_capsules)

CREATE TABLE IF NOT EXISTS audio_uploads (
    id            TEXT PRIMARY KEY,
    uploaded_by   TEXT,
    storage_path  TEXT NOT NULL UNIQUE,
    mime_type     TEXT NOT NULL,
    duration_sec  REAL NOT NULL DEFAULT 0,
    size_bytes    INTEGER NOT NULL CHECK (size_bytes > 0),
    sha256        TEXT NOT NULL,
    created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_audio_uploads_created_at ON audio_uploads(created_at DESC);

ALTER TABLE posts ADD COLUMN audio_upload_id TEXT REFERENCES audio_uploads(id) ON DELETE SET NULL;
ALTER TABLE time_capsules ADD COLUMN audio_upload_id TEXT REFERENCES audio_uploads(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_posts_audio_upload ON posts(audio_upload_id);
CREATE INDEX IF NOT EXISTS idx_capsules_audio_upload ON time_capsules(audio_upload_id);

DROP VIEW IF EXISTS v_time_capsules_public;
CREATE VIEW v_time_capsules_public AS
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
    END AS photo_upload_id,
    CASE
        WHEN tc.release_at <= strftime('%Y-%m-%dT%H:%M:%fZ', 'now') THEN tc.audio_upload_id
        ELSE NULL
    END AS audio_upload_id
FROM time_capsules tc;
