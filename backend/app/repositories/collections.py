from __future__ import annotations

import json
import sqlite3
import uuid
from typing import Any


def count_all(conn: sqlite3.Connection) -> int:
    row = conn.execute("SELECT COUNT(*) AS total FROM collections").fetchone()
    return int(row["total"]) if row else 0


def list_collections(
    conn: sqlite3.Connection,
    *,
    include_archived: bool = False,
    kind: str | None = None,
) -> list[dict[str, Any]]:
    clauses: list[str] = []
    params: list[Any] = []
    if not include_archived:
        clauses.append("is_archived = 0")
    if kind is not None:
        clauses.append("kind = ?")
        params.append(kind)

    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    rows = conn.execute(
        f"""
        SELECT id, slug, name, description, kind, icon_name, default_sort,
               metadata_schema_json, is_archived, created_by, created_at, updated_at
        FROM collections
        {where}
        ORDER BY is_archived ASC, name COLLATE NOCASE ASC
        """,
        params,
    ).fetchall()
    return [dict(r) for r in rows]


def get_by_id(conn: sqlite3.Connection, collection_id: str) -> dict[str, Any] | None:
    row = conn.execute(
        """
        SELECT id, slug, name, description, kind, icon_name, default_sort,
               metadata_schema_json, is_archived, created_by, created_at, updated_at
        FROM collections
        WHERE id = ?
        """,
        (collection_id,),
    ).fetchone()
    return dict(row) if row else None


def get_by_slug(conn: sqlite3.Connection, slug: str) -> dict[str, Any] | None:
    row = conn.execute(
        """
        SELECT id, slug, name, description, kind, icon_name, default_sort,
               metadata_schema_json, is_archived, created_by, created_at, updated_at
        FROM collections
        WHERE slug = ?
        """,
        (slug,),
    ).fetchone()
    return dict(row) if row else None


def get_status_counts(conn: sqlite3.Connection, collection_id: str) -> dict[str, int]:
    rows = conn.execute(
        """
        SELECT status, COUNT(*) AS cnt
        FROM collection_items
        WHERE collection_id = ?
        GROUP BY status
        """,
        (collection_id,),
    ).fetchall()
    counts = {"planejado": 0, "em_andamento": 0, "concluido": 0}
    for row in rows:
        counts[row["status"]] = int(row["cnt"])
    counts["total"] = counts["planejado"] + counts["em_andamento"] + counts["concluido"]
    return counts


def create_collection(
    conn: sqlite3.Connection,
    *,
    slug: str,
    name: str,
    description: str | None,
    kind: str,
    icon_name: str,
    default_sort: str,
    metadata_schema: dict[str, Any],
    created_by: str,
) -> dict[str, Any]:
    collection_id = str(uuid.uuid4())
    conn.execute(
        """
        INSERT INTO collections (
            id, slug, name, description, kind, icon_name,
            default_sort, metadata_schema_json, created_by
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            collection_id,
            slug,
            name,
            description,
            kind,
            icon_name,
            default_sort,
            json.dumps(metadata_schema, ensure_ascii=False),
            created_by,
        ),
    )
    conn.commit()
    created = get_by_id(conn, collection_id)
    assert created is not None
    return created


def update_collection(
    conn: sqlite3.Connection,
    *,
    collection_id: str,
    updates: dict[str, Any],
) -> dict[str, Any] | None:
    if not updates:
        return get_by_id(conn, collection_id)

    columns: list[str] = []
    params: list[Any] = []
    for key, value in updates.items():
        if key == "metadata_schema":
            columns.append("metadata_schema_json = ?")
            params.append(json.dumps(value, ensure_ascii=False))
        elif key == "is_archived":
            columns.append("is_archived = ?")
            params.append(1 if value else 0)
        else:
            columns.append(f"{key} = ?")
            params.append(value)

    params.append(collection_id)
    conn.execute(
        f"UPDATE collections SET {', '.join(columns)} WHERE id = ?",
        params,
    )
    conn.commit()
    return get_by_id(conn, collection_id)


def delete_collection(conn: sqlite3.Connection, collection_id: str) -> int:
    cursor = conn.execute("DELETE FROM collections WHERE id = ?", (collection_id,))
    conn.commit()
    return cursor.rowcount
