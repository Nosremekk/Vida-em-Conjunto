from __future__ import annotations

import json
import sqlite3
import uuid
from typing import Any

SORT_EXPRESSIONS: dict[str, str] = {
    "updated_desc": "s.updated_at DESC",
    "rating_avg_desc": (
        "CASE WHEN s.rating_avg IS NULL THEN 1 ELSE 0 END ASC, "
        "s.rating_avg DESC, s.updated_at DESC"
    ),
    "consumed_desc": (
        "CASE WHEN s.consumed_at IS NULL THEN 1 ELSE 0 END ASC, "
        "s.consumed_at DESC, s.updated_at DESC"
    ),
    "title_asc": "s.title COLLATE NOCASE ASC",
    "planned_asc": (
        "CASE WHEN s.planned_for IS NULL THEN 1 ELSE 0 END ASC, "
        "s.planned_for ASC, s.updated_at DESC"
    ),
}


def get_by_id(conn: sqlite3.Connection, item_id: str) -> dict[str, Any] | None:
    row = conn.execute(
        """
        SELECT s.*, c.name AS collection_name, c.kind AS collection_kind
        FROM v_collection_item_stats s
        JOIN collections c ON c.id = s.collection_id
        WHERE s.id = ?
        """,
        (item_id,),
    ).fetchone()
    return dict(row) if row else None


def list_items(
    conn: sqlite3.Connection,
    *,
    collection_id: str,
    status: str | None = None,
    favorite: bool | None = None,
    q: str | None = None,
    sort: str = "updated_desc",
    limit: int = 20,
    offset: int = 0,
) -> tuple[list[dict[str, Any]], int]:
    clauses = ["s.collection_id = ?"]
    params: list[Any] = [collection_id]

    if status is not None:
        clauses.append("s.status = ?")
        params.append(status)

    if favorite is True:
        clauses.append("s.is_favorite = 1")

    if q is not None and q.strip():
        pattern = f"%{q.strip()}%"
        clauses.append(
            "(s.title LIKE ? OR COALESCE(s.subtitle, '') LIKE ? OR s.metadata_json LIKE ?)"
        )
        params.extend([pattern, pattern, pattern])

    where_sql = " AND ".join(clauses)
    order_sql = SORT_EXPRESSIONS.get(sort, SORT_EXPRESSIONS["updated_desc"])

    total_row = conn.execute(
        f"SELECT COUNT(*) AS total FROM v_collection_item_stats s WHERE {where_sql}",
        params,
    ).fetchone()
    total = int(total_row["total"]) if total_row else 0

    rows = conn.execute(
        f"""
        SELECT s.*, c.name AS collection_name, c.kind AS collection_kind
        FROM v_collection_item_stats s
        JOIN collections c ON c.id = s.collection_id
        WHERE {where_sql}
        ORDER BY {order_sql}
        LIMIT ? OFFSET ?
        """,
        [*params, limit, offset],
    ).fetchall()
    return [dict(r) for r in rows], total


def list_planner_items(
    conn: sqlite3.Connection,
    *,
    status: str | None = None,
    collection_id: str | None = None,
    favorite: bool | None = None,
    limit: int = 20,
    offset: int = 0,
) -> tuple[list[dict[str, Any]], int]:
    clauses = ["c.is_archived = 0"]
    params: list[Any] = []

    if status is not None:
        clauses.append("s.status = ?")
        params.append(status)
    else:
        clauses.append("s.status IN ('planejado', 'em_andamento')")

    if collection_id is not None:
        clauses.append("s.collection_id = ?")
        params.append(collection_id)

    if favorite is True:
        clauses.append("s.is_favorite = 1")

    where_sql = " AND ".join(clauses)

    total_row = conn.execute(
        f"""
        SELECT COUNT(*) AS total
        FROM v_collection_item_stats s
        JOIN collections c ON c.id = s.collection_id
        WHERE {where_sql}
        """,
        params,
    ).fetchone()
    total = int(total_row["total"]) if total_row else 0

    rows = conn.execute(
        f"""
        SELECT s.*, c.name AS collection_name, c.kind AS collection_kind
        FROM v_collection_item_stats s
        JOIN collections c ON c.id = s.collection_id
        WHERE {where_sql}
        ORDER BY
            CASE WHEN s.status = 'em_andamento' THEN 0 ELSE 1 END ASC,
            CASE WHEN s.planned_for IS NULL THEN 1 ELSE 0 END ASC,
            s.planned_for ASC,
            s.updated_at DESC
        LIMIT ? OFFSET ?
        """,
        [*params, limit, offset],
    ).fetchall()
    return [dict(r) for r in rows], total


