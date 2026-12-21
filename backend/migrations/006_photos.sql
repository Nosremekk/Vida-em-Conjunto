-- Migração 006: Álbum de Fotos com vínculo a lugares, posts e cruzamento por data

CREATE TABLE IF NOT EXISTS photos (
    id          TEXT PRIMARY KEY,
    upload_id   TEXT NOT NULL REFERENCES uploads(id),
    caption     TEXT,
    taken_date  TEXT NOT NULL,
    kind        TEXT NOT NULL DEFAULT 'photo' CHECK (kind IN ('photo', 'sketch')),
    place_id    TEXT REFERENCES places(id) ON DELETE SET NULL,
    post_id     TEXT REFERENCES posts(id) ON DELETE SET NULL,
    created_by  TEXT NOT NULL REFERENCES users(id),
    created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_photos_taken_date
    ON photos (taken_date DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_photos_place
    ON photos (place_id);

CREATE INDEX IF NOT EXISTS idx_photos_kind
    ON photos (kind);

CREATE INDEX IF NOT EXISTS idx_photos_upload
    ON photos (upload_id);

-- Backfill idempotente das fotos e rabiscos já publicados no Diário (posts)
INSERT INTO photos (id, upload_id, caption, taken_date, kind, place_id, post_id, created_by, created_at, updated_at)
SELECT
    'post-' || p.id,
    p.photo_upload_id,
    CASE WHEN TRIM(p.body) = 'Rabisco' THEN NULL ELSE p.body END,
    substr(COALESCE(p.taken_at, p.created_at), 1, 10),
    CASE WHEN TRIM(p.body) = 'Rabisco' THEN 'sketch' ELSE 'photo' END,
    NULL,
    p.id,
    p.author_id,
    p.created_at,
    p.updated_at
FROM posts p
WHERE p.photo_upload_id IS NOT NULL
  AND NOT EXISTS (
      SELECT 1 FROM photos ph WHERE ph.upload_id = p.photo_upload_id
  );

-- Backfill idempotente das fotos já cadastradas em Lugares (places)
INSERT INTO photos (id, upload_id, caption, taken_date, kind, place_id, post_id, created_by, created_at, updated_at)
SELECT
    'place-' || pl.id,
    pl.photo_upload_id,
    pl.name,
    substr(COALESCE(pl.visit_date, pl.created_at), 1, 10),
    'photo',
    pl.id,
    NULL,
    pl.created_by,
    pl.created_at,
    pl.updated_at
FROM places pl
WHERE pl.photo_upload_id IS NOT NULL
  AND NOT EXISTS (
      SELECT 1 FROM photos ph WHERE ph.upload_id = pl.photo_upload_id
  );
