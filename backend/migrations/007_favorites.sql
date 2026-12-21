-- 007_favorites.sql
-- Suporte a favoritos em Fotos (photos) e Estante (collection_items)

ALTER TABLE photos ADD COLUMN is_favorite INTEGER NOT NULL DEFAULT 0;
ALTER TABLE collection_items ADD COLUMN is_favorite INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_photos_favorite
    ON photos(is_favorite, taken_date DESC);

CREATE INDEX IF NOT EXISTS idx_collection_items_favorite
    ON collection_items(is_favorite, updated_at DESC);

-- Recria a view v_collection_item_stats para garantir inclusão de is_favorite em todas as versões do SQLite
DROP VIEW IF EXISTS v_collection_item_stats;
CREATE VIEW v_collection_item_stats AS
SELECT
    ci.*,
    CASE
        WHEN ci.rating_a IS NOT NULL AND ci.rating_b IS NOT NULL
            THEN ROUND((ci.rating_a + ci.rating_b) / 2.0, 2)
        WHEN ci.rating_a IS NOT NULL THEN ci.rating_a
        WHEN ci.rating_b IS NOT NULL THEN ci.rating_b
        ELSE NULL
    END AS rating_avg,
    CASE
        WHEN ci.rating_a IS NOT NULL AND ci.rating_b IS NOT NULL
            THEN ROUND(ABS(ci.rating_a - ci.rating_b), 2)
        ELSE NULL
    END AS rating_diff
FROM collection_items ci;
