from __future__ import annotations

import sqlite3
from typing import Any

from app.errors import AppError
from app.repositories import places as places_repo
from app.schemas.places import PlaceCreateRequest, PlaceResponse, PlaceUpdateRequest


def _to_response(row: dict[str, Any]) -> PlaceResponse:
    photo_id = row.get("photo_upload_id")
    return PlaceResponse(
        id=row["id"],
        name=row["name"],
        category=row["category"],
        location_text=row["location_text"],
        status=row["status"],
        visit_date=row["visit_date"],
        photo_upload_id=photo_id,
        photo_url=f"/api/v1/uploads/{photo_id}" if photo_id else None,
        photo_thumb_url=f"/api/v1/uploads/{photo_id}?thumb=true" if photo_id else None,
        rating_a=row["rating_a"],
        rating_b=row["rating_b"],
        rating_avg=row["rating_avg"],
        notes_a=row["notes_a"],
        notes_b=row["notes_b"],
        created_by=row["created_by"],
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


def _assert_own_partner_fields(
    *,
    role: str,
    fields_set: set[str],
    payload_dict: dict[str, Any],
    is_create: bool,
) -> None:
    forbidden = {"rating_b", "notes_b"} if role == "partner_a" else {"rating_a", "notes_a"}
    for field in forbidden:
        if field not in fields_set:
            continue
        if is_create and payload_dict.get(field) is None:
            continue
        raise AppError(
            status_code=403,
            code="FORBIDDEN_PARTNER_FIELD",
            message="Você só pode registrar ou editar sua própria nota e anotações do lugar.",
            details={"field": field},
        )


def list_places(
    conn: sqlite3.Connection,
    *,
    status: str | None,
    category: str | None,
    q: str | None,
) -> list[PlaceResponse]:
    rows = places_repo.list_places(conn, status=status, category=category, q=q)
    return [_to_response(r) for r in rows]


def create_place(
    conn: sqlite3.Connection,
    *,
    payload: PlaceCreateRequest,
    current_user: dict[str, Any],
) -> PlaceResponse:
    _assert_own_partner_fields(
        role=current_user["role"],
        fields_set=set(payload.model_fields_set),
        payload_dict=payload.model_dump(),
        is_create=True,
    )
    try:
        row = places_repo.create_place(
            conn,
            name=payload.name,
            category=payload.category,
            location_text=payload.location_text,
            status=payload.status,
            visit_date=payload.visit_date,
            photo_upload_id=payload.photo_upload_id,
            rating_a=payload.rating_a,
            rating_b=payload.rating_b,
            notes_a=payload.notes_a,
            notes_b=payload.notes_b,
            created_by=current_user["id"],
        )
    except sqlite3.IntegrityError as exc:
        raise AppError(
            status_code=422,
            code="INVALID_REFERENCE",
            message="Referência de foto (photo_upload_id) inválida.",
        ) from exc
    return _to_response(row)


def update_place(
    conn: sqlite3.Connection,
    *,
    place_id: str,
    payload: PlaceUpdateRequest,
    current_user: dict[str, Any],
) -> PlaceResponse:
    existing = places_repo.get_by_id(conn, place_id)
    if existing is None:
        raise AppError(status_code=404, code="PLACE_NOT_FOUND", message="Lugar não encontrado.")

    updates = payload.model_dump(exclude_unset=True)
    _assert_own_partner_fields(
        role=current_user["role"],
        fields_set=set(payload.model_fields_set),
        payload_dict=updates,
        is_create=False,
    )
    try:
        updated = places_repo.update_place(conn, place_id=place_id, updates=updates)
    except sqlite3.IntegrityError as exc:
        raise AppError(
            status_code=422,
            code="INVALID_REFERENCE",
            message="Referência de foto (photo_upload_id) inválida.",
        ) from exc
    assert updated is not None
    return _to_response(updated)


def delete_place(conn: sqlite3.Connection, place_id: str) -> None:
    deleted = places_repo.delete_place(conn, place_id)
    if deleted == 0:
        raise AppError(status_code=404, code="PLACE_NOT_FOUND", message="Lugar não encontrado.")
