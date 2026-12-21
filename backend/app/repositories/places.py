from __future__ import annotations

import sqlite3
import uuid
from typing import Any


def list_places(
    conn: sqlite3.Connection,
    *,
    status: str | None = None,
    category: str | None = None,
    q: str | None = None,
) -> list[dict[str, Any]]:
    clauses: list[str] = []
    params: list[Any] = []
    if status is not None:
        clauses.append("status = ?")
        params.append(status)
    if category is not None:
        clauses.append("category = ?")
        params.append(category)
    if q is not None and q.strip():
        pattern = f"%{q.strip()}%"
        clauses.append("(name LIKE ? OR COALESCE(location_text, '') LIKE ?)")
        params.extend([pattern, pattern])

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    rows = conn.execute(
        f"""
        SELECT id, name, category, location_text, status, visit_date, photo_upload_id,
               rating_a, rating_b, rating_avg, notes_a, notes_b, created_by, created_at, updated_at
        FROM v_place_stats
        {where_sql}
        ORDER BY updated_at DESC, created_at DESC
        """,
        params,
    ).fetchall()
    return [dict(r) for r in rows]


def get_by_id(conn: sqlite3.Connection, place_id: str) -> dict[str, Any] | None:
    row = conn.execute(
        """
        SELECT id, name, category, location_text, status, visit_date, photo_upload_id,
               rating_a, rating_b, rating_avg, notes_a, notes_b, created_by, created_at, updated_at
        FROM v_place_stats
        WHERE id = ?
        """,
        (place_id,),
    ).fetchone()
    return dict(row) if row else None


def create_place(
    conn: sqlite3.Connection,
    *,
    name: str,
    category: str,
    location_text: str | None,
    status: str,
    visit_date: str | None,
    photo_upload_id: str | None,
    rating_a: float | None,
    rating_b: float | None,
    notes_a: str | None,
    notes_b: str | None,
    created_by: str,
) -> dict[str, Any]:
    place_id = str(uuid.uuid4())
    conn.execute(
        """
        INSERT INTO places (
            id, name, category, location_text, status, visit_date,
            photo_upload_id, rating_a, rating_b, notes_a, notes_b, created_by
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            place_id,
            name,
            category,
            location_text,
            status,
            visit_date,
            photo_upload_id,
            rating_a,
            rating_b,
            notes_a,
            notes_b,
            created_by,
        ),
    )
    conn.commit()
    created = get_by_id(conn, place_id)
    assert created is not None
    return created


def update_place(
    conn: sqlite3.Connection,
    *,
    place_id: str,
    updates: dict[str, Any],
) -> dict[str, Any] | None:
    if not updates:
        return get_by_id(conn, place_id)
    columns = [f"{k} = ?" for k in updates]
    params = [*updates.values(), place_id]
    conn.execute(f"UPDATE places SET {', '.join(columns)} WHERE id = ?", params)
    conn.commit()
    return get_by_id(conn, place_id)


def delete_place(conn: sqlite3.Connection, place_id: str) -> int:
    cursor = conn.execute("DELETE FROM places WHERE id = ?", (place_id,))
    conn.commit()
    return cursor.rowcount
