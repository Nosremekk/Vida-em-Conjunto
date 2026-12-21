from __future__ import annotations

import sqlite3
from typing import Any


def get_completed_items_in_range(
    conn: sqlite3.Connection,
    *,
    start_date: str,
    end_date: str,
    collection_id: str | None = None,
) -> list[dict[str, Any]]:
    clauses = [
        "s.status = 'concluido'",
        "substr(COALESCE(s.consumed_at, s.updated_at), 1, 10) BETWEEN ? AND ?",
    ]
    params: list[Any] = [start_date, end_date]
    if collection_id is not None:
        clauses.append("s.collection_id = ?")
        params.append(collection_id)

    where_sql = " AND ".join(clauses)
    rows = conn.execute(
        f"""
        SELECT s.id, s.collection_id, c.name AS collection_name, c.kind AS collection_kind,
               s.title, s.subtitle, s.rating_a, s.rating_b, s.rating_avg, s.rating_diff,
               COALESCE(s.consumed_at, substr(s.updated_at, 1, 10)) AS effective_date
        FROM v_collection_item_stats s
        JOIN collections c ON c.id = s.collection_id
        WHERE {where_sql}
        ORDER BY
            CASE WHEN s.rating_avg IS NULL THEN 1 ELSE 0 END ASC,
            s.rating_avg DESC,
            s.title COLLATE NOCASE ASC
        """,
        params,
    ).fetchall()
    return [dict(r) for r in rows]


def get_posts_counts_in_range(
    conn: sqlite3.Connection,
    *,
    start_date: str,
    end_date: str,
) -> dict[str, int]:
    row = conn.execute(
        """
        SELECT
            COALESCE(SUM(CASE WHEN kind = 'diary' THEN 1 ELSE 0 END), 0) AS posts_diary,
            COALESCE(SUM(CASE WHEN kind = 'note' THEN 1 ELSE 0 END), 0) AS notes_sent,
            COALESCE(SUM(CASE WHEN photo_upload_id IS NOT NULL THEN 1 ELSE 0 END), 0)
                AS photos_shared
        FROM posts
        WHERE substr(COALESCE(taken_at, created_at), 1, 10) BETWEEN ? AND ?
        """,
        (start_date, end_date),
    ).fetchone()
    if row is None:
        return {"posts_diary": 0, "notes_sent": 0, "photos_shared": 0}
    return {
        "posts_diary": int(row["posts_diary"]),
        "notes_sent": int(row["notes_sent"]),
        "photos_shared": int(row["photos_shared"]),
    }


def get_capsules_counts_in_range(
    conn: sqlite3.Connection,
    *,
    start_date: str,
    end_date: str,
) -> dict[str, int]:
    created_row = conn.execute(
        """
        SELECT COUNT(*) AS cnt
        FROM time_capsules
        WHERE substr(created_at, 1, 10) BETWEEN ? AND ?
        """,
        (start_date, end_date),
    ).fetchone()
    opened_row = conn.execute(
        """
        SELECT COUNT(*) AS cnt
        FROM time_capsules
        WHERE opened_at IS NOT NULL
          AND substr(opened_at, 1, 10) BETWEEN ? AND ?
        """,
        (start_date, end_date),
    ).fetchone()
    return {
        "capsules_created": int(created_row["cnt"]) if created_row else 0,
        "capsules_opened": int(opened_row["cnt"]) if opened_row else 0,
    }
