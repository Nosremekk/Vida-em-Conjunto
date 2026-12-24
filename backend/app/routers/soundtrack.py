from __future__ import annotations

import re
import sqlite3
import uuid
from datetime import date
from typing import Any, Literal
from urllib.parse import urlparse

from fastapi import APIRouter, Query, Response, status
from pydantic import BaseModel, Field

from app.db import utc_now_iso
from app.dependencies import CurrentUserDep, DbDep, WsManagerDep
from app.errors import AppError

router = APIRouter(prefix="/api/v1", tags=["soundtrack"])

_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")

_SELECT_WITH_AUTHOR = """
SELECT
    s.id,
    s.title,
    s.artist,
    s.link_url,
    s.memory_date,
    s.why_note,
    s.is_favorite,
    s.created_by,
    u.display_name AS author_display_name,
    u.role AS author_role,
    s.created_at,
    s.updated_at
FROM soundtrack_tracks s
JOIN users u ON u.id = s.created_by
"""


class SoundtrackTrackCreateRequest(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    artist: str = Field(min_length=1, max_length=200)
    link_url: str | None = Field(default=None, max_length=1000)
    memory_date: str | None = Field(default=None, max_length=10)
    why_note: str | None = Field(default=None, max_length=2000)
    is_favorite: bool = False


class SoundtrackTrackUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    artist: str | None = Field(default=None, min_length=1, max_length=200)
    link_url: str | None = Field(default=None, max_length=1000)
    memory_date: str | None = Field(default=None, max_length=10)
    why_note: str | None = Field(default=None, max_length=2000)
    is_favorite: bool | None = None


class SoundtrackTrackResponse(BaseModel):
    id: str
    title: str
    artist: str
    link_url: str | None = None
    memory_date: str | None = None
    why_note: str | None = None
    is_favorite: bool
    created_by: str
    author_display_name: str
    author_role: Literal["partner_a", "partner_b"]
    created_at: str
    updated_at: str


def _validate_required_text(raw: str, label: str) -> str:
    value = raw.strip()
    if not value:
        raise AppError(
            status_code=422,
            code="VALIDATION_ERROR",
            message=f"Informe {label}.",
        )
    return value


def _normalize_optional_text(raw: str | None) -> str | None:
    if raw is None:
        return None
    value = raw.strip()
    return value or None


def _validate_link_url(raw: str | None) -> str | None:
    value = _normalize_optional_text(raw)
    if value is None:
        return None
    if not (value.startswith("http://") or value.startswith("https://")):
        raise AppError(
            status_code=422,
            code="VALIDATION_ERROR",
            message="Informe um link válido começando com http:// ou https://.",
        )
    parsed = urlparse(value)
    if not parsed.netloc:
        raise AppError(
            status_code=422,
            code="VALIDATION_ERROR",
            message="Informe um link válido começando com http:// ou https://.",
        )
    return value


def _validate_memory_date(raw: str | None) -> str | None:
    value = _normalize_optional_text(raw)
    if value is None:
        return None
    if not _DATE_RE.match(value):
        raise AppError(
            status_code=422,
            code="VALIDATION_ERROR",
            message="Informe a data no formato AAAA-MM-DD.",
        )
    try:
        date.fromisoformat(value)
    except ValueError as exc:
        raise AppError(
            status_code=422,
            code="VALIDATION_ERROR",
            message="Data inválida.",
        ) from exc
    return value


def _escape_like(term: str) -> str:
    return term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _row_to_response(row: sqlite3.Row | dict[str, Any]) -> SoundtrackTrackResponse:
    return SoundtrackTrackResponse(
        id=row["id"],
        title=row["title"],
        artist=row["artist"],
        link_url=row["link_url"],
        memory_date=row["memory_date"],
        why_note=row["why_note"],
        is_favorite=bool(row["is_favorite"]),
        created_by=row["created_by"],
        author_display_name=row["author_display_name"],
        author_role=row["author_role"],
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


def _fetch_track(conn: sqlite3.Connection, track_id: str) -> SoundtrackTrackResponse:
    row = conn.execute(
        f"{_SELECT_WITH_AUTHOR} WHERE s.id = ?",
        (track_id,),
    ).fetchone()
    if row is None:
        raise AppError(
            status_code=404,
            code="NOT_FOUND",
            message="Música não encontrada.",
        )
    return _row_to_response(row)


@router.get("/soundtrack", response_model=list[SoundtrackTrackResponse])
def list_soundtrack_tracks(
    _current_user: CurrentUserDep,
    conn: DbDep,
    favorite: bool | None = Query(default=None),
    q: str | None = Query(default=None),
) -> list[SoundtrackTrackResponse]:
    clauses: list[str] = []
    params: list[Any] = []

    if favorite is True:
        clauses.append("s.is_favorite = 1")

    if q is not None and q.strip():
        pattern = f"%{_escape_like(q.strip())}%"
        clauses.append(
            "(s.title LIKE ? ESCAPE '\\' COLLATE NOCASE "
            "OR s.artist LIKE ? ESCAPE '\\' COLLATE NOCASE "
            "OR COALESCE(s.why_note, '') LIKE ? ESCAPE '\\' COLLATE NOCASE)"
        )
        params.extend([pattern, pattern, pattern])

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    sql = (
        f"{_SELECT_WITH_AUTHOR} "
        f"{where_sql} "
        "ORDER BY s.is_favorite DESC, s.memory_date DESC, s.created_at DESC"
    )
    rows = conn.execute(sql, params).fetchall()
    return [_row_to_response(row) for row in rows]


@router.post(
    "/soundtrack",
    response_model=SoundtrackTrackResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_soundtrack_track(
    payload: SoundtrackTrackCreateRequest,
    current_user: CurrentUserDep,
    conn: DbDep,
    ws_manager: WsManagerDep,
) -> SoundtrackTrackResponse:
    title = _validate_required_text(payload.title, "o título da música")
    artist = _validate_required_text(payload.artist, "o artista")
    link_url = _validate_link_url(payload.link_url)
    memory_date = _validate_memory_date(payload.memory_date)
    why_note = _normalize_optional_text(payload.why_note)
    is_favorite = 1 if payload.is_favorite else 0

    track_id = str(uuid.uuid4())
    now = utc_now_iso()

    conn.execute(
        """
        INSERT INTO soundtrack_tracks (
            id, title, artist, link_url, memory_date, why_note,
            is_favorite, created_by, created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            track_id,
            title,
            artist,
            link_url,
            memory_date,
            why_note,
            is_favorite,
            current_user["id"],
            now,
            now,
        ),
    )
    conn.commit()

    track = _fetch_track(conn, track_id)
    await ws_manager.broadcast(
        event="soundtrack.updated",
        payload={"action": "created", "track_id": track.id},
    )
    return track


@router.patch("/soundtrack/{track_id}", response_model=SoundtrackTrackResponse)
async def update_soundtrack_track(
    track_id: str,
    payload: SoundtrackTrackUpdateRequest,
    _current_user: CurrentUserDep,
    conn: DbDep,
    ws_manager: WsManagerDep,
) -> SoundtrackTrackResponse:
    existing = conn.execute(
        "SELECT * FROM soundtrack_tracks WHERE id = ?",
        (track_id,),
    ).fetchone()
    if existing is None:
        raise AppError(
            status_code=404,
            code="NOT_FOUND",
            message="Música não encontrada.",
        )

    fields_set = payload.model_fields_set

    if "title" in fields_set:
        if payload.title is None:
            raise AppError(
                status_code=422,
                code="VALIDATION_ERROR",
                message="Informe o título da música.",
            )
        title = _validate_required_text(payload.title, "o título da música")
    else:
        title = existing["title"]

    if "artist" in fields_set:
        if payload.artist is None:
            raise AppError(
                status_code=422,
                code="VALIDATION_ERROR",
                message="Informe o artista.",
            )
        artist = _validate_required_text(payload.artist, "o artista")
    else:
        artist = existing["artist"]

    link_url = (
        _validate_link_url(payload.link_url)
        if "link_url" in fields_set
        else existing["link_url"]
    )
    memory_date = (
        _validate_memory_date(payload.memory_date)
        if "memory_date" in fields_set
        else existing["memory_date"]
    )
    why_note = (
        _normalize_optional_text(payload.why_note)
        if "why_note" in fields_set
        else existing["why_note"]
    )
    if "is_favorite" in fields_set and payload.is_favorite is not None:
        is_favorite = 1 if payload.is_favorite else 0
    else:
        is_favorite = existing["is_favorite"]

    now = utc_now_iso()
    conn.execute(
        """
        UPDATE soundtrack_tracks
        SET title = ?,
            artist = ?,
            link_url = ?,
            memory_date = ?,
            why_note = ?,
            is_favorite = ?,
            updated_at = ?
        WHERE id = ?
        """,
        (title, artist, link_url, memory_date, why_note, is_favorite, now, track_id),
    )
    conn.commit()

    track = _fetch_track(conn, track_id)
    await ws_manager.broadcast(
        event="soundtrack.updated",
        payload={"action": "updated", "track_id": track.id},
    )
    return track


@router.delete("/soundtrack/{track_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_soundtrack_track(
    track_id: str,
    _current_user: CurrentUserDep,
    conn: DbDep,
    ws_manager: WsManagerDep,
) -> Response:
    cursor = conn.execute(
        "DELETE FROM soundtrack_tracks WHERE id = ?",
        (track_id,),
    )
    conn.commit()
    if cursor.rowcount == 0:
        raise AppError(
            status_code=404,
            code="NOT_FOUND",
            message="Música não encontrada.",
        )

    await ws_manager.broadcast(
        event="soundtrack.updated",
        payload={"action": "deleted", "track_id": track_id},
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)
