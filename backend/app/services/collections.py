from __future__ import annotations

import json
import re
import sqlite3
import unicodedata
from typing import Any

from app.errors import AppError
from app.repositories import collection_items as items_repo
from app.repositories import collections as collections_repo
from app.schemas.collections import (
    CollectionCreateRequest,
    CollectionItemCreateRequest,
    CollectionItemResponse,
    CollectionItemUpdateRequest,
    CollectionResponse,
    CollectionStatusCounts,
    CollectionUpdateRequest,
    ItemHistoryEntry,
    PaginatedItemsResponse,
)

DEFAULT_COLLECTIONS: list[dict[str, Any]] = [
    {
        "slug": "filmes",
        "name": "Filmes",
        "description": "Catálogo de filmes assistidos e planejados juntos.",
        "kind": "movie",
        "icon_name": "film",
        "default_sort": "updated_desc",
        "metadata_schema": {
            "type": "object",
            "properties": {
                "year": {"type": "integer", "minimum": 1880, "maximum": 2100},
                "director": {"type": "string"},
                "runtime_min": {"type": "integer", "minimum": 1},
                "country": {"type": "string"},
                "where_watched": {"type": "string"},
            },
        },
    },
    {
        "slug": "series",
        "name": "Séries",
        "description": "Séries em andamento, concluídas e na lista de espera.",
        "kind": "series",
        "icon_name": "tv",
        "default_sort": "updated_desc",
        "metadata_schema": {
            "type": "object",
            "properties": {
                "year": {"type": "integer", "minimum": 1950, "maximum": 2100},
                "seasons": {"type": "integer", "minimum": 1},
                "platform": {"type": "string"},
            },
        },
    },
    {
        "slug": "livros",
        "name": "Livros",
        "description": "Leituras individuais e conjuntas.",
        "kind": "book",
        "icon_name": "book-open",
        "default_sort": "updated_desc",
        "metadata_schema": {
            "type": "object",
            "properties": {
                "author": {"type": "string"},
                "year": {"type": "integer", "minimum": 1000, "maximum": 2100},
                "pages": {"type": "integer", "minimum": 1},
                "format": {"type": "string", "enum": ["fisico", "ebook", "audiobook"]},
                "isbn": {"type": "string"},
            },
        },
    },
    {
        "slug": "albuns",
        "name": "Álbuns",
        "description": "Discos ouvidos e faixas favoritas.",
        "kind": "album",
        "icon_name": "disc",
        "default_sort": "updated_desc",
        "metadata_schema": {
            "type": "object",
            "properties": {
                "artist": {"type": "string"},
                "year": {"type": "integer", "minimum": 1900, "maximum": 2100},
                "genre": {"type": "string"},
                "favorite_track": {"type": "string"},
                "duration_min": {"type": "integer", "minimum": 1},
            },
        },
    },
]


def slugify(text: str) -> str:
    normalized = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode("ascii")
    slug = re.sub(r"[^a-zA-Z0-9]+", "-", normalized).strip("-").lower()
    return slug or "colecao"


def seed_default_collections(conn: sqlite3.Connection, created_by: str) -> list[str]:
    """Cria coleções padrão apenas se o banco ainda não possuir nenhuma coleção."""
    if collections_repo.count_all(conn) > 0:
        return []
    created_slugs: list[str] = []
    for item in DEFAULT_COLLECTIONS:
        collections_repo.create_collection(
            conn,
            slug=item["slug"],
            name=item["name"],
            description=item["description"],
            kind=item["kind"],
            icon_name=item["icon_name"],
            default_sort=item["default_sort"],
            metadata_schema=item["metadata_schema"],
            created_by=created_by,
        )
        created_slugs.append(item["slug"])
    return created_slugs


def _matches_json_type(value: Any, expected: str) -> bool:
    if expected == "string":
        return isinstance(value, str)
    if expected == "integer":
        return isinstance(value, int) and not isinstance(value, bool)
    if expected == "number":
        return isinstance(value, (int, float)) and not isinstance(value, bool)
    if expected == "boolean":
        return isinstance(value, bool)
    if expected == "array":
        return isinstance(value, list)
    if expected == "object":
        return isinstance(value, dict)
    return True


