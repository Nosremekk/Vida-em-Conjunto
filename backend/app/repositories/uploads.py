from __future__ import annotations

import sqlite3
from typing import Any


def create_upload(
    conn: sqlite3.Connection,
    *,
    upload_id: str,
    uploaded_by: str | None,
    kind: str,
    storage_path: str,
    thumb_path: str | None,
    mime_type: str,
    width: int,
    height: int,
    size_bytes: int,
    sha256: str,
) -> dict[str, Any]:
    conn.execute(
        """
        INSERT INTO uploads (
            id, uploaded_by, kind, storage_path, thumb_path,
            mime_type, width, height, size_bytes, sha256
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            upload_id,
            uploaded_by,
            kind,
            storage_path,
            thumb_path,
            mime_type,
            width,
            height,
            size_bytes,
            sha256,
        ),
    )
    conn.commit()
    created = get_by_id(conn, upload_id)
    assert created is not None
    return created


def get_by_id(conn: sqlite3.Connection, upload_id: str) -> dict[str, Any] | None:
    row = conn.execute(
        """
        SELECT id, uploaded_by, kind, storage_path, thumb_path,
               mime_type, width, height, size_bytes, sha256, created_at
        FROM uploads
        WHERE id = ?
        """,
        (upload_id,),
    ).fetchone()
    return dict(row) if row else None


def is_locked_by_capsule(conn: sqlite3.Connection, upload_id: str, now_iso: str) -> bool:
    row = conn.execute(
        """
        SELECT 1
        FROM time_capsules
        WHERE photo_upload_id = ?
          AND release_at > ?
        LIMIT 1
        """,
        (upload_id, now_iso),
    ).fetchone()
    return row is not None


def is_referenced(conn: sqlite3.Connection, upload_id: str) -> bool:
    row = conn.execute(
        """
        SELECT 1 FROM users WHERE avatar_upload_id = ?
        UNION ALL
        SELECT 1 FROM collection_items WHERE cover_upload_id = ?
        UNION ALL
        SELECT 1 FROM posts WHERE photo_upload_id = ?
        UNION ALL
        SELECT 1 FROM time_capsules WHERE photo_upload_id = ?
        UNION ALL
        SELECT 1 FROM places WHERE photo_upload_id = ?
        UNION ALL
        SELECT 1 FROM photos WHERE upload_id = ?
        UNION ALL
        SELECT 1 FROM trips WHERE cover_upload_id = ?
        LIMIT 1
        """,
        (upload_id, upload_id, upload_id, upload_id, upload_id, upload_id, upload_id),
    ).fetchone()
    return row is not None


def delete_by_id(conn: sqlite3.Connection, upload_id: str) -> int:
    cursor = conn.execute("DELETE FROM uploads WHERE id = ?", (upload_id,))
    conn.commit()
    return cursor.rowcount
