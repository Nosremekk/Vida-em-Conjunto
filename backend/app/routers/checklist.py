from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Response, status
from pydantic import BaseModel, Field

from app.db import utc_now_iso
from app.dependencies import CurrentUserDep, DbDep, WsManagerDep
from app.errors import AppError

router = APIRouter(prefix="/api/v1", tags=["checklist"])


class ChecklistItemCreateRequest(BaseModel):
    text: str = Field(min_length=1, max_length=240)


class ChecklistItemUpdateRequest(BaseModel):
    text: str | None = Field(default=None, min_length=1, max_length=240)
    is_done: bool | None = None


class ChecklistItemResponse(BaseModel):
    id: str
    text: str
    is_done: bool
    created_by: str
    done_by: str | None
    created_at: str
    done_at: str | None


def _row_to_response(row: dict[str, Any]) -> ChecklistItemResponse:
    return ChecklistItemResponse(
        id=row["id"],
        text=row["text"],
        is_done=bool(row["is_done"]),
        created_by=row["created_by"],
        done_by=row["done_by"],
        created_at=row["created_at"],
        done_at=row["done_at"],
    )


@router.get("/checklist", response_model=list[ChecklistItemResponse])
def list_checklist(
    _current_user: CurrentUserDep,
    conn: DbDep,
) -> list[ChecklistItemResponse]:
    rows = conn.execute(
        """
        SELECT id, text, is_done, created_by, done_by, created_at, done_at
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
    item_id = str(uuid.uuid4())
    now = utc_now_iso()
    conn.execute(
        """
        INSERT INTO checklist_items (id, text, is_done, created_by, created_at)
        VALUES (?, ?, 0, ?, ?)
        """,
        (item_id, text, current_user["id"], now),
    )
    conn.commit()
    row = conn.execute(
        """
        SELECT id, text, is_done, created_by, done_by, created_at, done_at
        FROM checklist_items WHERE id = ?
        """,
        (item_id,),
    ).fetchone()
    assert row is not None
    await ws_manager.broadcast(event="checklist.updated", payload={"item_id": item_id})
    return _row_to_response(dict(row))


@router.patch("/checklist/{item_id}", response_model=ChecklistItemResponse)
async def update_checklist_item(
    item_id: str,
    payload: ChecklistItemUpdateRequest,
    current_user: CurrentUserDep,
    conn: DbDep,
    ws_manager: WsManagerDep,
) -> ChecklistItemResponse:
    existing = conn.execute(
        """
        SELECT id, text, is_done, created_by, done_by, created_at, done_at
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
        SET text = ?, is_done = ?, done_by = ?, done_at = ?
        WHERE id = ?
        """,
        (new_text, new_done, new_done_by, new_done_at, item_id),
    )
    conn.commit()

    updated = conn.execute(
        """
        SELECT id, text, is_done, created_by, done_by, created_at, done_at
        FROM checklist_items WHERE id = ?
        """,
        (item_id,),
    ).fetchone()
    assert updated is not None
    await ws_manager.broadcast(event="checklist.updated", payload={"item_id": item_id})
    return _row_to_response(dict(updated))


@router.delete("/checklist/completed", status_code=status.HTTP_204_NO_CONTENT)
async def clear_completed_checklist(
    _current_user: CurrentUserDep,
    conn: DbDep,
    ws_manager: WsManagerDep,
) -> Response:
    conn.execute("DELETE FROM checklist_items WHERE is_done = 1")
    conn.commit()
    await ws_manager.broadcast(event="checklist.updated", payload={"cleared": True})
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
