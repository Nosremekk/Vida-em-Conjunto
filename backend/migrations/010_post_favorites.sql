-- 010_post_favorites.sql
-- Suporte a favoritos nos registros do Diário (posts)

ALTER TABLE posts ADD COLUMN is_favorite INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_posts_favorite
    ON posts(is_favorite, created_at DESC);
