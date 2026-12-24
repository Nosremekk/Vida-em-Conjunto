from __future__ import annotations

import sqlite3
import uuid
from typing import Any


def _post_select_sql() -> str:
    return """
        SELECT p.id, p.author_id, p.kind, p.body, p.photo_upload_id,
               p.audio_upload_id, au.duration_sec AS audio_duration_sec,
               p.send_to_widget, p.is_favorite, p.taken_at, p.created_at, p.updated_at,
               u.role AS author_role, u.display_name AS author_display_name,
               u.accent_color AS author_accent_color, u.avatar_upload_id AS author_avatar_upload_id,
               (SELECT COUNT(*) FROM post_comments pc WHERE pc.post_id = p.id) AS comments_count
        FROM posts p
        JOIN users u ON u.id = p.author_id
        LEFT JOIN audio_uploads au ON au.id = p.audio_upload_id
    """


def get_by_id(conn: sqlite3.Connection, post_id: str) -> dict[str, Any] | None:
    row = conn.execute(f"{_post_select_sql()} WHERE p.id = ?", (post_id,)).fetchone()
    return dict(row) if row else None


def list_posts(
    conn: sqlite3.Connection,
    *,
    kind: str | None = None,
    author_role: str | None = None,
    favorite: bool | None = None,
    limit: int = 20,
    offset: int = 0,
) -> tuple[list[dict[str, Any]], int]:
    clauses: list[str] = []
    params: list[Any] = []
    if kind is not None:
        clauses.append("p.kind = ?")
        params.append(kind)
    if author_role is not None:
        clauses.append("u.role = ?")
        params.append(author_role)
    if favorite is not None:
        clauses.append("p.is_favorite = ?")
        params.append(1 if favorite else 0)

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""

    total_row = conn.execute(
        f"SELECT COUNT(*) AS total FROM posts p JOIN users u ON u.id = p.author_id {where_sql}",
        params,
    ).fetchone()
    total = int(total_row["total"]) if total_row else 0

    rows = conn.execute(
        f"""
        {_post_select_sql()}
        {where_sql}
        ORDER BY p.created_at DESC, p.id DESC
        LIMIT ? OFFSET ?
        """,
        [*params, limit, offset],
    ).fetchall()
    return [dict(r) for r in rows], total


