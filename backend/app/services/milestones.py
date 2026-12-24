from __future__ import annotations

import sqlite3
from datetime import date, datetime
from typing import Any
from zoneinfo import ZoneInfo

from app.errors import AppError
from app.repositories import milestones as milestones_repo
from app.schemas.milestones import (
    MilestoneCreateRequest,
    MilestoneResponse,
    MilestoneUpdateRequest,
)

SAO_PAULO_TZ = ZoneInfo("America/Sao_Paulo")


def _today_br() -> date:
    return datetime.now(SAO_PAULO_TZ).date()


def _safe_replace_year(base_date: date, target_year: int) -> date:
    try:
        return base_date.replace(year=target_year)
    except ValueError:
        # 29 de fevereiro em ano não bissexto -> 28 de fevereiro
        return date(target_year, 2, 28)


def _compute_counter(event_date_str: str, kind: str, today: date) -> tuple[int, str]:
    event_dt = date.fromisoformat(event_date_str)
    if kind == "past":
        days = max(0, (today - event_dt).days)
        unit = "dia" if days == 1 else "dias"
        return days, f"{days} {unit}"

    if kind == "upcoming":
        delta = (event_dt - today).days
        if delta > 0:
            unit = "dia" if delta == 1 else "dias"
            return delta, f"Faltam {delta} {unit}"
        if delta == 0:
            return 0, "Hoje"
        passed = abs(delta)
        unit = "dia" if passed == 1 else "dias"
        return passed, f"Há {passed} {unit}"

    # recurring_annual: calcula dias até a próxima ocorrência
    next_occurrence = _safe_replace_year(event_dt, today.year)
    if next_occurrence < today:
        next_occurrence = _safe_replace_year(event_dt, today.year + 1)
    delta = (next_occurrence - today).days
    if delta == 0:
        return 0, "Hoje (aniversário anual)"
    unit = "dia" if delta == 1 else "dias"
    return delta, f"Faltam {delta} {unit}"


def _to_response(row: dict[str, Any], today: date) -> MilestoneResponse:
    days_count, counter_label = _compute_counter(row["event_date"], row["kind"], today)
    return MilestoneResponse(
        id=row["id"],
        title=row["title"],
        description=row["description"],
        event_date=row["event_date"],
        kind=row["kind"],
        days_count=days_count,
        counter_label=counter_label,
        created_by=row["created_by"],
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


def list_milestones(conn: sqlite3.Connection) -> list[MilestoneResponse]:
    today = _today_br()
    return [_to_response(r, today) for r in milestones_repo.list_all(conn)]


def create_milestone(
    conn: sqlite3.Connection,
    *,
    payload: MilestoneCreateRequest,
    user_id: str,
) -> MilestoneResponse:
    try:
        date.fromisoformat(payload.event_date)
    except ValueError as exc:
        raise AppError(status_code=422, code="INVALID_DATE", message="Data inválida.") from exc

    row = milestones_repo.create_milestone(
        conn,
        title=payload.title,
        description=payload.description,
        event_date=payload.event_date,
        kind=payload.kind,
        created_by=user_id,
    )
    return _to_response(row, _today_br())


def update_milestone(
    conn: sqlite3.Connection,
    *,
    milestone_id: str,
    payload: MilestoneUpdateRequest,
) -> MilestoneResponse:
    existing = milestones_repo.get_by_id(conn, milestone_id)
    if existing is None:
        raise AppError(status_code=404, code="MILESTONE_NOT_FOUND", message="Marco não encontrado.")

    updates = payload.model_dump(exclude_unset=True)
    if "event_date" in updates and updates["event_date"] is not None:
        try:
            date.fromisoformat(updates["event_date"])
        except ValueError as exc:
            raise AppError(status_code=422, code="INVALID_DATE", message="Data inválida.") from exc

    updated = milestones_repo.update_milestone(conn, milestone_id=milestone_id, updates=updates)
    assert updated is not None
    return _to_response(updated, _today_br())


def delete_milestone(conn: sqlite3.Connection, milestone_id: str) -> None:
    deleted = milestones_repo.delete_milestone(conn, milestone_id)
    if deleted == 0:
        raise AppError(status_code=404, code="MILESTONE_NOT_FOUND", message="Marco não encontrado.")
