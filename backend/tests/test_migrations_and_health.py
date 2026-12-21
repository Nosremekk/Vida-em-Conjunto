from __future__ import annotations

import sqlite3
import uuid

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.db import get_db_connection, run_migrations


def test_health_endpoint_ok(client: TestClient) -> None:
    resp = client.get("/api/v1/health")
    assert resp.status_code == 200
    assert resp.json() == {"status": "ok", "db": "ok"}


def test_sqlite_wal_pragmas_and_schema(client: TestClient, test_settings: Settings) -> None:
    # Triggers app startup via client fixture
    assert test_settings.db_path.exists()
    assert test_settings.uploads_dir.exists()

    with get_db_connection(test_settings.db_path) as conn:
        journal_mode = conn.execute("PRAGMA journal_mode;").fetchone()[0]
        foreign_keys = conn.execute("PRAGMA foreign_keys;").fetchone()[0]
        assert str(journal_mode).lower() == "wal"
        assert foreign_keys == 1

        tables = {
            row["name"]
            for row in conn.execute(
                "SELECT name FROM sqlite_master WHERE type = 'table'"
            ).fetchall()
        }
        expected_tables = {
            "schema_migrations",
            "uploads",
            "users",
            "refresh_tokens",
            "collections",
            "collection_items",
            "collection_item_history",
            "posts",
            "post_comments",
            "widget_state",
            "device_push_tokens",
            "time_capsules",
            "games",
            "game_moves",
        }
        assert expected_tables.issubset(tables)

        views = {
            row["name"]
            for row in conn.execute(
                "SELECT name FROM sqlite_master WHERE type = 'view'"
            ).fetchall()
        }
        assert {"v_collection_item_stats", "v_time_capsules_public"}.issubset(views)

    # Re-executar migrações deve ser idempotente (nenhuma nova aplicada)
    applied_again = run_migrations(test_settings.db_path)
    assert applied_again == []


def test_trigger_blocks_third_user(client: TestClient, test_settings: Settings) -> None:
    with get_db_connection(test_settings.db_path) as conn:
        count = conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]
        assert count == 2

        with pytest.raises(sqlite3.IntegrityError, match="Máximo de 2 usuários"):
            conn.execute(
                """
                INSERT INTO users (id, role, username, display_name, password_hash, accent_color)
                VALUES (?, 'partner_a', 'intruso', 'Intruso', 'hash', '#000000')
                """,
                (str(uuid.uuid4()),),
            )