def list_favorite_items(
    conn: sqlite3.Connection,
    *,
    limit: int = 50,
    offset: int = 0,
) -> tuple[list[dict[str, Any]], int]:
    total_row = conn.execute(
        """
        SELECT COUNT(*) AS total
        FROM v_collection_item_stats s
        JOIN collections c ON c.id = s.collection_id
        WHERE c.is_archived = 0 AND s.is_favorite = 1
        """
    ).fetchone()
    total = int(total_row["total"]) if total_row else 0
    rows = conn.execute(
        """
        SELECT s.*, c.name AS collection_name, c.kind AS collection_kind
        FROM v_collection_item_stats s
        JOIN collections c ON c.id = s.collection_id
        WHERE c.is_archived = 0 AND s.is_favorite = 1
        ORDER BY s.updated_at DESC
        LIMIT ? OFFSET ?
        """,
        (limit, offset),
    ).fetchall()
    return [dict(r) for r in rows], total


def create_item(
    conn: sqlite3.Connection,
    *,
    collection_id: str,
    title: str,
    subtitle: str | None,
    status: str,
    metadata: dict[str, Any],
    cover_upload_id: str | None,
    rating_a: float | None,
    rating_b: float | None,
    review_a: str | None,
    review_b: str | None,
    planned_for: str | None,
    consumed_at: str | None,
    user_id: str,
) -> dict[str, Any]:
    item_id = str(uuid.uuid4())
    conn.execute(
        """
        INSERT INTO collection_items (
            id, collection_id, title, subtitle, status, metadata_json,
            cover_upload_id, rating_a, rating_b, review_a, review_b,
            planned_for, consumed_at, created_by, updated_by
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            item_id,
            collection_id,
            title,
            subtitle,
            status,
            json.dumps(metadata, ensure_ascii=False),
            cover_upload_id,
            rating_a,
            rating_b,
            review_a,
            review_b,
            planned_for,
            consumed_at,
            user_id,
            user_id,
        ),
    )
    add_history(
        conn,
        item_id=item_id,
        changed_by=user_id,
        action="created",
        diff={"title": {"from": None, "to": title}, "status": {"from": None, "to": status}},
        commit=False,
    )
    conn.commit()
    created = get_by_id(conn, item_id)
    assert created is not None
    return created


def update_item(
    conn: sqlite3.Connection,
    *,
    item_id: str,
    updates: dict[str, Any],
    updated_by: str,
    history_action: str | None = None,
    history_diff: dict[str, Any] | None = None,
) -> dict[str, Any] | None:
    if not updates:
        return get_by_id(conn, item_id)

    columns: list[str] = []
    params: list[Any] = []
    for key, value in updates.items():
        if key == "metadata":
            columns.append("metadata_json = ?")
            params.append(json.dumps(value, ensure_ascii=False))
        elif key == "is_favorite":
            columns.append("is_favorite = ?")
            params.append(1 if value else 0)
        else:
            columns.append(f"{key} = ?")
            params.append(value)

    columns.append("updated_by = ?")
    params.append(updated_by)
    params.append(item_id)

    conn.execute(
        f"UPDATE collection_items SET {', '.join(columns)} WHERE id = ?",
        params,
    )
    if history_action and history_diff:
        add_history(
            conn,
            item_id=item_id,
            changed_by=updated_by,
            action=history_action,
            diff=history_diff,
            commit=False,
        )
    conn.commit()
    return get_by_id(conn, item_id)


def delete_item(conn: sqlite3.Connection, item_id: str) -> int:
    cursor = conn.execute("DELETE FROM collection_items WHERE id = ?", (item_id,))
    conn.commit()
    return cursor.rowcount


def add_history(
    conn: sqlite3.Connection,
    *,
    item_id: str,
    changed_by: str,
    action: str,
    diff: dict[str, Any],
    commit: bool = True,
) -> None:
    conn.execute(
        """
        INSERT INTO collection_item_history (item_id, changed_by, action, diff_json)
        VALUES (?, ?, ?, ?)
        """,
        (item_id, changed_by, action, json.dumps(diff, ensure_ascii=False)),
    )
    if commit:
        conn.commit()


def list_history(conn: sqlite3.Connection, item_id: str) -> list[dict[str, Any]]:
    rows = conn.execute(
        """
        SELECT id, item_id, changed_by, action, diff_json, created_at
        FROM collection_item_history
        WHERE item_id = ?
        ORDER BY id DESC
        """,
        (item_id,),
    ).fetchall()
    return [dict(r) for r in rows]
