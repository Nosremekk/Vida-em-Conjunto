from __future__ import annotations

import sqlite3
import uuid
from typing import Any


def list_all(conn: sqlite3.Connection) -> list[dict[str, Any]]:
    rows = conn.execute(
        """
        SELECT id, title, description, event_date, kind, created_by, created_at, updated_at
        FROM milestones
        ORDER BY event_date ASC, created_at DESC
        """
    ).fetchall()
    return [dict(r) for r in rows]


def get_by_id(conn: sqlite3.Connection, milestone_id: str) -> dict[str, Any] | None:
    row = conn.execute(
        """
        SELECT id, title, description, event_date, kind, created_by, created_at, updated_at
        FROM milestones
        WHERE id = ?
        """,
        (milestone_id,),
    ).fetchone()
    return dict(row) if row else None


def create_milestone(
    conn: sqlite3.Connection,
    *,
    title: str,
    description: str | None,
    event_date: str,
    kind: str,
    created_by: str,
) -> dict[str, Any]:
    milestone_id = str(uuid.uuid4())
    conn.execute(
        """
        INSERT INTO milestones (id, title, description, event_date, kind, created_by)
        VALUES (?, ?, ?, ?, ?, ?)
        """,
        (milestone_id, title, description, event_date, kind, created_by),
    )
    conn.commit()
    created = get_by_id(conn, milestone_id)
    assert created is not None
    return created


def update_milestone(
    conn: sqlite3.Connection,
    *,
    milestone_id: str,
    updates: dict[str, Any],
) -> dict[str, Any] | None:
    if not updates:
        return get_by_id(conn, milestone_id)
    columns = [f"{k} = ?" for k in updates]
    params = [*updates.values(), milestone_id]
    conn.execute(f"UPDATE milestones SET {', '.join(columns)} WHERE id = ?", params)
    conn.commit()
    return get_by_id(conn, milestone_id)


def delete_milestone(conn: sqlite3.Connection, milestone_id: str) -> int:
    cursor = conn.execute("DELETE FROM milestones WHERE id = ?", (milestone_id,))
    conn.commit()
    return cursor.rowcount