def validate_metadata_against_schema(metadata: dict[str, Any], schema: dict[str, Any]) -> None:
    if not schema:
        return

    errors: list[str] = []
    required_fields = schema.get("required", [])
    if isinstance(required_fields, list):
        for field in required_fields:
            if field not in metadata or metadata[field] is None:
                errors.append(f"Campo obrigatório ausente em metadata: '{field}'.")

    properties = schema.get("properties", {})
    if isinstance(properties, dict):
        for key, value in metadata.items():
            if value is None or key not in properties:
                continue
            rules = properties[key]
            if not isinstance(rules, dict):
                continue

            expected_type = rules.get("type")
            if isinstance(expected_type, str) and not _matches_json_type(value, expected_type):
                errors.append(f"Campo '{key}' deve ser do tipo '{expected_type}'.")
                continue

            allowed_enum = rules.get("enum")
            if isinstance(allowed_enum, list) and value not in allowed_enum:
                errors.append(f"Campo '{key}' deve ser um de {allowed_enum}.")

            if isinstance(value, (int, float)) and not isinstance(value, bool):
                minimum = rules.get("minimum")
                maximum = rules.get("maximum")
                if minimum is not None and value < minimum:
                    errors.append(f"Campo '{key}' deve ser >= {minimum}.")
                if maximum is not None and value > maximum:
                    errors.append(f"Campo '{key}' deve ser <= {maximum}.")

    if errors:
        raise AppError(
            status_code=422,
            code="METADATA_VALIDATION_ERROR",
            message="Metadados incompatíveis com o schema da coleção.",
            details={"errors": errors},
        )


def _to_collection_response(
    row: dict[str, Any],
    counts: dict[str, int] | None = None,
) -> CollectionResponse:
    return CollectionResponse(
        id=row["id"],
        slug=row["slug"],
        name=row["name"],
        description=row["description"],
        kind=row["kind"],
        icon_name=row["icon_name"],
        default_sort=row["default_sort"],
        metadata_schema=json.loads(row["metadata_schema_json"] or "{}"),
        is_archived=bool(row["is_archived"]),
        created_by=row["created_by"],
        created_at=row["created_at"],
        updated_at=row["updated_at"],
        counts=CollectionStatusCounts(**counts) if counts is not None else None,
    )


