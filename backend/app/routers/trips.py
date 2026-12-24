from __future__ import annotations

import re
import sqlite3
import uuid
from datetime import date
from typing import Any, Literal

from fastapi import APIRouter, Response, status
from pydantic import BaseModel, Field

from app.db import utc_now_iso
from app.dependencies import CurrentUserDep, DbDep, WsManagerDep
from app.errors import AppError

router = APIRouter(prefix="/api/v1", tags=["trips"])

_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
DEFAULT_TRIP_LIST_COLOR = "#4A6B82"


class TripCreateRequest(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    destination: str | None = Field(default=None, max_length=160)
    start_date: str = Field(min_length=10, max_length=10)
    end_date: str = Field(min_length=10, max_length=10)
    cover_upload_id: str | None = None
    checklist_list_id: str | None = None
    create_checklist: bool = True
    notes: str | None = Field(default=None, max_length=4000)


class TripUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=160)
    destination: str | None = Field(default=None, max_length=160)
    start_date: str | None = Field(default=None, min_length=10, max_length=10)
    end_date: str | None = Field(default=None, min_length=10, max_length=10)
    cover_upload_id: str | None = None
    checklist_list_id: str | None = None
    notes: str | None = Field(default=None, max_length=4000)


class TripSummaryResponse(BaseModel):
    id: str
    title: str
    destination: str | None = None
    start_date: str
    end_date: str
    cover_upload_id: str | None = None
    cover_url: str | None = None
    cover_thumb_url: str | None = None
    checklist_list_id: str | None = None
    checklist_list_name: str | None = None
    notes: str | None = None
    photos_count: int = 0
    posts_count: int = 0
    places_count: int = 0
    checklist_pending_count: int = 0
    created_by: str
    created_at: str
    updated_at: str


class TripPhotoItem(BaseModel):
    id: str
    upload_id: str
    url: str
    thumb_url: str
    caption: str | None = None
    taken_date: str
    kind: Literal["photo", "sketch"]
    place_id: str | None = None
    place_name: str | None = None
    post_id: str | None = None
    is_favorite: bool = False
    created_by: str
    author_display_name: str
    created_at: str
    updated_at: str


class TripPostItem(BaseModel):
    id: str
    author_id: str
    author_role: Literal["partner_a", "partner_b"]
    author_display_name: str
    author_accent_color: str
    kind: Literal["diary", "note"]
    body: str
    photo_upload_id: str | None = None
    photo_url: str | None = None
    photo_thumb_url: str | None = None
    taken_at: str | None = None
    created_at: str


class TripPlaceItem(BaseModel):
    id: str
    name: str
    category: str
    location_text: str | None = None
    status: str
    visit_date: str | None = None
    photo_upload_id: str | None = None
    photo_url: str | None = None
    photo_thumb_url: str | None = None
    rating_a: float | None = None
    rating_b: float | None = None
    rating_avg: float | None = None
    notes_a: str | None = None
    notes_b: str | None = None


class TripChecklistItem(BaseModel):
    id: str
    list_id: str | None = None
    text: str
    is_done: bool
    created_by: str
    done_by: str | None = None
    created_at: str
    done_at: str | None = None


class TripDetailResponse(TripSummaryResponse):
    photos: list[TripPhotoItem]
    posts: list[TripPostItem]
    places: list[TripPlaceItem]
    checklist_items: list[TripChecklistItem]


_SELECT_SUMMARY = """
SELECT
    t.id,
    t.title,
    t.destination,
    t.start_date,
    t.end_date,
    t.cover_upload_id,
    t.checklist_list_id,
    cl.name AS checklist_list_name,
    t.notes,
    t.created_by,
    t.created_at,
    t.updated_at,
    (
        SELECT COUNT(*)
        FROM photos ph
        WHERE substr(ph.taken_date, 1, 10) BETWEEN t.start_date AND t.end_date
    ) AS photos_count,
    (
        SELECT COUNT(*)
        FROM posts p
        WHERE substr(COALESCE(p.taken_at, p.created_at), 1, 10) BETWEEN t.start_date AND t.end_date
    ) AS posts_count,
    (
        SELECT COUNT(*)
        FROM places pl
        WHERE pl.visit_date IS NOT NULL
          AND substr(pl.visit_date, 1, 10) BETWEEN t.start_date AND t.end_date
    ) AS places_count,
    CASE
        WHEN t.checklist_list_id IS NULL THEN 0
        ELSE (
            SELECT COUNT(*)
            FROM checklist_items ci
            WHERE ci.list_id = t.checklist_list_id
              AND ci.is_done = 0
        )
    END AS checklist_pending_count
FROM trips t
LEFT JOIN checklist_lists cl ON cl.id = t.checklist_list_id
"""