def create_post(
    conn: sqlite3.Connection,
    *,
    author_id: str,
    author_role: str,
    kind: str,
    body: str,
    photo_upload_id: str | None,
    audio_upload_id: str | None = None,
    send_to_widget: bool,
    taken_at: str | None,
    now_iso: str,
) -> dict[str, Any]:
    post_id = str(uuid.uuid4())
    conn.execute(
        """
        INSERT INTO posts (
            id, author_id, kind, body, photo_upload_id, audio_upload_id,
            send_to_widget, taken_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            post_id,
            author_id,
            kind,
            body,
            photo_upload_id,
            audio_upload_id,
            1 if send_to_widget else 0,
            taken_at,
        ),
    )
    if send_to_widget:
        upsert_widget_slots(
            conn,
            post_id=post_id,
            author_id=author_id,
            author_role=author_role,
            updated_at=now_iso,
            commit=False,
        )
    conn.commit()
    created = get_by_id(conn, post_id)
    assert created is not None
    return created


def update_post(
    conn: sqlite3.Connection,
    *,
    post_id: str,
    updates: dict[str, Any],
    author_id: str,
    author_role: str,
    refresh_widget: bool,
    now_iso: str,
) -> dict[str, Any] | None:
    if updates:
        columns: list[str] = []
        params: list[Any] = []
        for key, value in updates.items():
            if key in ("send_to_widget", "is_favorite"):
                columns.append(f"{key} = ?")
                params.append(1 if value else 0)
            else:
                columns.append(f"{key} = ?")
                params.append(value)
        params.append(post_id)
        conn.execute(f"UPDATE posts SET {', '.join(columns)} WHERE id = ?", params)

    if refresh_widget:
        upsert_widget_slots(
            conn,
            post_id=post_id,
            author_id=author_id,
            author_role=author_role,
            updated_at=now_iso,
            commit=False,
        )
    conn.commit()
    return get_by_id(conn, post_id)


def delete_post(conn: sqlite3.Connection, post_id: str) -> int:
    cursor = conn.execute("DELETE FROM posts WHERE id = ?", (post_id,))
    conn.commit()
    return cursor.rowcount


def list_comments(conn: sqlite3.Connection, post_id: str) -> list[dict[str, Any]]:
    rows = conn.execute(
        """
        SELECT pc.id, pc.post_id, pc.author_id, pc.body, pc.created_at, pc.updated_at,
               u.role AS author_role, u.display_name AS author_display_name,
               u.accent_color AS author_accent_color, u.avatar_upload_id AS author_avatar_upload_id
        FROM post_comments pc
        JOIN users u ON u.id = pc.author_id
        WHERE pc.post_id = ?
        ORDER BY pc.created_at ASC, pc.id ASC
        """,
        (post_id,),
    ).fetchall()
    return [dict(r) for r in rows]


def get_comment_by_id(
    conn: sqlite3.Connection,
    *,
    post_id: str,
    comment_id: str,
) -> dict[str, Any] | None:
    row = conn.execute(
        """
        SELECT pc.id, pc.post_id, pc.author_id, pc.body, pc.created_at, pc.updated_at,
               u.role AS author_role, u.display_name AS author_display_name,
               u.accent_color AS author_accent_color, u.avatar_upload_id AS author_avatar_upload_id
        FROM post_comments pc
        JOIN users u ON u.id = pc.author_id
        WHERE pc.post_id = ? AND pc.id = ?
        """,
        (post_id, comment_id),
    ).fetchone()
    return dict(row) if row else None


def create_comment(
    conn: sqlite3.Connection,
    *,
    post_id: str,
    author_id: str,
    body: str,
) -> dict[str, Any]:
    comment_id = str(uuid.uuid4())
    conn.execute(
        """
        INSERT INTO post_comments (id, post_id, author_id, body)
        VALUES (?, ?, ?, ?)
        """,
        (comment_id, post_id, author_id, body),
    )
    conn.commit()
    created = get_comment_by_id(conn, post_id=post_id, comment_id=comment_id)
    assert created is not None
    return created


def delete_comment(conn: sqlite3.Connection, *, post_id: str, comment_id: str) -> int:
    cursor = conn.execute(
        "DELETE FROM post_comments WHERE post_id = ? AND id = ?",
        (post_id, comment_id),
    )
    conn.commit()
    return cursor.rowcount


def upsert_widget_slots(
    conn: sqlite3.Connection,
    *,
    post_id: str,
    author_id: str,
    author_role: str,
    updated_at: str,
    commit: bool = True,
) -> None:
    partner_slot = "latest_partner_a" if author_role == "partner_a" else "latest_partner_b"
    for slot in ("latest_any", partner_slot):
        conn.execute(
            """
            INSERT INTO widget_state (slot, post_id, author_id, updated_at)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(slot) DO UPDATE SET
                post_id = excluded.post_id,
                author_id = excluded.author_id,
                updated_at = excluded.updated_at
            """,
            (slot, post_id, author_id, updated_at),
        )
    if commit:
        conn.commit()


def is_post_in_widget_state(conn: sqlite3.Connection, post_id: str) -> bool:
    row = conn.execute(
        "SELECT 1 FROM widget_state WHERE post_id = ? LIMIT 1",
        (post_id,),
    ).fetchone()
    return row is not None


def get_widget_slot(conn: sqlite3.Connection, slot: str) -> dict[str, Any] | None:
    row = conn.execute(
        """
        SELECT ws.slot, ws.updated_at, ws.post_id,
               p.kind, p.body, p.photo_upload_id, p.created_at AS post_created_at,
               u.role AS author_role, u.display_name AS author_display_name,
               u.accent_color AS author_accent_color, u.avatar_upload_id AS author_avatar_upload_id
        FROM widget_state ws
        LEFT JOIN posts p ON p.id = ws.post_id
        LEFT JOIN users u ON u.id = p.author_id
        WHERE ws.slot = ?
        """,
        (slot,),
    ).fetchone()
    return dict(row) if row else None


def list_reactions_for_posts(
    conn: sqlite3.Connection,
    post_ids: list[str],
) -> dict[str, list[dict[str, Any]]]:
    if not post_ids:
        return {}
    placeholders = ", ".join("?" for _ in post_ids)
    rows = conn.execute(
        f"""
        SELECT post_id, user_id, kind, created_at
        FROM post_reactions
        WHERE post_id IN ({placeholders})
        ORDER BY created_at ASC, user_id ASC
        """,
        post_ids,
    ).fetchall()
    grouped: dict[str, list[dict[str, Any]]] = {pid: [] for pid in post_ids}
    for row in rows:
        grouped.setdefault(row["post_id"], []).append(dict(row))
    return grouped


def toggle_reaction(
    conn: sqlite3.Connection,
    *,
    post_id: str,
    user_id: str,
    kind: str,
) -> bool:
    existing = conn.execute(
        """
        SELECT 1
        FROM post_reactions
        WHERE post_id = ? AND user_id = ? AND kind = ?
        """,
        (post_id, user_id, kind),
    ).fetchone()
    if existing is not None:
        conn.execute(
            """
            DELETE FROM post_reactions
            WHERE post_id = ? AND user_id = ? AND kind = ?
            """,
            (post_id, user_id, kind),
        )
        conn.commit()
        return False

    conn.execute(
        """
        INSERT INTO post_reactions (post_id, user_id, kind)
        VALUES (?, ?, ?)
        """,
        (post_id, user_id, kind),
    )
    conn.commit()
    return True
