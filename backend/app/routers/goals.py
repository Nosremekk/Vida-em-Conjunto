from __future__ import annotations

import uuid
from datetime import date
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Query, Response, status
from pydantic import BaseModel, Field

from app.db import utc_now_iso
from app.dependencies import CurrentUserDep, DbDep, WsManagerDep
from app.errors import AppError

router = APIRouter(prefix="/api/v1", tags=["goals"])

GoalCategory = Literal["casa", "viagem", "financas", "saude", "carreira", "casal", "outro"]
GoalHorizon = Literal["curto_prazo", "medio_prazo", "longo_prazo", "sonho"]
GoalStatus = Literal["planejada", "em_andamento", "concluida", "pausada"]


class GoalStepResponse(BaseModel):
    id: str
    goal_id: str
    title: str
    is_done: bool
    position: int
    done_by: str | None
    done_at: str | None
    created_at: str


class GoalResponse(BaseModel):
    id: str
    title: str
    description: str | None
    category: GoalCategory
    horizon: GoalHorizon
    status: GoalStatus
    target_date: str | None
    progress: int
    steps: list[GoalStepResponse]
    created_by: str
    author_display_name: str
    created_at: str
    updated_at: str


class GoalCreateRequest(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=2000)
    category: GoalCategory = "outro"
    horizon: GoalHorizon = "medio_prazo"
    status: GoalStatus = "planejada"
    target_date: str | None = Field(default=None, max_length=20)
    progress: int = Field(default=0, ge=0, le=100)


class GoalUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=2000)
    category: GoalCategory | None = None
    horizon: GoalHorizon | None = None
    status: GoalStatus | None = None
    target_date: str | None = Field(default=None, max_length=20)
    progress: int | None = Field(default=None, ge=0, le=100)


class GoalStepCreateRequest(BaseModel):
    title: str = Field(min_length=1, max_length=200)


class GoalStepUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    is_done: bool | None = None


def _clean_opt(val: str | None) -> str | None:
    if val is None:
        return None
    s = val.strip()
    return s or None


def _require_title(val: str) -> str:
    cleaned = val.strip()
    if not cleaned:
        raise AppError(
            status_code=422,
            code="VALIDATION_ERROR",
            message="O título não pode ficar em branco.",
        )
    return cleaned


def _validate_target_date(raw: str | None) -> str | None:
    cleaned = _clean_opt(raw)
    if not cleaned:
        return None
    try:
        date.fromisoformat(cleaned)
    except ValueError as exc:
        raise AppError(
            status_code=422,
            code="VALIDATION_ERROR",
            message="Informe uma data alvo válida no formato YYYY-MM-DD.",
        ) from exc
    return cleaned


def _fetch_steps(conn: Any, goal_ids: list[str]) -> dict[str, list[GoalStepResponse]]:
    if not goal_ids:
        return {}
    placeholders = ",".join("?" for _ in goal_ids)
    rows = conn.execute(
        f"""
        SELECT id, goal_id, title, is_done, position, done_by, done_at, created_at
        FROM goal_steps
        WHERE goal_id IN ({placeholders})
        ORDER BY position ASC, created_at ASC
        """,
        tuple(goal_ids),
    ).fetchall()
    grouped: dict[str, list[GoalStepResponse]] = {gid: [] for gid in goal_ids}
    for r in rows:
        grouped[r["goal_id"]].append(
            GoalStepResponse(
                id=r["id"],
                goal_id=r["goal_id"],
                title=r["title"],
                is_done=bool(r["is_done"]),
                position=int(r["position"]),
                done_by=r["done_by"],
                done_at=r["done_at"],
                created_at=r["created_at"],
            )
        )
    return grouped


