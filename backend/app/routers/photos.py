from __future__ import annotations

import random
import sqlite3
import uuid
from datetime import datetime
from typing import Annotated, Any, Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Query, Response, status
from pydantic import BaseModel, Field

from app.db import utc_now_iso
from app.dependencies import CurrentUserDep, DbDep, WsManagerDep
from app.errors import AppError
from app.repositories import uploads as uploads_repo
from app.schemas.posts import PostCreateRequest
from app.services import posts as posts_service

router = APIRouter(prefix="/api/v1", tags=["photos"])
SAO_PAULO_TZ = ZoneInfo("America/Sao_Paulo")

PhotoKind = Literal["photo", "sketch"]
PhotoKindFilter = Literal["photo", "sketch", "all"]


class PhotoCreateRequest(BaseModel):
    upload_id: str = Field(min_length=1)
    caption: str | None = Field(default=None, max_length=500)
    taken_date: str | None = Field(default=None, max_length=10)
    kind: PhotoKind = "photo"
    place_id: str | None = None
    share_to_feed: bool = False


class PhotoUpdateRequest(BaseModel):
    caption: str | None = Field(default=None, max_length=500)
    taken_date: str | None = Field(default=None, max_length=10)
    place_id: str | None = None
    is_favorite: bool | None = None


class PhotoResponse(BaseModel):
    id: str
    upload_id: str
    url: str
    thumb_url: str
    caption: str | None
    taken_date: str
    kind: PhotoKind
    place_id: str | None
    place_name: str | None
    post_id: str | None
    is_favorite: bool = False
    created_by: str
    author_display_name: str
    created_at: str
    updated_at: str


class ContextLink(BaseModel):
    id: str
    type: Literal["post", "milestone", "place", "capsule"]
    title: str
    snippet: str | None = None
    date: str | None = None


class PhotoContextResponse(BaseModel):
    photo_id: str
    taken_date: str
    posts: list[ContextLink]
    milestones: list[ContextLink]
    places: list[ContextLink]
    capsules: list[ContextLink]


def _today_sp() -> str:
    return datetime.now(SAO_PAULO_TZ).date().isoformat()


def _validate_date(raw: str | None) -> str:
    if not raw or not raw.strip():
        return _today_sp()
    cleaned = raw.strip()[:10]
    if len(cleaned) != 10 or cleaned[4] != "-" or cleaned[7] != "-":
        raise AppError(
            status_code=422,
            code="INVALID_DATE",
            message="Informe a data no formato YYYY-MM-DD.",
        )
    return cleaned


