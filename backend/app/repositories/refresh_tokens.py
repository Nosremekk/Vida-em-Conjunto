from __future__ import annotations

import sqlite3
import uuid
from typing import Any


def create_token(
    conn: sqlite3.Connection,
    *,
    user_id: str,
    token_hash: str,
    device_name: str | None,
    expires_at: str,
) -> dict[str, Any]:
    token_id = str(uuid.uuid4())
    conn.execute(
        """
        INSERT INTO refresh_tokens (id, user_id, token_hash, device_name, expires_at)
        VALUES (?, ?, ?, ?, ?)
        """,
        (token_id, user_id, token_hash, device_name, expires_at),
    )
    conn.commit()
    row = conn.execute(
        "SELECT id, user_id, token_hash, device_name, expires_at, revoked_at, created_at "
        "FROM refresh_tokens WHERE id = ?",
        (token_id,),
    ).fetchone()
    assert row is not None
    return dict(row)


def get_by_hash(conn: sqlite3.Connection, token_hash: str) -> dict[str, Any] | None:
    row = conn.execute(
        """
        SELECT id, user_id, token_hash, device_name, expires_at, revoked_at, created_at
        FROM refresh_tokens
        WHERE token_hash = ?
        """,
        (token_hash,),
    ).fetchone()
    return dict(row) if row else None


def revoke_by_id(conn: sqlite3.Connection, token_id: str, revoked_at: str) -> None:
    conn.execute(
        "UPDATE refresh_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL",
        (revoked_at, token_id),
    )
    conn.commit()


def revoke_by_hash_for_user(
    conn: sqlite3.Connection,
    *,
    token_hash: str,
    user_id: str,
    revoked_at: str,
) -> int:
    cursor = conn.execute(
        """
        UPDATE refresh_tokens
        SET revoked_at = ?
        WHERE token_hash = ? AND user_id = ? AND revoked_at IS NULL
        """,
        (revoked_at, token_hash, user_id),
    )
    conn.commit()
    return cursor.rowcount
