-- Migração 016: Etiquetas (tags) transversais para posts, fotos e itens da estante

CREATE TABLE IF NOT EXISTS entity_tags (
    entity_type TEXT NOT NULL CHECK (entity_type IN ('post', 'photo', 'item')),
    entity_id   TEXT NOT NULL,
    tag         TEXT NOT NULL,
    created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    PRIMARY KEY (entity_type, entity_id, tag)
);

CREATE INDEX IF NOT EXISTS idx_entity_tags_tag
    ON entity_tags(tag, entity_type);
