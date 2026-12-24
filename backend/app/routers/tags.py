from __future__ import annotations

import re
import sqlite3
from typing import Annotated, Literal

from fastapi import APIRouter, Query
from pydantic import BaseModel, Field

from app.db import utc_now_iso
from app.dependencies import CurrentUserDep, DbDep
from app.errors import AppError

router = APIRouter(prefix="/api/v1", tags=["tags"])

TagEntityType = Literal["post", "photo", "item"]

_TAG_RE = re.compile(r"^[a-z0-9à-ú_-]{1,32}$")
_MAX_TAGS_PER_ENTITY = 12
_MAX_BATCH_IDS = 200

_ENTITY_TABLES: dict[TagEntityType, str] = {
    "post": "posts",
    "photo": "photos",
    "item": "collection_items",
}


def normalize_tag(raw: str) -> str:
    cleaned = raw.strip().lstrip("#").strip().lower()
    cleaned = re.sub(r"\s+", "-", cleaned)
    if not cleaned or not _TAG_RE.match(cleaned):
        raise AppError(
            status_code=422,
            code="INVALID_TAG",
            message=(
                "Etiqueta inválida. Use de 1 a 32 caracteres "
                "(letras, números, hífen ou sublinhado)."
            ),
            details={"tag": raw},
        )
    return cleaned


class TagSummary(BaseModel):
    tag: str
    count: int


class EntityTagsResponse(BaseModel):
    entity_type: TagEntityType
    entity_id: str
    tags: list[str] = Field(default_factory=list)


class EntityTagsUpdateRequest(BaseModel):
    tags: list[str] = Field(default_factory=list)


def _ensure_entity_exists(
    conn: sqlite3.Connection,
    entity_type: TagEntityType,
    entity_id: str,
) -> None:
    table = _ENTITY_TABLES[entity_type]
    row = conn.execute(f"SELECT 1 FROM {table} WHERE id = ?", (entity_id,)).fetchone()
    if row is None:
        raise AppError(
            status_code=404,
            code="ENTITY_NOT_FOUND",
            message="Item não encontrado para aplicar etiquetas.",
            details={"entity_type": entity_type, "entity_id": entity_id},
        )


def _fetch_entity_tags(
    conn: sqlite3.Connection,
    entity_type: TagEntityType,
    entity_id: str,
) -> list[str]:
    rows = conn.execute(
        """
        SELECT tag
        FROM entity_tags
        WHERE entity_type = ? AND entity_id = ?
        ORDER BY tag ASC
        """,
        (entity_type, entity_id),
    ).fetchall()
    return [str(r["tag"]) for r in rows]


@router.get("/tags", response_model=list[TagSummary])
def list_tags(
    _current_user: CurrentUserDep,
    conn: DbDep,
) -> list[TagSummary]:
    rows = conn.execute(
        """
        SELECT tag, COUNT(*) AS count
        FROM entity_tags
        GROUP BY tag
        ORDER BY count DESC, tag ASC
        """
    ).fetchall()
    return [TagSummary(tag=str(r["tag"]), count=int(r["count"])) for r in rows]


@router.get("/tags/by-entities", response_model=dict[str, list[str]])
def get_tags_by_entities(
    _current_user: CurrentUserDep,
    conn: DbDep,
    entity_type: Annotated[TagEntityType, Query()],
    ids: Annotated[str, Query(max_length=10000)] = "",
) -> dict[str, list[str]]:
    unique_ids: list[str] = []
    seen: set[str] = set()
    for part in ids.split(","):
        cleaned = part.strip()
        if cleaned and cleaned not in seen:
            seen.add(cleaned)
            unique_ids.append(cleaned)
        if len(unique_ids) >= _MAX_BATCH_IDS:
            break

    if not unique_ids:
        return {}

    result: dict[str, list[str]] = {entity_id: [] for entity_id in unique_ids}
    placeholders = ",".join("?" for _ in unique_ids)
    rows = conn.execute(
        f"""
        SELECT entity_id, tag
        FROM entity_tags
        WHERE entity_type = ? AND entity_id IN ({placeholders})
        ORDER BY tag ASC
        """,
        (entity_type, *unique_ids),
    ).fetchall()

    for r in rows:
        result[str(r["entity_id"])].append(str(r["tag"]))

    return result


@router.get("/tags/{entity_type}/{entity_id}", response_model=EntityTagsResponse)
def get_entity_tags(
    _current_user: CurrentUserDep,
    conn: DbDep,
    entity_type: TagEntityType,
    entity_id: str,
) -> EntityTagsResponse:
    tags = _fetch_entity_tags(conn, entity_type, entity_id)
    return EntityTagsResponse(entity_type=entity_type, entity_id=entity_id, tags=tags)


@router.put("/tags/{entity_type}/{entity_id}", response_model=EntityTagsResponse)
def replace_entity_tags(
    _current_user: CurrentUserDep,
    conn: DbDep,
    entity_type: TagEntityType,
    entity_id: str,
    payload: EntityTagsUpdateRequest,
) -> EntityTagsResponse:
    _ensure_entity_exists(conn, entity_type, entity_id)

    normalized: list[str] = []
    seen: set[str] = set()
    for raw_tag in payload.tags:
        tag = normalize_tag(raw_tag)
        if tag not in seen:
            seen.add(tag)
            normalized.append(tag)

    if len(normalized) > _MAX_TAGS_PER_ENTITY:
        raise AppError(
            status_code=422,
            code="TOO_MANY_TAGS",
            message=f"Limite de {_MAX_TAGS_PER_ENTITY} etiquetas por item.",
            details={"max_tags": _MAX_TAGS_PER_ENTITY, "count": len(normalized)},
        )

    normalized.sort()
    now = utc_now_iso()
    try:
        conn.execute(
            "DELETE FROM entity_tags WHERE entity_type = ? AND entity_id = ?",
            (entity_type, entity_id),
        )
        if normalized:
            conn.executemany(
                """
                INSERT INTO entity_tags (entity_type, entity_id, tag, created_at)
                VALUES (?, ?, ?, ?)
                """,
                [(entity_type, entity_id, tag, now) for tag in normalized],
            )
        conn.commit()
    except Exception:
        conn.rollback()
        raise

    return EntityTagsResponse(
        entity_type=entity_type,
        entity_id=entity_id,
        tags=normalized,
    )
