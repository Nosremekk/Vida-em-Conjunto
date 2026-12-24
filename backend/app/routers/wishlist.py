from __future__ import annotations

import uuid
from typing import Annotated, Any, Literal
from urllib.parse import urlparse

from fastapi import APIRouter, Query, Response, status
from pydantic import BaseModel, Field

from app.db import utc_now_iso
from app.dependencies import CurrentUserDep, DbDep, WsManagerDep
from app.errors import AppError

router = APIRouter(prefix="/api/v1", tags=["wishlist"])

WishlistForRole = Literal["partner_a", "partner_b", "both"]
WishlistStatus = Literal["aberto", "comprado", "entregue"]


class WishlistItemCreateRequest(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    for_role: WishlistForRole = "both"
    url: str | None = Field(default=None, max_length=1000)
    price_hint: str | None = Field(default=None, max_length=80)
    notes: str | None = Field(default=None, max_length=1000)
    status: WishlistStatus = "aberto"
    is_secret: bool = False


class WishlistItemUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    for_role: WishlistForRole | None = None
    url: str | None = Field(default=None, max_length=1000)
    price_hint: str | None = Field(default=None, max_length=80)
    notes: str | None = Field(default=None, max_length=1000)
    status: WishlistStatus | None = None
    is_secret: bool | None = None


class WishlistItemResponse(BaseModel):
    id: str
    title: str
    for_role: WishlistForRole
    url: str | None
    price_hint: str | None
    notes: str | None
    status: WishlistStatus
    is_secret: bool
    created_by: str
    author_display_name: str
    author_role: str
    created_at: str
    updated_at: str


def _normalize_optional_text(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    return cleaned or None


def _normalize_url(raw: str | None) -> str | None:
    if raw is None:
        return None
    cleaned = raw.strip()
    if not cleaned:
        return None
    if not (cleaned.startswith("http://") or cleaned.startswith("https://")):
        raise AppError(
            status_code=422,
            code="VALIDATION_ERROR",
            message="O link deve começar com http:// ou https://.",
        )
    parsed = urlparse(cleaned)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise AppError(
            status_code=422,
            code="VALIDATION_ERROR",
            message="Informe um link válido começando com http:// ou https://.",
        )
    return cleaned


def _row_to_response(row: dict[str, Any]) -> WishlistItemResponse:
    return WishlistItemResponse(
        id=row["id"],
        title=row["title"],
        for_role=row["for_role"],
        url=row["url"],
        price_hint=row["price_hint"],
        notes=row["notes"],
        status=row["status"],
        is_secret=bool(row["is_secret"]),
        created_by=row["created_by"],
        author_display_name=row["author_display_name"],
        author_role=row["author_role"],
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


def _fetch_item_with_author(conn: Any, item_id: str) -> dict[str, Any] | None:
    row = conn.execute(
        """
        SELECT
            w.id,
            w.title,
            w.for_role,
            w.url,
            w.price_hint,
            w.notes,
            w.status,
            w.is_secret,
            w.created_by,
            u.display_name AS author_display_name,
            u.role AS author_role,
            w.created_at,
            w.updated_at
        FROM wishlist_items w
        JOIN users u ON u.id = w.created_by
        WHERE w.id = ?
        """,
        (item_id,),
    ).fetchone()
    return dict(row) if row is not None else None


@router.get("/wishlist", response_model=list[WishlistItemResponse])
def list_wishlist_items(
    current_user: CurrentUserDep,
    conn: DbDep,
    for_role: WishlistForRole | None = None,
    status_filter: Annotated[WishlistStatus | None, Query(alias="status")] = None,
    secret_only: bool = False,
) -> list[WishlistItemResponse]:
    clauses: list[str] = ["(w.is_secret = 0 OR w.created_by = ?)"]
    params: list[Any] = [current_user["id"]]

    if secret_only:
        clauses.append("w.is_secret = 1")
        clauses.append("w.created_by = ?")
        params.append(current_user["id"])

    if for_role is not None:
        clauses.append("w.for_role = ?")
        params.append(for_role)

    if status_filter is not None:
        clauses.append("w.status = ?")
        params.append(status_filter)

    where_sql = " AND ".join(clauses)
    rows = conn.execute(
        f"""
        SELECT
            w.id,
            w.title,
            w.for_role,
            w.url,
            w.price_hint,
            w.notes,
            w.status,
            w.is_secret,
            w.created_by,
            u.display_name AS author_display_name,
            u.role AS author_role,
            w.created_at,
            w.updated_at
        FROM wishlist_items w
        JOIN users u ON u.id = w.created_by
        WHERE {where_sql}
        ORDER BY w.created_at DESC
        """,
        params,
    ).fetchall()
    return [_row_to_response(dict(r)) for r in rows]


@router.post(
    "/wishlist",
    response_model=WishlistItemResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_wishlist_item(
    payload: WishlistItemCreateRequest,
    current_user: CurrentUserDep,
    conn: DbDep,
    ws_manager: WsManagerDep,
) -> WishlistItemResponse:
    title = payload.title.strip()
    if not title:
        raise AppError(
            status_code=422,
            code="VALIDATION_ERROR",
            message="Informe o título do desejo.",
        )

    url = _normalize_url(payload.url)
    price_hint = _normalize_optional_text(payload.price_hint)
    notes = _normalize_optional_text(payload.notes)
    item_id = str(uuid.uuid4())
    now = utc_now_iso()
    is_secret_int = 1 if payload.is_secret else 0

    conn.execute(
        """
        INSERT INTO wishlist_items (
            id, title, for_role, url, price_hint, notes, status,
            is_secret, created_by, created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            item_id,
            title,
            payload.for_role,
            url,
            price_hint,
            notes,
            payload.status,
            is_secret_int,
            current_user["id"],
            now,
            now,
        ),
    )
    conn.commit()

    created = _fetch_item_with_author(conn, item_id)
    assert created is not None

    # Nunca emitir broadcast para itens secretos (evita vazamento de surpresa).
    if not payload.is_secret:
        await ws_manager.broadcast(
            event="wishlist.updated",
            payload={"item_id": item_id},
        )
    return _row_to_response(created)


@router.patch("/wishlist/{item_id}", response_model=WishlistItemResponse)
async def update_wishlist_item(
    item_id: str,
    payload: WishlistItemUpdateRequest,
    current_user: CurrentUserDep,
    conn: DbDep,
    ws_manager: WsManagerDep,
) -> WishlistItemResponse:
    existing = _fetch_item_with_author(conn, item_id)
    if existing is None or (
        bool(existing["is_secret"]) and existing["created_by"] != current_user["id"]
    ):
        raise AppError(
            status_code=404,
            code="ITEM_NOT_FOUND",
            message="Desejo não encontrado.",
        )

    fields = payload.model_fields_set
    was_secret = bool(existing["is_secret"])

    if "title" in fields:
        if payload.title is None or not payload.title.strip():
            raise AppError(
                status_code=422,
                code="VALIDATION_ERROR",
                message="O título do desejo não pode ficar vazio.",
            )
        new_title = payload.title.strip()
    else:
        new_title = existing["title"]

    new_for_role = (
        payload.for_role
        if "for_role" in fields and payload.for_role is not None
        else existing["for_role"]
    )
    new_url = _normalize_url(payload.url) if "url" in fields else existing["url"]
    new_price_hint = (
        _normalize_optional_text(payload.price_hint)
        if "price_hint" in fields
        else existing["price_hint"]
    )
    new_notes = (
        _normalize_optional_text(payload.notes)
        if "notes" in fields
        else existing["notes"]
    )
    new_status = (
        payload.status
        if "status" in fields and payload.status is not None
        else existing["status"]
    )
    new_is_secret = (
        payload.is_secret
        if "is_secret" in fields and payload.is_secret is not None
        else was_secret
    )

    now = utc_now_iso()
    conn.execute(
        """
        UPDATE wishlist_items
        SET title = ?,
            for_role = ?,
            url = ?,
            price_hint = ?,
            notes = ?,
            status = ?,
            is_secret = ?,
            updated_at = ?
        WHERE id = ?
        """,
        (
            new_title,
            new_for_role,
            new_url,
            new_price_hint,
            new_notes,
            new_status,
            1 if new_is_secret else 0,
            now,
            item_id,
        ),
    )
    conn.commit()

    updated = _fetch_item_with_author(conn, item_id)
    assert updated is not None

    # Nunca emitir broadcast se o item era ou ficou secreto.
    if not was_secret and not new_is_secret:
        await ws_manager.broadcast(
            event="wishlist.updated",
            payload={"item_id": item_id},
        )
    return _row_to_response(updated)


@router.delete("/wishlist/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_wishlist_item(
    item_id: str,
    current_user: CurrentUserDep,
    conn: DbDep,
    ws_manager: WsManagerDep,
) -> Response:
    existing = conn.execute(
        """
        SELECT id, is_secret, created_by
        FROM wishlist_items
        WHERE id = ?
        """,
        (item_id,),
    ).fetchone()
    if existing is None or (
        bool(existing["is_secret"]) and existing["created_by"] != current_user["id"]
    ):
        raise AppError(
            status_code=404,
            code="ITEM_NOT_FOUND",
            message="Desejo não encontrado.",
        )

    was_secret = bool(existing["is_secret"])
    conn.execute("DELETE FROM wishlist_items WHERE id = ?", (item_id,))
    conn.commit()

    if not was_secret:
        await ws_manager.broadcast(
            event="wishlist.updated",
            payload={"item_id": item_id},
        )
    return Response(status_code=status.HTTP_204_NO_CONTENT)
