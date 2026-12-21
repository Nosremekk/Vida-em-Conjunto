from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Query, Response, status

from app.dependencies import CurrentUserDep, DbDep
from app.schemas.places import (
    PlaceCategory,
    PlaceCreateRequest,
    PlaceResponse,
    PlaceStatus,
    PlaceUpdateRequest,
)
from app.services import places as places_service

router = APIRouter(prefix="/api/v1", tags=["places"])


@router.get("/places", response_model=list[PlaceResponse])
def list_places(
    _current_user: CurrentUserDep,
    conn: DbDep,
    status_filter: Annotated[PlaceStatus | None, Query(alias="status")] = None,
    category: PlaceCategory | None = None,
    q: str | None = None,
) -> list[PlaceResponse]:
    return places_service.list_places(
        conn,
        status=status_filter,
        category=category,
        q=q,
    )


@router.post("/places", response_model=PlaceResponse, status_code=status.HTTP_201_CREATED)
def create_place(
    payload: PlaceCreateRequest,
    current_user: CurrentUserDep,
    conn: DbDep,
) -> PlaceResponse:
    return places_service.create_place(conn, payload=payload, current_user=current_user)


@router.patch("/places/{place_id}", response_model=PlaceResponse)
def update_place(
    place_id: str,
    payload: PlaceUpdateRequest,
    current_user: CurrentUserDep,
    conn: DbDep,
) -> PlaceResponse:
    return places_service.update_place(
        conn,
        place_id=place_id,
        payload=payload,
        current_user=current_user,
    )


@router.delete("/places/{place_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_place(
    place_id: str,
    _current_user: CurrentUserDep,
    conn: DbDep,
) -> Response:
    places_service.delete_place(conn, place_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
