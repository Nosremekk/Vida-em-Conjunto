from __future__ import annotations

import sqlite3
import uuid
from typing import Any

from fastapi import APIRouter, Query, Response, status
from pydantic import BaseModel, Field

from app.db import utc_now_iso
from app.dependencies import CurrentUserDep, DbDep, WsManagerDep
from app.errors import AppError

router = APIRouter(prefix="/api/v1", tags=["checklist"])

DEFAULT_LIST_NAME = "Geral"
DEFAULT_LIST_COLOR = "#B85D43"
ALLOWED_LIST_COLORS = frozenset({"#B85D43", "#4A6B82", "#C28E36", "#3D6B4F", "#6B665E"})


class ChecklistListCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    color: str | None = None
    position: int | None = None


class ChecklistListUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=60)
    color: str | None = None
    position: int | None = None


class ChecklistListResponse(BaseModel):
    id: str
    name: str
    color: str
    position: int
    pending_count: int
    total_count: int
    created_by: str
    created_at: str
    updated_at: str


class ChecklistItemCreateRequest(BaseModel):
    text: str = Field(min_length=1, max_length=240)
    list_id: str | None = None


class ChecklistItemUpdateRequest(BaseModel):
    text: str | None = Field(default=None, min_length=1, max_length=240)
    is_done: bool | None = None
    list_id: str | None = None


class ChecklistItemResponse(BaseModel):
    id: str
    list_id: str | None
    text: str
    is_done: bool
    created_by: str
    done_by: str | None
    created_at: str
    done_at: str | None


def _normalize_color(color: str | None) -> str:
    if color is None or not color.strip():
        return DEFAULT_LIST_COLOR
    normalized = color.strip().upper()
    if normalized not in ALLOWED_LIST_COLORS:
        raise AppError(
            status_code=422,
            code="VALIDATION_ERROR",
            message="Cor inválida para a lista.",
        )
    return normalized


def _ensure_default_list(conn: sqlite3.Connection, fallback_user_id: str) -> str:
    row = conn.execute(
        """
        SELECT id FROM checklist_lists
        ORDER BY position ASC, created_at ASC
        LIMIT 1
        """
    ).fetchone()

    dirty = False
    if row is None:
        default_id = str(uuid.uuid4())
        now = utc_now_iso()
        conn.execute(
            """
            INSERT INTO checklist_lists (
                id, name, color, position, created_by, created_at, updated_at
            )
            VALUES (?, ?, ?, 0, ?, ?, ?)
            """,
            (default_id, DEFAULT_LIST_NAME, DEFAULT_LIST_COLOR, fallback_user_id, now, now),
        )
        dirty = True
    else:
        default_id = str(row["id"])

    cur = conn.execute(
        "UPDATE checklist_items SET list_id = ? WHERE list_id IS NULL",
        (default_id,),
    )
    if cur.rowcount > 0:
        dirty = True

    if dirty:
        conn.commit()
    return default_id


