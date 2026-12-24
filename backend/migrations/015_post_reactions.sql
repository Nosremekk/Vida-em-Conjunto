-- 015_post_reactions.sql
-- Reações discretas nos registros do Diário (posts)

CREATE TABLE IF NOT EXISTS post_reactions (
    post_id     TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind        TEXT NOT NULL CHECK (kind IN ('heart', 'bookmark', 'quote')),
    created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    PRIMARY KEY (post_id, user_id, kind)
);

CREATE INDEX IF NOT EXISTS idx_post_reactions_post
    ON post_reactions(post_id);
