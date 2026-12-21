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


def get_photos_in_range(
    conn: sqlite3.Connection,
    *,
    start_date: str,
    end_date: str,
    limit: int = 12,
) -> tuple[list[dict[str, Any]], list[str]]:
    all_rows = conn.execute(
        """
        SELECT ph.id, ph.upload_id, ph.caption, ph.taken_date,
               pl.name AS place_name
        FROM photos ph
        LEFT JOIN places pl ON pl.id = ph.place_id
        WHERE ph.kind = 'photo'
          AND ph.taken_date BETWEEN ? AND ?
        ORDER BY ph.taken_date DESC, ph.created_at DESC
        """,
        (start_date, end_date),
    ).fetchall()
    rows_dicts = [dict(r) for r in all_rows]
    dates = [r["taken_date"] for r in rows_dicts]
    return rows_dicts[:limit], dates


def get_milestones_in_range(
    conn: sqlite3.Connection,
    *,
    start_date: str,
    end_date: str,
) -> list[dict[str, Any]]:
    rows = conn.execute(
        """
        SELECT id, title, event_date, kind, description
        FROM milestones
        ORDER BY event_date DESC
        """
    ).fetchall()
    start_md = start_date[5:10]
    end_md = end_date[5:10]
    same_year = start_date[:4] == end_date[:4]
    matched: list[dict[str, Any]] = []
    for r in rows:
        item = dict(r)
        ev_date = str(item["event_date"])[:10]
        if start_date <= ev_date <= end_date:
            matched.append(item)
        elif item["kind"] == "recurring_annual":
            md = ev_date[5:10]
            if same_year:
                if start_md <= md <= end_md:
                    matched.append(item)
            else:
                if md >= start_md or md <= end_md:
                    matched.append(item)
    return matched


def get_post_dates_in_range(
    conn: sqlite3.Connection,
    *,
    start_date: str,
    end_date: str,
) -> list[str]:
    rows = conn.execute(
        """
        SELECT substr(COALESCE(taken_at, created_at), 1, 10) AS effective_date
        FROM posts
        WHERE substr(COALESCE(taken_at, created_at), 1, 10) BETWEEN ? AND ?
        """,
        (start_date, end_date),
    ).fetchall()
    return [str(r["effective_date"]) for r in rows if r["effective_date"]]