def _list_row_to_response(row: dict[str, Any]) -> ChecklistListResponse:
    return ChecklistListResponse(
        id=row["id"],
        name=row["name"],
        color=row["color"],
        position=int(row["position"]),
        pending_count=int(row["pending_count"]),
        total_count=int(row["total_count"]),
        created_by=row["created_by"],
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


def _fetch_list_response(conn: sqlite3.Connection, list_id: str) -> ChecklistListResponse | None:
    row = conn.execute(
        """
        SELECT
            cl.id,
            cl.name,
            cl.color,
            cl.position,
            cl.created_by,
            cl.created_at,
            cl.updated_at,
            COALESCE(
                SUM(CASE WHEN ci.id IS NOT NULL AND ci.is_done = 0 THEN 1 ELSE 0 END),
                0
            ) AS pending_count,
            COUNT(ci.id) AS total_count
        FROM checklist_lists cl
        LEFT JOIN checklist_items ci ON ci.list_id = cl.id
        WHERE cl.id = ?
        GROUP BY cl.id
        """,
        (list_id,),
    ).fetchone()
    if row is None:
        return None
    return _list_row_to_response(dict(row))


def _assert_list_exists(conn: sqlite3.Connection, list_id: str) -> None:
    row = conn.execute(
        "SELECT id FROM checklist_lists WHERE id = ?",
        (list_id,),
    ).fetchone()
    if row is None:
        raise AppError(status_code=404, code="LIST_NOT_FOUND", message="Lista não encontrada.")


def _row_to_response(row: dict[str, Any]) -> ChecklistItemResponse:
    return ChecklistItemResponse(
        id=row["id"],
        list_id=row["list_id"],
        text=row["text"],
        is_done=bool(row["is_done"]),
        created_by=row["created_by"],
        done_by=row["done_by"],
        created_at=row["created_at"],
        done_at=row["done_at"],
    )


@router.get("/checklist/lists", response_model=list[ChecklistListResponse])
def list_checklist_lists(
    current_user: CurrentUserDep,
    conn: DbDep,
) -> list[ChecklistListResponse]:
    _ensure_default_list(conn, current_user["id"])
    rows = conn.execute(
        """
        SELECT
            cl.id,
            cl.name,
            cl.color,
            cl.position,
            cl.created_by,
            cl.created_at,
            cl.updated_at,
            COALESCE(
                SUM(CASE WHEN ci.id IS NOT NULL AND ci.is_done = 0 THEN 1 ELSE 0 END),
                0
            ) AS pending_count,
            COUNT(ci.id) AS total_count
        FROM checklist_lists cl
        LEFT JOIN checklist_items ci ON ci.list_id = cl.id
        GROUP BY cl.id
        ORDER BY cl.position ASC, cl.created_at ASC
        """
    ).fetchall()
    return [_list_row_to_response(dict(r)) for r in rows]


@router.post(
    "/checklist/lists",
    response_model=ChecklistListResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_checklist_list(
    payload: ChecklistListCreateRequest,
    current_user: CurrentUserDep,
    conn: DbDep,
    ws_manager: WsManagerDep,
) -> ChecklistListResponse:
    name = payload.name.strip()
    if not name:
        raise AppError(
            status_code=422,
            code="VALIDATION_ERROR",
            message="Informe o nome da lista.",
        )
    color = _normalize_color(payload.color)
    _ensure_default_list(conn, current_user["id"])

    if payload.position is None:
        max_row = conn.execute(
            "SELECT COALESCE(MAX(position), -1) AS max_pos FROM checklist_lists"
        ).fetchone()
        position = int(max_row["max_pos"]) + 1 if max_row is not None else 0
    else:
        position = payload.position

    list_id = str(uuid.uuid4())
    now = utc_now_iso()
    conn.execute(
        """
        INSERT INTO checklist_lists (id, name, color, position, created_by, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        (list_id, name, color, position, current_user["id"], now, now),
    )
    conn.commit()
    created = _fetch_list_response(conn, list_id)
    assert created is not None
    await ws_manager.broadcast(event="checklist.updated", payload={"list_id": list_id})
    return created


@router.patch("/checklist/lists/{list_id}", response_model=ChecklistListResponse)
async def update_checklist_list(
    list_id: str,
    payload: ChecklistListUpdateRequest,
    _current_user: CurrentUserDep,
    conn: DbDep,
    ws_manager: WsManagerDep,
) -> ChecklistListResponse:
    existing = conn.execute(
        """
        SELECT id, name, color, position
        FROM checklist_lists
        WHERE id = ?
        """,
        (list_id,),
    ).fetchone()
    if existing is None:
        raise AppError(status_code=404, code="LIST_NOT_FOUND", message="Lista não encontrada.")

    row_dict = dict(existing)
    new_name = payload.name.strip() if payload.name is not None else row_dict["name"]
    if not new_name:
        raise AppError(
            status_code=422,
            code="VALIDATION_ERROR",
            message="O nome da lista não pode ficar vazio.",
        )

    new_color = _normalize_color(payload.color) if payload.color is not None else row_dict["color"]
    new_position = payload.position if payload.position is not None else int(row_dict["position"])
    now = utc_now_iso()

    conn.execute(
        """
        UPDATE checklist_lists
        SET name = ?, color = ?, position = ?, updated_at = ?
        WHERE id = ?
        """,
        (new_name, new_color, new_position, now, list_id),
    )
    conn.commit()
    updated = _fetch_list_response(conn, list_id)
    assert updated is not None
    await ws_manager.broadcast(event="checklist.updated", payload={"list_id": list_id})
    return updated


@router.delete("/checklist/lists/{list_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_checklist_list(
    list_id: str,
    _current_user: CurrentUserDep,
    conn: DbDep,
    ws_manager: WsManagerDep,
) -> Response:
    _assert_list_exists(conn, list_id)
    count_row = conn.execute("SELECT COUNT(*) AS cnt FROM checklist_lists").fetchone()
    total_lists = int(count_row["cnt"]) if count_row is not None else 0
    if total_lists <= 1:
        raise AppError(
            status_code=400,
            code="LAST_LIST",
            message="Mantenha pelo menos uma lista.",
        )
    conn.execute("DELETE FROM checklist_lists WHERE id = ?", (list_id,))
    conn.commit()
    await ws_manager.broadcast(
        event="checklist.updated",
        payload={"list_id": list_id, "deleted": True},
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/checklist", response_model=list[ChecklistItemResponse])
def list_checklist(
    current_user: CurrentUserDep,
    conn: DbDep,
    list_id: str | None = Query(default=None),
) -> list[ChecklistItemResponse]:
    _ensure_default_list(conn, current_user["id"])
    if list_id:
        rows = conn.execute(
            """
            SELECT id, list_id, text, is_done, created_by, done_by, created_at, done_at
            FROM checklist_items
            WHERE list_id = ?
            ORDER BY is_done ASC, created_at DESC
            """,
            (list_id,),
        ).fetchall()
    else:
        rows = conn.execute(
            """
            SELECT id, list_id, text, is_done, created_by, done_by, created_at, done_at
            FROM checklist_items
            ORDER BY is_done ASC, created_at DESC
            """
        ).fetchall()
    return [_row_to_response(dict(r)) for r in rows]


@router.post(
    "/checklist",
    response_model=ChecklistItemResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_checklist_item(
    payload: ChecklistItemCreateRequest,
    current_user: CurrentUserDep,
    conn: DbDep,
    ws_manager: WsManagerDep,
) -> ChecklistItemResponse:
    text = payload.text.strip()
    if not text:
        raise AppError(
            status_code=422,
            code="VALIDATION_ERROR",
            message="Informe o texto do item.",
        )
    default_list_id = _ensure_default_list(conn, current_user["id"])
    target_list_id = payload.list_id.strip() if payload.list_id else default_list_id
    if not target_list_id:
        target_list_id = default_list_id
    elif target_list_id != default_list_id:
        _assert_list_exists(conn, target_list_id)

    item_id = str(uuid.uuid4())
    now = utc_now_iso()
    conn.execute(
        """
        INSERT INTO checklist_items (id, list_id, text, is_done, created_by, created_at)
        VALUES (?, ?, ?, 0, ?, ?)
        """,
        (item_id, target_list_id, text, current_user["id"], now),
    )
    conn.commit()
    row = conn.execute(
        """
        SELECT id, list_id, text, is_done, created_by, done_by, created_at, done_at
        FROM checklist_items WHERE id = ?
        """,
        (item_id,),
    ).fetchone()
    assert row is not None
    await ws_manager.broadcast(
        event="checklist.updated",
        payload={"item_id": item_id, "list_id": target_list_id},
    )
    return _row_to_response(dict(row))


@router.patch("/checklist/{item_id}", response_model=ChecklistItemResponse)
async def update_checklist_item(
    item_id: str,
    payload: ChecklistItemUpdateRequest,
    current_user: CurrentUserDep,
    conn: DbDep,
    ws_manager: WsManagerDep,
) -> ChecklistItemResponse:
    _ensure_default_list(conn, current_user["id"])
    existing = conn.execute(
        """
        SELECT id, list_id, text, is_done, created_by, done_by, created_at, done_at
        FROM checklist_items WHERE id = ?
        """,
        (item_id,),
    ).fetchone()
    if existing is None:
        raise AppError(status_code=404, code="ITEM_NOT_FOUND", message="Item não encontrado.")

    row_dict = dict(existing)
    new_text = payload.text.strip() if payload.text is not None else row_dict["text"]
    if not new_text:
        raise AppError(
            status_code=422,
            code="VALIDATION_ERROR",
            message="O texto do item não pode ficar vazio.",
        )

    if payload.list_id is not None:
        candidate_list_id = payload.list_id.strip()
        if not candidate_list_id:
            raise AppError(
                status_code=422,
                code="VALIDATION_ERROR",
                message="Informe uma lista válida.",
            )
        _assert_list_exists(conn, candidate_list_id)
        new_list_id = candidate_list_id
    else:
        new_list_id = row_dict["list_id"]

    if payload.is_done is not None:
        new_done = 1 if payload.is_done else 0
        new_done_by = current_user["id"] if payload.is_done else None
        new_done_at = utc_now_iso() if payload.is_done else None
    else:
        new_done = row_dict["is_done"]
        new_done_by = row_dict["done_by"]
        new_done_at = row_dict["done_at"]

    conn.execute(
        """
        UPDATE checklist_items
        SET list_id = ?, text = ?, is_done = ?, done_by = ?, done_at = ?
        WHERE id = ?
        """,
        (new_list_id, new_text, new_done, new_done_by, new_done_at, item_id),
    )
    conn.commit()

    updated = conn.execute(
        """
        SELECT id, list_id, text, is_done, created_by, done_by, created_at, done_at
        FROM checklist_items WHERE id = ?
        """,
        (item_id,),
    ).fetchone()
    assert updated is not None
    await ws_manager.broadcast(
        event="checklist.updated",
        payload={"item_id": item_id, "list_id": new_list_id},
    )
    return _row_to_response(dict(updated))


@router.delete("/checklist/completed", status_code=status.HTTP_204_NO_CONTENT)
async def clear_completed_checklist(
    _current_user: CurrentUserDep,
    conn: DbDep,
    ws_manager: WsManagerDep,
    list_id: str | None = Query(default=None),
) -> Response:
    if list_id:
        conn.execute(
            "DELETE FROM checklist_items WHERE is_done = 1 AND list_id = ?",
            (list_id,),
        )
    else:
        conn.execute("DELETE FROM checklist_items WHERE is_done = 1")
    conn.commit()
    await ws_manager.broadcast(
        event="checklist.updated",
        payload={"cleared": True, "list_id": list_id},
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete("/checklist/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_checklist_item(
    item_id: str,
    _current_user: CurrentUserDep,
    conn: DbDep,
    ws_manager: WsManagerDep,
) -> Response:
    cur = conn.execute("DELETE FROM checklist_items WHERE id = ?", (item_id,))
    conn.commit()
    if cur.rowcount == 0:
        raise AppError(status_code=404, code="ITEM_NOT_FOUND", message="Item não encontrado.")
    await ws_manager.broadcast(event="checklist.updated", payload={"item_id": item_id})
    return Response(status_code=status.HTTP_204_NO_CONTENT)
