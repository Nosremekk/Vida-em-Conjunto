from __future__ import annotations

import sqlite3
import uuid
from typing import Any


def get_by_id(conn: sqlite3.Connection, user_id: str) -> dict[str, Any] | None:
    row = conn.execute(
        """
        SELECT id, role, username, display_name, password_hash, accent_color,
               avatar_upload_id, status_note, status_updated_at, created_at, updated_at
        FROM users
        WHERE id = ?
        """,
        (user_id,),
    ).fetchone()
    return dict(row) if row else None


def get_by_username(conn: sqlite3.Connection, username: str) -> dict[str, Any] | None:
    row = conn.execute(
        """
        SELECT id, role, username, display_name, password_hash, accent_color,
               avatar_upload_id, status_note, status_updated_at, created_at, updated_at
        FROM users
        WHERE username = ?
        """,
        (username,),
    ).fetchone()
    return dict(row) if row else None


def get_by_role(conn: sqlite3.Connection, role: str) -> dict[str, Any] | None:
    row = conn.execute(
        """
        SELECT id, role, username, display_name, password_hash, accent_color,
               avatar_upload_id, status_note, status_updated_at, created_at, updated_at
        FROM users
        WHERE role = ?
        """,
        (role,),
    ).fetchone()
    return dict(row) if row else None


def list_all(conn: sqlite3.Connection) -> list[dict[str, Any]]:
    rows = conn.execute(
        """
        SELECT id, role, username, display_name, password_hash, accent_color,
               avatar_upload_id, status_note, status_updated_at, created_at, updated_at
        FROM users
        ORDER BY role ASC
        """
    ).fetchall()
    return [dict(r) for r in rows]


def create_user(
    conn: sqlite3.Connection,
    *,
    role: str,
    username: str,
    display_name: str,
    password_hash: str,
    accent_color: str,
) -> dict[str, Any]:
    user_id = str(uuid.uuid4())
    conn.execute(
        """
        INSERT INTO users (id, role, username, display_name, password_hash, accent_color)
        VALUES (?, ?, ?, ?, ?, ?)
        """,
        (user_id, role, username, display_name, password_hash, accent_color),
    )
    conn.commit()
    created = get_by_id(conn, user_id)
    assert created is not None
    return created


def update_profile(
    conn: sqlite3.Connection,
    *,
    user_id: str,
    display_name: str | None = None,
    accent_color: str | None = None,
    avatar_upload_id: str | None = None,
    update_avatar: bool = False,
    status_note: str | None = None,
    status_updated_at: str | None = None,
    update_status_note: bool = False,
) -> dict[str, Any] | None:
    fields: list[str] = []
    params: list[Any] = []

    if display_name is not None:
        fields.append("display_name = ?")
        params.append(display_name)
    if accent_color is not None:
        fields.append("accent_color = ?")
        params.append(accent_color)
    if update_avatar:
        fields.append("avatar_upload_id = ?")
        params.append(avatar_upload_id)
    if update_status_note:
        fields.append("status_note = ?")
        params.append(status_note)
        fields.append("status_updated_at = ?")
        params.append(status_updated_at)

    if not fields:
        return get_by_id(conn, user_id)

    params.append(user_id)
    conn.execute(
        f"UPDATE users SET {', '.join(fields)} WHERE id = ?",
        params,
    )
    conn.commit()
    return get_by_id(conn, user_id)