def _fetch_goal(conn: Any, goal_id: str) -> GoalResponse:
    row = conn.execute(
        """
        SELECT
            g.id, g.title, g.description, g.category, g.horizon, g.status,
            g.target_date, g.progress, g.created_by,
            u.display_name AS author_display_name,
            g.created_at, g.updated_at
        FROM goals g
        JOIN users u ON u.id = g.created_by
        WHERE g.id = ?
        """,
        (goal_id,),
    ).fetchone()
    if row is None:
        raise AppError(status_code=404, code="NOT_FOUND", message="Meta não encontrada.")
    steps = _fetch_steps(conn, [goal_id]).get(goal_id, [])
    return GoalResponse(
        id=row["id"],
        title=row["title"],
        description=row["description"],
        category=row["category"],
        horizon=row["horizon"],
        status=row["status"],
        target_date=row["target_date"],
        progress=int(row["progress"]),
        steps=steps,
        created_by=row["created_by"],
        author_display_name=row["author_display_name"],
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


def _recalculate_goal_progress(conn: Any, goal_id: str) -> None:
    """Recalcula progress automaticamente quando a meta possui etapas."""
    row = conn.execute(
        """
        SELECT COUNT(*) AS total, COALESCE(SUM(is_done), 0) AS done_count
        FROM goal_steps
        WHERE goal_id = ?
        """,
        (goal_id,),
    ).fetchone()
    total = int(row["total"]) if row else 0
    if total <= 0:
        return
    done_count = int(row["done_count"])
    pct = int(round((done_count / total) * 100))
    now = utc_now_iso()
    cur = conn.execute("SELECT status FROM goals WHERE id = ?", (goal_id,)).fetchone()
    cur_status = cur["status"] if cur else "planejada"
    new_status = cur_status
    if pct == 100:
        new_status = "concluida"
    elif cur_status == "concluida" and pct < 100:
        new_status = "em_andamento"
    elif cur_status == "planejada" and pct > 0:
        new_status = "em_andamento"

    conn.execute(
        "UPDATE goals SET progress = ?, status = ?, updated_at = ? WHERE id = ?",
        (pct, new_status, now, goal_id),
    )


@router.get("/goals", response_model=list[GoalResponse])
def list_goals(
    _current_user: CurrentUserDep,
    conn: DbDep,
    goal_status: Annotated[GoalStatus | None, Query(alias="status")] = None,
    category: Annotated[GoalCategory | None, Query()] = None,
    horizon: Annotated[GoalHorizon | None, Query()] = None,
) -> list[GoalResponse]:
    clauses: list[str] = []
    params: list[Any] = []
    if goal_status:
        clauses.append("g.status = ?")
        params.append(goal_status)
    if category:
        clauses.append("g.category = ?")
        params.append(category)
    if horizon:
        clauses.append("g.horizon = ?")
        params.append(horizon)

    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    rows = conn.execute(
        f"""
        SELECT
            g.id, g.title, g.description, g.category, g.horizon, g.status,
            g.target_date, g.progress, g.created_by,
            u.display_name AS author_display_name,
            g.created_at, g.updated_at
        FROM goals g
        JOIN users u ON u.id = g.created_by
        {where}
        ORDER BY
            CASE g.status
                WHEN 'em_andamento' THEN 0
                WHEN 'planejada' THEN 1
                WHEN 'pausada' THEN 2
                WHEN 'concluida' THEN 3
            END ASC,
            CASE WHEN g.target_date IS NULL THEN 1 ELSE 0 END ASC,
            g.target_date ASC,
            g.updated_at DESC
        """,
        tuple(params),
    ).fetchall()

    ids = [r["id"] for r in rows]
    steps_map = _fetch_steps(conn, ids)
    return [
        GoalResponse(
            id=r["id"],
            title=r["title"],
            description=r["description"],
            category=r["category"],
            horizon=r["horizon"],
            status=r["status"],
            target_date=r["target_date"],
            progress=int(r["progress"]),
            steps=steps_map.get(r["id"], []),
            created_by=r["created_by"],
            author_display_name=r["author_display_name"],
            created_at=r["created_at"],
            updated_at=r["updated_at"],
        )
        for r in rows
    ]


@router.post("/goals", response_model=GoalResponse, status_code=status.HTTP_201_CREATED)
async def create_goal(
    payload: GoalCreateRequest,
    current_user: CurrentUserDep,
    conn: DbDep,
    ws_manager: WsManagerDep,
) -> GoalResponse:
    goal_id = str(uuid.uuid4())
    now = utc_now_iso()
    target_date = _validate_target_date(payload.target_date)
    progress = 100 if payload.status == "concluida" else payload.progress
    conn.execute(
        """
        INSERT INTO goals (
            id, title, description, category, horizon, status,
            target_date, progress, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            goal_id,
            _require_title(payload.title),
            _clean_opt(payload.description),
            payload.category,
            payload.horizon,
            payload.status,
            target_date,
            progress,
            current_user["id"],
            now,
            now,
        ),
    )
    conn.commit()
    result = _fetch_goal(conn, goal_id)
    await ws_manager.broadcast(event="goals.updated", payload={"goal_id": goal_id})
    return result


@router.patch("/goals/{goal_id}", response_model=GoalResponse)
async def update_goal(
    goal_id: str,
    payload: GoalUpdateRequest,
    _current_user: CurrentUserDep,
    conn: DbDep,
    ws_manager: WsManagerDep,
) -> GoalResponse:
    existing = conn.execute("SELECT * FROM goals WHERE id = ?", (goal_id,)).fetchone()
    if existing is None:
        raise AppError(status_code=404, code="NOT_FOUND", message="Meta não encontrada.")

    fields = payload.model_fields_set
    new_title = (
        _require_title(payload.title)
        if "title" in fields and payload.title is not None
        else existing["title"]
    )
    new_desc = (
        _clean_opt(payload.description) if "description" in fields else existing["description"]
    )
    new_cat = (
        payload.category
        if "category" in fields and payload.category is not None
        else existing["category"]
    )
    new_hor = (
        payload.horizon
        if "horizon" in fields and payload.horizon is not None
        else existing["horizon"]
    )
    new_status = (
        payload.status if "status" in fields and payload.status is not None else existing["status"]
    )
    new_date = (
        _validate_target_date(payload.target_date)
        if "target_date" in fields
        else existing["target_date"]
    )
    new_progress = (
        payload.progress
        if "progress" in fields and payload.progress is not None
        else int(existing["progress"])
    )

    if new_status == "concluida" and "progress" not in fields:
        new_progress = 100
    elif new_progress == 100 and "status" not in fields:
        new_status = "concluida"

    now = utc_now_iso()
    conn.execute(
        """
        UPDATE goals
        SET title = ?, description = ?, category = ?, horizon = ?, status = ?,
            target_date = ?, progress = ?, updated_at = ?
        WHERE id = ?
        """,
        (new_title, new_desc, new_cat, new_hor, new_status, new_date, new_progress, now, goal_id),
    )
    conn.commit()
    result = _fetch_goal(conn, goal_id)
    await ws_manager.broadcast(event="goals.updated", payload={"goal_id": goal_id})
    return result


@router.delete("/goals/{goal_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_goal(
    goal_id: str,
    _current_user: CurrentUserDep,
    conn: DbDep,
    ws_manager: WsManagerDep,
) -> Response:
    cur = conn.execute("DELETE FROM goals WHERE id = ?", (goal_id,))
    if cur.rowcount == 0:
        raise AppError(status_code=404, code="NOT_FOUND", message="Meta não encontrada.")
    conn.commit()
    await ws_manager.broadcast(event="goals.updated", payload={"goal_id": goal_id})
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/goals/{goal_id}/steps", response_model=GoalResponse, status_code=status.HTTP_201_CREATED
)
async def create_goal_step(
    goal_id: str,
    payload: GoalStepCreateRequest,
    _current_user: CurrentUserDep,
    conn: DbDep,
    ws_manager: WsManagerDep,
) -> GoalResponse:
    exists = conn.execute("SELECT 1 FROM goals WHERE id = ?", (goal_id,)).fetchone()
    if exists is None:
        raise AppError(status_code=404, code="NOT_FOUND", message="Meta não encontrada.")

    pos_row = conn.execute(
        "SELECT COALESCE(MAX(position), -1) + 1 AS next_pos FROM goal_steps WHERE goal_id = ?",
        (goal_id,),
    ).fetchone()
    next_pos = int(pos_row["next_pos"]) if pos_row else 0
    step_id = str(uuid.uuid4())
    now = utc_now_iso()
    conn.execute(
        """
        INSERT INTO goal_steps (id, goal_id, title, is_done, position, created_at)
        VALUES (?, ?, ?, 0, ?, ?)
        """,
        (step_id, goal_id, _require_title(payload.title), next_pos, now),
    )
    _recalculate_goal_progress(conn, goal_id)
    conn.commit()
    result = _fetch_goal(conn, goal_id)
    await ws_manager.broadcast(event="goals.updated", payload={"goal_id": goal_id})
    return result


@router.patch("/goals/{goal_id}/steps/{step_id}", response_model=GoalResponse)
async def update_goal_step(
    goal_id: str,
    step_id: str,
    payload: GoalStepUpdateRequest,
    current_user: CurrentUserDep,
    conn: DbDep,
    ws_manager: WsManagerDep,
) -> GoalResponse:
    row = conn.execute(
        "SELECT * FROM goal_steps WHERE id = ? AND goal_id = ?",
        (step_id, goal_id),
    ).fetchone()
    if row is None:
        raise AppError(status_code=404, code="NOT_FOUND", message="Etapa não encontrada.")

    fields = payload.model_fields_set
    new_title = (
        _require_title(payload.title)
        if "title" in fields and payload.title is not None
        else row["title"]
    )
    if "is_done" in fields and payload.is_done is not None:
        new_done = 1 if payload.is_done else 0
        done_by = current_user["id"] if payload.is_done else None
        done_at = utc_now_iso() if payload.is_done else None
    else:
        new_done = int(row["is_done"])
        done_by = row["done_by"]
        done_at = row["done_at"]

    conn.execute(
        "UPDATE goal_steps SET title = ?, is_done = ?, done_by = ?, done_at = ? WHERE id = ?",
        (new_title, new_done, done_by, done_at, step_id),
    )
    _recalculate_goal_progress(conn, goal_id)
    conn.commit()
    result = _fetch_goal(conn, goal_id)
    await ws_manager.broadcast(event="goals.updated", payload={"goal_id": goal_id})
    return result


@router.delete("/goals/{goal_id}/steps/{step_id}", response_model=GoalResponse)
async def delete_goal_step(
    goal_id: str,
    step_id: str,
    _current_user: CurrentUserDep,
    conn: DbDep,
    ws_manager: WsManagerDep,
) -> GoalResponse:
    cur = conn.execute("DELETE FROM goal_steps WHERE id = ? AND goal_id = ?", (step_id, goal_id))
    if cur.rowcount == 0:
        raise AppError(status_code=404, code="NOT_FOUND", message="Etapa não encontrada.")
    _recalculate_goal_progress(conn, goal_id)
    conn.commit()
    result = _fetch_goal(conn, goal_id)
    await ws_manager.broadcast(event="goals.updated", payload={"goal_id": goal_id})
    return result
