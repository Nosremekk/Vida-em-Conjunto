from __future__ import annotations

import sqlite3
import uuid
from typing import Any


def upsert_push_token(
    conn: sqlite3.Connection,
    *,
    user_id: str,
    platform: str,
    push_token: str,
    device_name: str | None,
) -> dict[str, Any]:
    existing = conn.execute(
        "SELECT id FROM device_push_tokens WHERE push_token = ?",
        (push_token,),
    ).fetchone()

    if existing:
        token_id = existing["id"]
        conn.execute(
            """
            UPDATE device_push_tokens
            SET user_id = ?, platform = ?, device_name = ?, is_active = 1
            WHERE id = ?
            """,
            (user_id, platform, device_name, token_id),
        )
    else:
        token_id = str(uuid.uuid4())
        conn.execute(
            """
            INSERT INTO device_push_tokens (id, user_id, platform, push_token, device_name)
            VALUES (?, ?, ?, ?, ?)
            """,
            (token_id, user_id, platform, push_token, device_name),
        )
    conn.commit()
    row = get_by_id(conn, token_id)
    assert row is not None
    return row


def get_by_id(conn: sqlite3.Connection, token_id: str) -> dict[str, Any] | None:
    row = conn.execute(
        """
        SELECT id, user_id, platform, push_token, device_name, is_active, created_at, updated_at
        FROM device_push_tokens
        WHERE id = ?
        """,
        (token_id,),
    ).fetchone()
    return dict(row) if row else None


def list_active_for_user(conn: sqlite3.Connection, user_id: str) -> list[dict[str, Any]]:
    rows = conn.execute(
        """
        SELECT id, user_id, platform, push_token, device_name, is_active, created_at, updated_at
        FROM device_push_tokens
        WHERE user_id = ? AND is_active = 1
        """,
        (user_id,),
    ).fetchall()
    return [dict(r) for r in rows]


def delete_for_user(conn: sqlite3.Connection, *, token_id: str, user_id: str) -> int:
    cursor = conn.execute(
        "DELETE FROM device_push_tokens WHERE id = ? AND user_id = ?",
        (token_id, user_id),
    )
    conn.commit()
    return cursor.rowcount