def _row_to_response(row: dict[str, Any]) -> PhotoResponse:
    uid = row["upload_id"]
    return PhotoResponse(
        id=row["id"],
        upload_id=uid,
        url=f"/api/v1/uploads/{uid}",
        thumb_url=f"/api/v1/uploads/{uid}?thumb=true",
        caption=row["caption"],
        taken_date=row["taken_date"],
        kind=row["kind"],
        place_id=row["place_id"],
        place_name=row["place_name"],
        post_id=row["post_id"],
        is_favorite=bool(row.get("is_favorite", 0)),
        created_by=row["created_by"],
        author_display_name=row["author_display_name"],
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


def ensure_photo_record(
    conn: sqlite3.Connection,
    *,
    upload_id: str,
    caption: str | None,
    taken_date: str | None,
    kind: PhotoKind,
    place_id: str | None,
    post_id: str | None,
    created_by: str,
) -> None:
    existing = conn.execute(
        "SELECT id FROM photos WHERE upload_id = ? LIMIT 1",
        (upload_id,),
    ).fetchone()
    if existing is not None:
        return
    now = utc_now_iso()
    date_str = (taken_date or now)[:10]
    conn.execute(
        """
        INSERT INTO photos (
            id, upload_id, caption, taken_date, kind, place_id, post_id,
            created_by, created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            str(uuid.uuid4()),
            upload_id,
            caption,
            date_str,
            kind,
            place_id,
            post_id,
            created_by,
            now,
            now,
        ),
    )
    conn.commit()


def _fetch_photo_by_id(conn: sqlite3.Connection, photo_id: str) -> dict[str, Any] | None:
    row = conn.execute(
        """
        SELECT ph.id, ph.upload_id, ph.caption, ph.taken_date, ph.kind,
               ph.place_id, pl.name AS place_name, ph.post_id, ph.is_favorite,
               ph.created_by, u.display_name AS author_display_name,
               ph.created_at, ph.updated_at
        FROM photos ph
        JOIN users u ON u.id = ph.created_by
        LEFT JOIN places pl ON pl.id = ph.place_id
        WHERE ph.id = ?
        """,
        (photo_id,),
    ).fetchone()
    return dict(row) if row else None


@router.get("/photos", response_model=list[PhotoResponse])
def list_photos(
    _current_user: CurrentUserDep,
    conn: DbDep,
    kind: PhotoKindFilter = "photo",
    place_id: str | None = None,
    month: str | None = None,
    favorite: bool | None = None,
    q: str | None = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 100,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> list[PhotoResponse]:
    clauses: list[str] = []
    params: list[Any] = []

    if kind != "all":
        clauses.append("ph.kind = ?")
        params.append(kind)
    if place_id:
        clauses.append("ph.place_id = ?")
        params.append(place_id)
    if month and len(month.strip()) >= 7:
        clauses.append("substr(ph.taken_date, 1, 7) = ?")
        params.append(month.strip()[:7])
    if favorite is True:
        clauses.append("ph.is_favorite = 1")
    if q and q.strip():
        like = f"%{q.strip()}%"
        clauses.append(
            "(COALESCE(ph.caption, '') LIKE ? OR ph.taken_date LIKE ? "
            "OR COALESCE(pl.name, '') LIKE ?)"
        )
        params.extend([like, like, like])

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    rows = conn.execute(
        f"""
        SELECT ph.id, ph.upload_id, ph.caption, ph.taken_date, ph.kind,
               ph.place_id, pl.name AS place_name, ph.post_id, ph.is_favorite,
               ph.created_by, u.display_name AS author_display_name,
               ph.created_at, ph.updated_at
        FROM photos ph
        JOIN users u ON u.id = ph.created_by
        LEFT JOIN places pl ON pl.id = ph.place_id
        {where_sql}
        ORDER BY ph.taken_date DESC, ph.created_at DESC
        LIMIT ? OFFSET ?
        """,
        [*params, limit, offset],
    ).fetchall()
    return [_row_to_response(dict(r)) for r in rows]


@router.get("/photos/memories", response_model=list[PhotoResponse])
def list_photo_memories(
    _current_user: CurrentUserDep,
    conn: DbDep,
    kind: PhotoKindFilter = "photo",
    place_id: str | None = None,
    month: str | None = None,
    favorite: bool | None = None,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
) -> list[PhotoResponse]:
    clauses: list[str] = []
    params: list[Any] = []

    if kind != "all":
        clauses.append("ph.kind = ?")
        params.append(kind)
    if place_id:
        clauses.append("ph.place_id = ?")
        params.append(place_id)
    if month and len(month.strip()) >= 7:
        clauses.append("substr(ph.taken_date, 1, 7) = ?")
        params.append(month.strip()[:7])
    if favorite is True:
        clauses.append("ph.is_favorite = 1")

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    rows = conn.execute(
        f"""
        SELECT ph.id, ph.upload_id, ph.caption, ph.taken_date, ph.kind,
               ph.place_id, pl.name AS place_name, ph.post_id, ph.is_favorite,
               ph.created_by, u.display_name AS author_display_name,
               ph.created_at, ph.updated_at
        FROM photos ph
        JOIN users u ON u.id = ph.created_by
        LEFT JOIN places pl ON pl.id = ph.place_id
        {where_sql}
        ORDER BY ph.taken_date DESC, ph.created_at DESC
        LIMIT 120
        """,
        params,
    ).fetchall()
    items = [_row_to_response(dict(r)) for r in rows]
    if not place_id and not month and len(items) > 1:
        random.shuffle(items)
    return items[:limit]


@router.post("/photos", response_model=PhotoResponse, status_code=status.HTTP_201_CREATED)
async def create_photo(
    payload: PhotoCreateRequest,
    current_user: CurrentUserDep,
    conn: DbDep,
    ws_manager: WsManagerDep,
) -> PhotoResponse:
    if uploads_repo.get_by_id(conn, payload.upload_id) is None:
        raise AppError(
            status_code=404,
            code="UPLOAD_NOT_FOUND",
            message="Upload de imagem não encontrado.",
        )

    taken_date = _validate_date(payload.taken_date)
    caption = payload.caption.strip() if payload.caption and payload.caption.strip() else None
    post_id: str | None = None

    if payload.share_to_feed:
        post, _ = posts_service.create_post(
            conn,
            payload=PostCreateRequest(
                kind="diary",
                body=caption or "Foto adicionada ao álbum.",
                photo_upload_id=payload.upload_id,
                send_to_widget=False,
                taken_at=f"{taken_date}T12:00:00Z",
            ),
            current_user=current_user,
        )
        post_id = post.id
        await ws_manager.broadcast(
            event="post.created",
            payload={"post_id": post.id, "kind": post.kind, "author_role": post.author_role},
        )

    photo_id = str(uuid.uuid4())
    now = utc_now_iso()
    try:
        conn.execute(
            """
            INSERT INTO photos (
                id, upload_id, caption, taken_date, kind, place_id, post_id,
                created_by, created_at, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                photo_id,
                payload.upload_id,
                caption,
                taken_date,
                payload.kind,
                payload.place_id,
                post_id,
                current_user["id"],
                now,
                now,
            ),
        )
        conn.commit()
    except sqlite3.IntegrityError as exc:
        raise AppError(
            status_code=400,
            code="INVALID_REFERENCE",
            message="Lugar ou upload inválido.",
        ) from exc

    row = _fetch_photo_by_id(conn, photo_id)
    assert row is not None
    await ws_manager.broadcast(event="photos.updated", payload={"photo_id": photo_id})
    return _row_to_response(row)


@router.patch("/photos/{photo_id}", response_model=PhotoResponse)
async def update_photo(
    photo_id: str,
    payload: PhotoUpdateRequest,
    _current_user: CurrentUserDep,
    conn: DbDep,
    ws_manager: WsManagerDep,
) -> PhotoResponse:
    existing = _fetch_photo_by_id(conn, photo_id)
    if existing is None:
        raise AppError(status_code=404, code="PHOTO_NOT_FOUND", message="Foto não encontrada.")

    fields: list[str] = []
    params: list[Any] = []

    if "caption" in payload.model_fields_set:
        cap = payload.caption.strip() if payload.caption and payload.caption.strip() else None
        fields.append("caption = ?")
        params.append(cap)
    if "taken_date" in payload.model_fields_set and payload.taken_date is not None:
        fields.append("taken_date = ?")
        params.append(_validate_date(payload.taken_date))
    if "place_id" in payload.model_fields_set:
        fields.append("place_id = ?")
        params.append(payload.place_id or None)
    if "is_favorite" in payload.model_fields_set and payload.is_favorite is not None:
        fields.append("is_favorite = ?")
        params.append(1 if payload.is_favorite else 0)

    if fields:
        fields.append("updated_at = ?")
        params.append(utc_now_iso())
        params.append(photo_id)
        try:
            conn.execute(f"UPDATE photos SET {', '.join(fields)} WHERE id = ?", params)
            conn.commit()
        except sqlite3.IntegrityError as exc:
            raise AppError(
                status_code=400,
                code="INVALID_REFERENCE",
                message="Lugar informado não existe.",
            ) from exc

    updated = _fetch_photo_by_id(conn, photo_id)
    assert updated is not None
    await ws_manager.broadcast(event="photos.updated", payload={"photo_id": photo_id})
    return _row_to_response(updated)


@router.delete("/photos/{photo_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_photo(
    photo_id: str,
    _current_user: CurrentUserDep,
    conn: DbDep,
    ws_manager: WsManagerDep,
) -> Response:
    cur = conn.execute("DELETE FROM photos WHERE id = ?", (photo_id,))
    conn.commit()
    if cur.rowcount == 0:
        raise AppError(status_code=404, code="PHOTO_NOT_FOUND", message="Foto não encontrada.")
    await ws_manager.broadcast(event="photos.updated", payload={"photo_id": photo_id})
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/photos/{photo_id}/context", response_model=PhotoContextResponse)
def get_photo_context(
    photo_id: str,
    _current_user: CurrentUserDep,
    conn: DbDep,
) -> PhotoContextResponse:
    photo = _fetch_photo_by_id(conn, photo_id)
    if photo is None:
        raise AppError(status_code=404, code="PHOTO_NOT_FOUND", message="Foto não encontrada.")

    taken_date: str = photo["taken_date"]
    mm_dd = taken_date[5:10]

    post_rows = conn.execute(
        """
        SELECT p.id, p.kind, p.body, COALESCE(p.taken_at, p.created_at) AS ref_date,
               u.display_name AS author_name
        FROM posts p
        JOIN users u ON u.id = p.author_id
        WHERE substr(COALESCE(p.taken_at, p.created_at), 1, 10) = ?
        ORDER BY ref_date DESC
        LIMIT 10
        """,
        (taken_date,),
    ).fetchall()
    posts = [
        ContextLink(
            id=r["id"],
            type="post",
            title=f"{'Recado' if r['kind'] == 'note' else 'Diário'} · {r['author_name']}",
            snippet=str(r["body"])[:120],
            date=taken_date,
        )
        for r in post_rows
    ]

    milestone_rows = conn.execute(
        """
        SELECT id, title, description, event_date
        FROM milestones
        WHERE event_date = ?
           OR (kind = 'recurring_annual' AND substr(event_date, 6, 5) = ?)
        ORDER BY event_date ASC
        """,
        (taken_date, mm_dd),
    ).fetchall()
    milestones = [
        ContextLink(
            id=r["id"],
            type="milestone",
            title=r["title"],
            snippet=r["description"],
            date=r["event_date"],
        )
        for r in milestone_rows
    ]

    place_rows = conn.execute(
        """
        SELECT id, name, location_text, COALESCE(visit_date, created_at) AS ref_date
        FROM places
        WHERE visit_date = ?
           OR substr(created_at, 1, 10) = ?
           OR (? IS NOT NULL AND id = ?)
        ORDER BY name ASC
        """,
        (taken_date, taken_date, photo["place_id"], photo["place_id"]),
    ).fetchall()
    places = [
        ContextLink(
            id=r["id"],
            type="place",
            title=r["name"],
            snippet=r["location_text"],
            date=str(r["ref_date"])[:10],
        )
        for r in place_rows
    ]

    capsule_rows = conn.execute(
        """
        SELECT id, title, teaser, opened_at
        FROM time_capsules
        WHERE opened_at IS NOT NULL
          AND substr(opened_at, 1, 10) = ?
        ORDER BY opened_at DESC
        """,
        (taken_date,),
    ).fetchall()
    capsules = [
        ContextLink(
            id=r["id"],
            type="capsule",
            title=r["title"],
            snippet=r["teaser"],
            date=taken_date,
        )
        for r in capsule_rows
    ]

    return PhotoContextResponse(
        photo_id=photo_id,
        taken_date=taken_date,
        posts=posts,
        milestones=milestones,
        places=places,
        capsules=capsules,
    )
