-- Migração 005: Nota de status do dia no perfil do usuário

ALTER TABLE users ADD COLUMN status_note TEXT;
ALTER TABLE users ADD COLUMN status_updated_at TEXT;
