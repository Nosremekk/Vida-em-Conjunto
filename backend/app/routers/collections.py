from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Query, Response, status

from app.dependencies import CurrentUserDep, DbDep
from app.schemas.collections import (
    CollectionCreateRequest,
    CollectionItemCreateRequest,
    CollectionItemResponse,
    CollectionItemUpdateRequest,
    CollectionKind,
    CollectionResponse,
    CollectionSort,
    CollectionUpdateRequest,
    ItemHistoryEntry,
    ItemStatus,
    PaginatedItemsResponse,
    PlannerStatus,
)
from app.services import collections as collections_service

router = APIRouter(prefix="/api/v1", tags=["collections"])


@router.get("/collections", response_model=list[CollectionResponse])
def list_collections(
    _current_user: CurrentUserDep,
    conn: DbDep,
    include_archived: bool = False,
    kind: CollectionKind | None = None,
) -> list[CollectionResponse]:
    return collections_service.list_collections(
        conn,
        include_archived=include_archived,
        kind=kind,
    )


@router.post("/collections", response_model=CollectionResponse, status_code=status.HTTP_201_CREATED)
def create_collection(
    payload: CollectionCreateRequest,
    current_user: CurrentUserDep,
    conn: DbDep,
) -> CollectionResponse:
    return collections_service.create_collection(
        conn,
        payload=payload,
        user_id=current_user["id"],
    )


@router.get("/collections/{collection_id}", response_model=CollectionResponse)
def get_collection(
    collection_id: str,
    _current_user: CurrentUserDep,
    conn: DbDep,
) -> CollectionResponse:
    return collections_service.get_collection(conn, collection_id)


@router.patch("/collections/{collection_id}", response_model=CollectionResponse)
def update_collection(
    collection_id: str,
    payload: CollectionUpdateRequest,
    _current_user: CurrentUserDep,
    conn: DbDep,
) -> CollectionResponse:
    return collections_service.update_collection(
        conn,
        collection_id=collection_id,
        payload=payload,
    )


@router.delete("/collections/{collection_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_collection(
    collection_id: str,
    _current_user: CurrentUserDep,
    conn: DbDep,
) -> Response:
    collections_service.delete_collection(conn, collection_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/collections/{collection_id}/items", response_model=PaginatedItemsResponse)
def list_collection_items(
    collection_id: str,
    _current_user: CurrentUserDep,
    conn: DbDep,
    status_filter: Annotated[ItemStatus | None, Query(alias="status")] = None,
    favorite: bool | None = None,
    q: str | None = None,
    sort: CollectionSort | None = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> PaginatedItemsResponse:
    return collections_service.list_collection_items(
        conn,
        collection_id=collection_id,
        status=status_filter,
        favorite=favorite,
        q=q,
        sort=sort,
        limit=limit,
        offset=offset,
    )


@router.post(
    "/collections/{collection_id}/items",
    response_model=CollectionItemResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_item(
    collection_id: str,
    payload: CollectionItemCreateRequest,
    current_user: CurrentUserDep,
    conn: DbDep,
) -> CollectionItemResponse:
    return collections_service.create_item(
        conn,
        collection_id=collection_id,
        payload=payload,
        current_user=current_user,
    )


@router.get("/items/favorites", response_model=PaginatedItemsResponse)
def list_favorite_items(
    _current_user: CurrentUserDep,
    conn: DbDep,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> PaginatedItemsResponse:
    return collections_service.list_favorites(conn, limit=limit, offset=offset)


@router.get("/items/{item_id}", response_model=CollectionItemResponse)
def get_item(
    item_id: str,
    _current_user: CurrentUserDep,
    conn: DbDep,
) -> CollectionItemResponse:
    return collections_service.get_item(conn, item_id)


@router.patch("/items/{item_id}", response_model=CollectionItemResponse)
def update_item(
    item_id: str,
    payload: CollectionItemUpdateRequest,
    current_user: CurrentUserDep,
    conn: DbDep,
) -> CollectionItemResponse:
    return collections_service.update_item(
        conn,
        item_id=item_id,
        payload=payload,
        current_user=current_user,
    )


@router.delete("/items/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_item(
    item_id: str,
    _current_user: CurrentUserDep,
    conn: DbDep,
) -> Response:
    collections_service.delete_item(conn, item_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/items/{item_id}/history", response_model=list[ItemHistoryEntry])
def get_item_history(
    item_id: str,
    _current_user: CurrentUserDep,
    conn: DbDep,
) -> list[ItemHistoryEntry]:
    return collections_service.get_item_history(conn, item_id)


@router.get("/planner", response_model=PaginatedItemsResponse)
def list_planner(
    _current_user: CurrentUserDep,
    conn: DbDep,
    status_filter: Annotated[PlannerStatus | None, Query(alias="status")] = None,
    collection_id: str | None = None,
    favorite: bool | None = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> PaginatedItemsResponse:
    return collections_service.list_planner(
        conn,
        status=status_filter,
        collection_id=collection_id,
        favorite=favorite,
        limit=limit,
        offset=offset,
    )
