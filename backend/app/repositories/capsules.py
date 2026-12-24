from __future__ import annotations

import json
import sqlite3
import uuid
from typing import Any


def _public_select_sql() -> str:
    return """
        SELECT c.id, c.author_id, c.title, c.teaser, c.kind, c.release_at,
               c.collection_id, c.opened_at, c.created_at, c.updated_at,
               c.is_unlocked, c.payload_text, c.payload_json, c.photo_upload_id,
               c.audio_upload_id,
               CASE WHEN c.is_unlocked = 1 THEN au.duration_sec ELSE NULL END AS audio_duration_sec,
               u.role AS author_role, u.display_name AS author_display_name,
               u.accent_color AS author_accent_color
        FROM v_time_capsules_public c
        JOIN users u ON u.id = c.author_id
        LEFT JOIN audio_uploads au ON au.id = c.audio_upload_id
    """


def list_public(conn: sqlite3.Connection) -> list[dict[str, Any]]:
    rows = conn.execute(
        f"""
        {_public_select_sql()}
        ORDER BY c.is_unlocked ASC, c.release_at ASC, c.created_at DESC
        """
    ).fetchall()
    return [dict(r) for r in rows]


def get_public_by_id(conn: sqlite3.Connection, capsule_id: str) -> dict[str, Any] | None:
    row = conn.execute(
        f"{_public_select_sql()} WHERE c.id = ?",
        (capsule_id,),
    ).fetchone()
    return dict(row) if row else None


def create_capsule(
    conn: sqlite3.Connection,
    *,
    author_id: str,
    title: str,
    teaser: str | None,
    kind: str,
    release_at: str,
    payload_text: str | None,
    payload_json: dict[str, Any] | list[Any] | None,
    photo_upload_id: str | None,
    audio_upload_id: str | None = None,
    collection_id: str | None,
) -> dict[str, Any]:
    capsule_id = str(uuid.uuid4())
    serialized_json = (
        json.dumps(payload_json, ensure_ascii=False) if payload_json is not None else None
    )
    conn.execute(
        """
        INSERT INTO time_capsules (
            id, author_id, title, teaser, kind, release_at,
            payload_text, payload_json, photo_upload_id, audio_upload_id, collection_id
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            capsule_id,
            author_id,
            title,
            teaser,
            kind,
            release_at,
            payload_text,
            serialized_json,
            photo_upload_id,
            audio_upload_id,
            collection_id,
        ),
    )
    conn.commit()
    created = get_public_by_id(conn, capsule_id)
    assert created is not None
    return created


def mark_opened(conn: sqlite3.Connection, *, capsule_id: str, opened_at: str) -> dict[str, Any]:
    conn.execute(
        "UPDATE time_capsules SET opened_at = ? WHERE id = ? AND opened_at IS NULL",
        (opened_at, capsule_id),
    )
    conn.commit()
    updated = get_public_by_id(conn, capsule_id)
    assert updated is not None
    return updated


def delete_capsule(conn: sqlite3.Connection, capsule_id: str) -> int:
    cursor = conn.execute("DELETE FROM time_capsules WHERE id = ?", (capsule_id,))
    conn.commit()
    return cursor.rowcount
