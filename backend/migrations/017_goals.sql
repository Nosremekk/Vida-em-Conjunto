-- Migração 017: Plano de Metas do casal (metas + etapas/subtarefas)

CREATE TABLE IF NOT EXISTS goals (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    description TEXT,
    category TEXT NOT NULL DEFAULT 'outro'
        CHECK (category IN ('casa', 'viagem', 'financas', 'saude', 'carreira', 'casal', 'outro')),
    horizon TEXT NOT NULL DEFAULT 'medio_prazo'
        CHECK (horizon IN ('curto_prazo', 'medio_prazo', 'longo_prazo', 'sonho')),
    status TEXT NOT NULL DEFAULT 'planejada'
        CHECK (status IN ('planejada', 'em_andamento', 'concluida', 'pausada')),
    target_date TEXT,
    progress INTEGER NOT NULL DEFAULT 0 CHECK (progress >= 0 AND progress <= 100),
    created_by TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS goal_steps (
    id TEXT PRIMARY KEY,
    goal_id TEXT NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    is_done INTEGER NOT NULL DEFAULT 0 CHECK (is_done IN (0, 1)),
    position INTEGER NOT NULL DEFAULT 0,
    done_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    done_at TEXT,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_goals_status_updated ON goals(status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_goals_horizon ON goals(horizon);
CREATE INDEX IF NOT EXISTS idx_goal_steps_goal_pos ON goal_steps(goal_id, position ASC, created_at ASC);