def _validate_required_title(raw: str) -> str:
    value = raw.strip()
    if not value:
        raise AppError(
            status_code=422,
            code="VALIDATION_ERROR",
            message="Informe o título da viagem.",
        )
    return value


def _normalize_optional_text(raw: str | None) -> str | None:
    if raw is None:
        return None
    value = raw.strip()
    return value or None


def _validate_iso_date(raw: str, label: str) -> str:
    value = raw.strip()
    if not _DATE_RE.match(value):
        raise AppError(
            status_code=422,
            code="VALIDATION_ERROR",
            message=f"Informe {label} no formato AAAA-MM-DD.",
        )
    try:
        date.fromisoformat(value)
    except ValueError as exc:
        raise AppError(
            status_code=422,
            code="VALIDATION_ERROR",
            message=f"{label.capitalize()} inválida.",
        ) from exc
    return value


def _validate_date_range(start_date: str, end_date: str) -> None:
    if start_date > end_date:
        raise AppError(
            status_code=422,
            code="VALIDATION_ERROR",
            message="A data de início deve ser anterior ou igual à data de término.",
        )


def _assert_upload_exists(conn: sqlite3.Connection, upload_id: str) -> None:
    row = conn.execute("SELECT id FROM uploads WHERE id = ?", (upload_id,)).fetchone()
    if row is None:
        raise AppError(
            status_code=422,
            code="INVALID_REFERENCE",
            message="Referência de imagem de capa inválida.",
        )


def _assert_checklist_list_exists(conn: sqlite3.Connection, list_id: str) -> None:
    row = conn.execute("SELECT id FROM checklist_lists WHERE id = ?", (list_id,)).fetchone()
    if row is None:
        raise AppError(
            status_code=422,
            code="INVALID_REFERENCE",
            message="Lista de roteiro e malas não encontrada.",
        )