def _to_item_response(row: dict[str, Any]) -> CollectionItemResponse:
    cover_id = row.get("cover_upload_id")
    return CollectionItemResponse(
        id=row["id"],
        collection_id=row["collection_id"],
        collection_name=row.get("collection_name"),
        collection_kind=row.get("collection_kind"),
        title=row["title"],
        subtitle=row["subtitle"],
        status=row["status"],
        metadata=json.loads(row["metadata_json"] or "{}"),
        cover_upload_id=cover_id,
        cover_url=f"/api/v1/uploads/{cover_id}" if cover_id else None,
        cover_thumb_url=f"/api/v1/uploads/{cover_id}?thumb=true" if cover_id else None,
        rating_a=row["rating_a"],
        rating_b=row["rating_b"],
        rating_avg=row["rating_avg"],
        rating_diff=row["rating_diff"],
        review_a=row["review_a"],
        review_b=row["review_b"],
        planned_for=row["planned_for"],
        consumed_at=row["consumed_at"],
        is_favorite=bool(row.get("is_favorite", 0)),
        created_by=row["created_by"],
        updated_by=row["updated_by"],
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
    forbidden = {"rating_b", "review_b"} if role == "partner_a" else {"rating_a", "review_a"}
    for field in forbidden:
        if field not in fields_set:
            continue
        if is_create and payload_dict.get(field) is None:
            continue
        raise AppError(
            status_code=403,
            code="FORBIDDEN_PARTNER_FIELD",
            message="Você só pode registrar ou editar sua própria nota e resenha.",
            details={"field": field},
        )


def list_collections(
    conn: sqlite3.Connection,
    *,
    include_archived: bool,
    kind: str | None,
) -> list[CollectionResponse]:
    rows = collections_repo.list_collections(conn, include_archived=include_archived, kind=kind)
    return [_to_collection_response(r) for r in rows]


def get_collection(conn: sqlite3.Connection, collection_id: str) -> CollectionResponse:
    row = collections_repo.get_by_id(conn, collection_id)
    if row is None:
        raise AppError(
            status_code=404,
            code="COLLECTION_NOT_FOUND",
            message="Coleção não encontrada.",
        )
    counts = collections_repo.get_status_counts(conn, collection_id)
    return _to_collection_response(row, counts=counts)


def create_collection(
    conn: sqlite3.Connection,
    *,
    payload: CollectionCreateRequest,
    user_id: str,
) -> CollectionResponse:
    slug = payload.slug or slugify(payload.name)
    if collections_repo.get_by_slug(conn, slug) is not None:
        raise AppError(
            status_code=409,
            code="COLLECTION_SLUG_EXISTS",
            message=f"Já existe uma coleção com o slug '{slug}'.",
        )
    row = collections_repo.create_collection(
        conn,
        slug=slug,
        name=payload.name,
        description=payload.description,
        kind=payload.kind,
        icon_name=payload.icon_name,
        default_sort=payload.default_sort,
        metadata_schema=payload.metadata_schema,
        created_by=user_id,
    )
    empty_counts = {"planejado": 0, "em_andamento": 0, "concluido": 0, "total": 0}
    return _to_collection_response(row, counts=empty_counts)


def update_collection(
    conn: sqlite3.Connection,
    *,
    collection_id: str,
    payload: CollectionUpdateRequest,
) -> CollectionResponse:
    existing = collections_repo.get_by_id(conn, collection_id)
    if existing is None:
        raise AppError(
            status_code=404,
            code="COLLECTION_NOT_FOUND",
            message="Coleção não encontrada.",
        )

    updates = payload.model_dump(exclude_unset=True)
    if "slug" in updates and updates["slug"] != existing["slug"]:
        conflict = collections_repo.get_by_slug(conn, updates["slug"])
        if conflict is not None:
            raise AppError(
                status_code=409,
                code="COLLECTION_SLUG_EXISTS",
                message=f"Já existe uma coleção com o slug '{updates['slug']}'.",
            )

    updated = collections_repo.update_collection(
        conn,
        collection_id=collection_id,
        updates=updates,
    )
    assert updated is not None
    counts = collections_repo.get_status_counts(conn, collection_id)
    return _to_collection_response(updated, counts=counts)


def delete_collection(conn: sqlite3.Connection, collection_id: str) -> None:
    deleted = collections_repo.delete_collection(conn, collection_id)
    if deleted == 0:
        raise AppError(
            status_code=404,
            code="COLLECTION_NOT_FOUND",
            message="Coleção não encontrada.",
        )


def list_collection_items(
    conn: sqlite3.Connection,
    *,
    collection_id: str,
    status: str | None,
    favorite: bool | None = None,
    q: str | None,
    sort: str | None,
    limit: int,
    offset: int,
) -> PaginatedItemsResponse:
    collection = collections_repo.get_by_id(conn, collection_id)
    if collection is None:
        raise AppError(
            status_code=404,
            code="COLLECTION_NOT_FOUND",
            message="Coleção não encontrada.",
        )
    effective_sort = sort or collection["default_sort"]
    rows, total = items_repo.list_items(
        conn,
        collection_id=collection_id,
        status=status,
        favorite=favorite,
        q=q,
        sort=effective_sort,
        limit=limit,
        offset=offset,
    )
    return PaginatedItemsResponse(
        items=[_to_item_response(r) for r in rows],
        total=total,
        limit=limit,
        offset=offset,
    )


def create_item(
    conn: sqlite3.Connection,
    *,
    collection_id: str,
    payload: CollectionItemCreateRequest,
    current_user: dict[str, Any],
) -> CollectionItemResponse:
    collection = collections_repo.get_by_id(conn, collection_id)
    if collection is None:
        raise AppError(
            status_code=404,
            code="COLLECTION_NOT_FOUND",
            message="Coleção não encontrada.",
        )

    _assert_own_partner_fields(
        role=current_user["role"],
        fields_set=set(payload.model_fields_set),
        payload_dict=payload.model_dump(),
        is_create=True,
    )

    schema = json.loads(collection["metadata_schema_json"] or "{}")
    validate_metadata_against_schema(payload.metadata, schema)

    try:
        row = items_repo.create_item(
            conn,
            collection_id=collection_id,
            title=payload.title,
            subtitle=payload.subtitle,
            status=payload.status,
            metadata=payload.metadata,
            cover_upload_id=payload.cover_upload_id,
            rating_a=payload.rating_a,
            rating_b=payload.rating_b,
            review_a=payload.review_a,
            review_b=payload.review_b,
            planned_for=payload.planned_for,
            consumed_at=payload.consumed_at,
            user_id=current_user["id"],
        )
    except sqlite3.IntegrityError as exc:
        raise AppError(
            status_code=422,
            code="INVALID_REFERENCE",
            message="Referência de capa (cover_upload_id) inválida.",
        ) from exc
    return _to_item_response(row)


def get_item(conn: sqlite3.Connection, item_id: str) -> CollectionItemResponse:
    row = items_repo.get_by_id(conn, item_id)
    if row is None:
        raise AppError(status_code=404, code="ITEM_NOT_FOUND", message="Item não encontrado.")
    return _to_item_response(row)


def update_item(
    conn: sqlite3.Connection,
    *,
    item_id: str,
    payload: CollectionItemUpdateRequest,
    current_user: dict[str, Any],
) -> CollectionItemResponse:
    existing = items_repo.get_by_id(conn, item_id)
    if existing is None:
        raise AppError(status_code=404, code="ITEM_NOT_FOUND", message="Item não encontrado.")

    fields_set = set(payload.model_fields_set)
    updates = payload.model_dump(exclude_unset=True)
    _assert_own_partner_fields(
        role=current_user["role"],
        fields_set=fields_set,
        payload_dict=updates,
        is_create=False,
    )

    if "metadata" in updates and updates["metadata"] is not None:
        collection = collections_repo.get_by_id(conn, existing["collection_id"])
        assert collection is not None
        schema = json.loads(collection["metadata_schema_json"] or "{}")
        validate_metadata_against_schema(updates["metadata"], schema)

    diff: dict[str, Any] = {}
    for key, new_val in updates.items():
        if key == "metadata":
            old_val = json.loads(existing["metadata_json"] or "{}")
        elif key == "is_favorite":
            old_val = bool(existing.get("is_favorite", 0))
        else:
            old_val = existing.get(key)
        if old_val != new_val:
            diff[key] = {"from": old_val, "to": new_val}

    changed_keys = set(diff.keys())
    if not changed_keys:
        return _to_item_response(existing)

    if changed_keys <= {"rating_a", "rating_b"}:
        action = "rated"
    elif changed_keys <= {"review_a", "review_b"}:
        action = "reviewed"
    elif "status" in changed_keys:
        action = "status_changed"
    else:
        action = "updated"

    try:
        updated = items_repo.update_item(
            conn,
            item_id=item_id,
            updates=updates,
            updated_by=current_user["id"],
            history_action=action,
            history_diff=diff,
        )
    except sqlite3.IntegrityError as exc:
        raise AppError(
            status_code=422,
            code="INVALID_REFERENCE",
            message="Referência de capa (cover_upload_id) inválida.",
        ) from exc

    assert updated is not None
    return _to_item_response(updated)


def delete_item(conn: sqlite3.Connection, item_id: str) -> None:
    deleted = items_repo.delete_item(conn, item_id)
    if deleted == 0:
        raise AppError(status_code=404, code="ITEM_NOT_FOUND", message="Item não encontrado.")


def get_item_history(conn: sqlite3.Connection, item_id: str) -> list[ItemHistoryEntry]:
    if items_repo.get_by_id(conn, item_id) is None:
        raise AppError(status_code=404, code="ITEM_NOT_FOUND", message="Item não encontrado.")
    rows = items_repo.list_history(conn, item_id)
    return [
        ItemHistoryEntry(
            id=r["id"],
            item_id=r["item_id"],
            changed_by=r["changed_by"],
            action=r["action"],
            diff=json.loads(r["diff_json"] or "{}"),
            created_at=r["created_at"],
        )
        for r in rows
    ]


def list_planner(
    conn: sqlite3.Connection,
    *,
    status: str | None,
    collection_id: str | None,
    favorite: bool | None = None,
    limit: int,
    offset: int,
) -> PaginatedItemsResponse:
    rows, total = items_repo.list_planner_items(
        conn,
        status=status,
        collection_id=collection_id,
        favorite=favorite,
        limit=limit,
        offset=offset,
    )
    return PaginatedItemsResponse(
        items=[_to_item_response(r) for r in rows],
        total=total,
        limit=limit,
        offset=offset,
    )


def list_favorites(
    conn: sqlite3.Connection,
    *,
    limit: int,
    offset: int,
) -> PaginatedItemsResponse:
    rows, total = items_repo.list_favorite_items(
        conn,
        limit=limit,
        offset=offset,
    )
    return PaginatedItemsResponse(
        items=[_to_item_response(r) for r in rows],
        total=total,
        limit=limit,
        offset=offset,
    )