def _summary_from_row(row: sqlite3.Row | dict[str, Any]) -> TripSummaryResponse:
    cover_id = row["cover_upload_id"]
    return TripSummaryResponse(
        id=row["id"],
        title=row["title"],
        destination=row["destination"],
        start_date=row["start_date"],
        end_date=row["end_date"],
        cover_upload_id=cover_id,
        cover_url=f"/api/v1/uploads/{cover_id}" if cover_id else None,
        cover_thumb_url=f"/api/v1/uploads/{cover_id}?thumb=true" if cover_id else None,
        checklist_list_id=row["checklist_list_id"],
        checklist_list_name=row["checklist_list_name"],
        notes=row["notes"],
        photos_count=int(row["photos_count"]),
        posts_count=int(row["posts_count"]),
        places_count=int(row["places_count"]),
        checklist_pending_count=int(row["checklist_pending_count"]),
        created_by=row["created_by"],
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


def _fetch_trip_summary(conn: sqlite3.Connection, trip_id: str) -> TripSummaryResponse:
    row = conn.execute(f"{_SELECT_SUMMARY} WHERE t.id = ?", (trip_id,)).fetchone()
    if row is None:
        raise AppError(
            status_code=404,
            code="TRIP_NOT_FOUND",
            message="Viagem não encontrada.",
        )
    return _summary_from_row(row)


def _fetch_trip_photos(
    conn: sqlite3.Connection,
    start_date: str,
    end_date: str,
) -> list[TripPhotoItem]:
    rows = conn.execute(
        """
        SELECT
            ph.id,
            ph.upload_id,
            ph.caption,
            ph.taken_date,
            ph.kind,
            ph.place_id,
            pl.name AS place_name,
            ph.post_id,
            ph.is_favorite,
            ph.created_by,
            u.display_name AS author_display_name,
            ph.created_at,
            ph.updated_at
        FROM photos ph
        JOIN users u ON u.id = ph.created_by
        LEFT JOIN places pl ON pl.id = ph.place_id
        WHERE substr(ph.taken_date, 1, 10) BETWEEN ? AND ?
        ORDER BY substr(ph.taken_date, 1, 10) ASC, ph.created_at ASC
        """,
        (start_date, end_date),
    ).fetchall()
    return [
        TripPhotoItem(
            id=r["id"],
            upload_id=r["upload_id"],
            url=f"/api/v1/uploads/{r['upload_id']}",
            thumb_url=f"/api/v1/uploads/{r['upload_id']}?thumb=true",
            caption=r["caption"],
            taken_date=r["taken_date"],
            kind=r["kind"],
            place_id=r["place_id"],
            place_name=r["place_name"],
            post_id=r["post_id"],
            is_favorite=bool(r["is_favorite"]),
            created_by=r["created_by"],
            author_display_name=r["author_display_name"],
            created_at=r["created_at"],
            updated_at=r["updated_at"],
        )
        for r in rows
    ]


def _fetch_trip_posts(
    conn: sqlite3.Connection,
    start_date: str,
    end_date: str,
) -> list[TripPostItem]:
    rows = conn.execute(
        """
        SELECT
            p.id,
            p.author_id,
            u.role AS author_role,
            u.display_name AS author_display_name,
            u.accent_color AS author_accent_color,
            p.kind,
            p.body,
            p.photo_upload_id,
            p.taken_at,
            p.created_at
        FROM posts p
        JOIN users u ON u.id = p.author_id
        WHERE substr(COALESCE(p.taken_at, p.created_at), 1, 10) BETWEEN ? AND ?
        ORDER BY substr(COALESCE(p.taken_at, p.created_at), 1, 10) ASC, p.created_at ASC
        """,
        (start_date, end_date),
    ).fetchall()
    return [
        TripPostItem(
            id=r["id"],
            author_id=r["author_id"],
            author_role=r["author_role"],
            author_display_name=r["author_display_name"],
            author_accent_color=r["author_accent_color"],
            kind=r["kind"],
            body=r["body"],
            photo_upload_id=r["photo_upload_id"],
            photo_url=(
                f"/api/v1/uploads/{r['photo_upload_id']}" if r["photo_upload_id"] else None
            ),
            photo_thumb_url=(
                f"/api/v1/uploads/{r['photo_upload_id']}?thumb=true"
                if r["photo_upload_id"]
                else None
            ),
            taken_at=r["taken_at"],
            created_at=r["created_at"],
        )
        for r in rows
    ]


def _fetch_trip_places(
    conn: sqlite3.Connection,
    start_date: str,
    end_date: str,
) -> list[TripPlaceItem]:
    rows = conn.execute(
        """
        SELECT
            id,
            name,
            category,
            location_text,
            status,
            visit_date,
            photo_upload_id,
            rating_a,
            rating_b,
            rating_avg,
            notes_a,
            notes_b
        FROM v_place_stats
        WHERE visit_date IS NOT NULL
          AND substr(visit_date, 1, 10) BETWEEN ? AND ?
        ORDER BY substr(visit_date, 1, 10) ASC, created_at ASC
        """,
        (start_date, end_date),
    ).fetchall()
    return [
        TripPlaceItem(
            id=r["id"],
            name=r["name"],
            category=r["category"],
            location_text=r["location_text"],
            status=r["status"],
            visit_date=r["visit_date"],
            photo_upload_id=r["photo_upload_id"],
            photo_url=(
                f"/api/v1/uploads/{r['photo_upload_id']}" if r["photo_upload_id"] else None
            ),
            photo_thumb_url=(
                f"/api/v1/uploads/{r['photo_upload_id']}?thumb=true"
                if r["photo_upload_id"]
                else None
            ),
            rating_a=r["rating_a"],
            rating_b=r["rating_b"],
            rating_avg=r["rating_avg"],
            notes_a=r["notes_a"],
            notes_b=r["notes_b"],
        )
        for r in rows
    ]


def _fetch_trip_checklist_items(
    conn: sqlite3.Connection,
    checklist_list_id: str | None,
) -> list[TripChecklistItem]:
    if not checklist_list_id:
        return []
    rows = conn.execute(
        """
        SELECT id, list_id, text, is_done, created_by, done_by, created_at, done_at
        FROM checklist_items
        WHERE list_id = ?
        ORDER BY is_done ASC, created_at ASC
        """,
        (checklist_list_id,),
    ).fetchall()
    return [
        TripChecklistItem(
            id=r["id"],
            list_id=r["list_id"],
            text=r["text"],
            is_done=bool(r["is_done"]),
            created_by=r["created_by"],
            done_by=r["done_by"],
            created_at=r["created_at"],
            done_at=r["done_at"],
        )
        for r in rows
    ]


@router.get("/trips", response_model=list[TripSummaryResponse])
def list_trips(
    _current_user: CurrentUserDep,
    conn: DbDep,
) -> list[TripSummaryResponse]:
    rows = conn.execute(
        f"{_SELECT_SUMMARY} ORDER BY t.start_date DESC, t.end_date DESC, t.created_at DESC"
    ).fetchall()
    return [_summary_from_row(r) for r in rows]


@router.post(
    "/trips",
    response_model=TripSummaryResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_trip(
    payload: TripCreateRequest,
    current_user: CurrentUserDep,
    conn: DbDep,
    ws_manager: WsManagerDep,
) -> TripSummaryResponse:
    title = _validate_required_title(payload.title)
    destination = _normalize_optional_text(payload.destination)
    start_date = _validate_iso_date(payload.start_date, "a data de início")
    end_date = _validate_iso_date(payload.end_date, "a data de término")
    _validate_date_range(start_date, end_date)
    notes = _normalize_optional_text(payload.notes)

    cover_upload_id = _normalize_optional_text(payload.cover_upload_id)
    if cover_upload_id is not None:
        _assert_upload_exists(conn, cover_upload_id)

    checklist_list_id = _normalize_optional_text(payload.checklist_list_id)
    created_checklist_id: str | None = None
    now = utc_now_iso()

    if checklist_list_id is not None:
        _assert_checklist_list_exists(conn, checklist_list_id)
    elif payload.create_checklist:
        max_row = conn.execute(
            "SELECT COALESCE(MAX(position), -1) AS max_pos FROM checklist_lists"
        ).fetchone()
        next_pos = int(max_row["max_pos"]) + 1 if max_row is not None else 0
        list_name = f"Viagem: {title}"[:60]
        created_checklist_id = str(uuid.uuid4())
        checklist_list_id = created_checklist_id
        conn.execute(
            """
            INSERT INTO checklist_lists (
                id, name, color, position, created_by, created_at, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                created_checklist_id,
                list_name,
                DEFAULT_TRIP_LIST_COLOR,
                next_pos,
                current_user["id"],
                now,
                now,
            ),
        )

    trip_id = str(uuid.uuid4())
    conn.execute(
        """
        INSERT INTO trips (
            id, title, destination, start_date, end_date,
            cover_upload_id, checklist_list_id, notes,
            created_by, created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            trip_id,
            title,
            destination,
            start_date,
            end_date,
            cover_upload_id,
            checklist_list_id,
            notes,
            current_user["id"],
            now,
            now,
        ),
    )
    conn.commit()

    trip = _fetch_trip_summary(conn, trip_id)
    await ws_manager.broadcast(
        event="trips.updated",
        payload={"action": "created", "trip_id": trip.id},
    )
    if created_checklist_id is not None:
        await ws_manager.broadcast(
            event="checklist.updated",
            payload={"list_id": created_checklist_id},
        )
    return trip


@router.get("/trips/{trip_id}", response_model=TripDetailResponse)
def get_trip_detail(
    trip_id: str,
    _current_user: CurrentUserDep,
    conn: DbDep,
) -> TripDetailResponse:
    summary = _fetch_trip_summary(conn, trip_id)
    photos = _fetch_trip_photos(conn, summary.start_date, summary.end_date)
    posts = _fetch_trip_posts(conn, summary.start_date, summary.end_date)
    places = _fetch_trip_places(conn, summary.start_date, summary.end_date)
    checklist_items = _fetch_trip_checklist_items(conn, summary.checklist_list_id)
    return TripDetailResponse(
        **summary.model_dump(),
        photos=photos,
        posts=posts,
        places=places,
        checklist_items=checklist_items,
    )


@router.patch("/trips/{trip_id}", response_model=TripSummaryResponse)
async def update_trip(
    trip_id: str,
    payload: TripUpdateRequest,
    _current_user: CurrentUserDep,
    conn: DbDep,
    ws_manager: WsManagerDep,
) -> TripSummaryResponse:
    existing = conn.execute("SELECT * FROM trips WHERE id = ?", (trip_id,)).fetchone()
    if existing is None:
        raise AppError(
            status_code=404,
            code="TRIP_NOT_FOUND",
            message="Viagem não encontrada.",
        )

    fields_set = payload.model_fields_set

    if "title" in fields_set:
        if payload.title is None:
            raise AppError(
                status_code=422,
                code="VALIDATION_ERROR",
                message="Informe o título da viagem.",
            )
        title = _validate_required_title(payload.title)
    else:
        title = existing["title"]

    destination = (
        _normalize_optional_text(payload.destination)
        if "destination" in fields_set
        else existing["destination"]
    )

    if "start_date" in fields_set:
        if payload.start_date is None:
            raise AppError(
                status_code=422,
                code="VALIDATION_ERROR",
                message="Informe a data de início no formato AAAA-MM-DD.",
            )
        start_date = _validate_iso_date(payload.start_date, "a data de início")
    else:
        start_date = existing["start_date"]

    if "end_date" in fields_set:
        if payload.end_date is None:
            raise AppError(
                status_code=422,
                code="VALIDATION_ERROR",
                message="Informe a data de término no formato AAAA-MM-DD.",
            )
        end_date = _validate_iso_date(payload.end_date, "a data de término")
    else:
        end_date = existing["end_date"]

    _validate_date_range(start_date, end_date)

    if "cover_upload_id" in fields_set:
        cover_upload_id = _normalize_optional_text(payload.cover_upload_id)
        if cover_upload_id is not None:
            _assert_upload_exists(conn, cover_upload_id)
    else:
        cover_upload_id = existing["cover_upload_id"]

    if "checklist_list_id" in fields_set:
        checklist_list_id = _normalize_optional_text(payload.checklist_list_id)
        if checklist_list_id is not None:
            _assert_checklist_list_exists(conn, checklist_list_id)
    else:
        checklist_list_id = existing["checklist_list_id"]

    notes = (
        _normalize_optional_text(payload.notes)
        if "notes" in fields_set
        else existing["notes"]
    )

    now = utc_now_iso()
    conn.execute(
        """
        UPDATE trips
        SET title = ?,
            destination = ?,
            start_date = ?,
            end_date = ?,
            cover_upload_id = ?,
            checklist_list_id = ?,
            notes = ?,
            updated_at = ?
        WHERE id = ?
        """,
        (
            title,
            destination,
            start_date,
            end_date,
            cover_upload_id,
            checklist_list_id,
            notes,
            now,
            trip_id,
        ),
    )
    conn.commit()

    updated = _fetch_trip_summary(conn, trip_id)
    await ws_manager.broadcast(
        event="trips.updated",
        payload={"action": "updated", "trip_id": updated.id},
    )
    return updated


@router.delete("/trips/{trip_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_trip(
    trip_id: str,
    _current_user: CurrentUserDep,
    conn: DbDep,
    ws_manager: WsManagerDep,
) -> Response:
    cursor = conn.execute("DELETE FROM trips WHERE id = ?", (trip_id,))
    conn.commit()
    if cursor.rowcount == 0:
        raise AppError(
            status_code=404,
            code="TRIP_NOT_FOUND",
            message="Viagem não encontrada.",
        )

    await ws_manager.broadcast(
        event="trips.updated",
        payload={"action": "deleted", "trip_id": trip_id},
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)
