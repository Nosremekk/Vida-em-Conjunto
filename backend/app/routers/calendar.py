from __future__ import annotations

import calendar as py_calendar
import re
import uuid
from datetime import UTC, date, datetime
from typing import Any, Literal

from fastapi import APIRouter, Query, Response, status
from pydantic import BaseModel, Field

from app.db import utc_now_iso
from app.dependencies import CurrentUserDep, DbDep, WsManagerDep
from app.errors import AppError

router = APIRouter(prefix="/api/v1", tags=["calendar"])

CalendarCategory = Literal["viagem", "jantar", "show", "encontro", "outro"]
CalendarSource = Literal["event", "milestone", "capsule", "planner", "place"]

_MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")
_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_TIME_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")

_PLANNER_STATUS_LABELS: dict[str, str] = {
    "planejado": "Planejado",
    "em_andamento": "Em andamento",
    "concluido": "Concluído",
}


class CalendarEventCreateRequest(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    event_date: str = Field(min_length=10, max_length=10)
    event_time: str | None = Field(default=None, max_length=5)
    category: CalendarCategory = "encontro"
    notes: str | None = Field(default=None, max_length=1000)


class CalendarEventUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=160)
    event_date: str | None = Field(default=None, min_length=10, max_length=10)
    event_time: str | None = Field(default=None, max_length=5)
    category: CalendarCategory | None = None
    notes: str | None = Field(default=None, max_length=1000)


class CalendarEventResponse(BaseModel):
    id: str
    title: str
    event_date: str
    event_time: str | None = None
    category: CalendarCategory
    notes: str | None = None
    created_by: str
    created_at: str
    updated_at: str


class CalendarEntryResponse(BaseModel):
    id: str
    source: CalendarSource
    source_id: str
    title: str
    event_date: str
    event_time: str | None = None
    category: str
    notes: str | None = None
    editable: bool
    is_locked: bool | None = None
    created_by: str | None = None


class CalendarResponse(BaseModel):
    month: str
    items: list[CalendarEntryResponse]


def _validate_month(raw: str | None) -> str:
    if raw is None or not raw.strip():
        return datetime.now(UTC).strftime("%Y-%m")
    month = raw.strip()
    if not _MONTH_RE.match(month):
        raise AppError(
            status_code=422,
            code="VALIDATION_ERROR",
            message="Informe o mês no formato AAAA-MM.",
        )
    return month


def _validate_date(raw: str) -> str:
    value = raw.strip()
    if not _DATE_RE.match(value):
        raise AppError(
            status_code=422,
            code="VALIDATION_ERROR",
            message="Informe a data no formato AAAA-MM-DD.",
        )
    try:
        date.fromisoformat(value)
    except ValueError as exc:
        raise AppError(
            status_code=422,
            code="VALIDATION_ERROR",
            message="Data inválida.",
        ) from exc
    return value


def _validate_time(raw: str | None) -> str | None:
    if raw is None:
        return None
    value = raw.strip()
    if not value:
        return None
    if not _TIME_RE.match(value):
        raise AppError(
            status_code=422,
            code="VALIDATION_ERROR",
            message="Informe o horário no formato HH:MM.",
        )
    return value


def _row_to_event_response(row: dict[str, Any]) -> CalendarEventResponse:
    return CalendarEventResponse(
        id=row["id"],
        title=row["title"],
        event_date=row["event_date"],
        event_time=row["event_time"],
        category=row["category"],
        notes=row["notes"],
        created_by=row["created_by"],
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


def _clamp_recurring_date(year: int, month_num: int, original_date: str) -> str:
    day = int(original_date[8:10])
    last_day = py_calendar.monthrange(year, month_num)[1]
    safe_day = min(day, last_day)
    return f"{year:04d}-{month_num:02d}-{safe_day:02d}"


@router.get("/calendar", response_model=CalendarResponse)
def get_calendar_month(
    _current_user: CurrentUserDep,
    conn: DbDep,
    month: str | None = Query(default=None),
) -> CalendarResponse:
    target_month = _validate_month(month)
    year_num = int(target_month[0:4])
    month_num = int(target_month[5:7])
    month_mm = target_month[5:7]

    entries: list[CalendarEntryResponse] = []

    # 1. Compromissos próprios do calendário
    event_rows = conn.execute(
        """
        SELECT id, title, event_date, event_time, category, notes, created_by
        FROM calendar_events
        WHERE substr(event_date, 1, 7) = ?
        ORDER BY event_date ASC, event_time ASC, title ASC
        """,
        (target_month,),
    ).fetchall()
    for row in event_rows:
        entries.append(
            CalendarEntryResponse(
                id=f"event:{row['id']}",
                source="event",
                source_id=row["id"],
                title=row["title"],
                event_date=row["event_date"],
                event_time=row["event_time"],
                category=row["category"],
                notes=row["notes"],
                editable=True,
                created_by=row["created_by"],
            )
        )

    # 2. Marcos (incluindo aniversários anuais de marcos 'past' e 'recurring_annual')
    milestone_rows = conn.execute(
        """
        SELECT id, title, description, event_date, kind, created_by
        FROM milestones
        WHERE (kind = 'upcoming' AND substr(event_date, 1, 7) = ?)
           OR (
                kind IN ('past', 'recurring_annual')
                AND substr(event_date, 6, 2) = ?
                AND CAST(substr(event_date, 1, 4) AS INTEGER) <= ?
           )
        ORDER BY substr(event_date, 6, 5) ASC, title ASC
        """,
        (target_month, month_mm, year_num),
    ).fetchall()
    for row in milestone_rows:
        orig_year = int(row["event_date"][:4])
        years_diff = year_num - orig_year
        is_anniversary = row["kind"] in ("past", "recurring_annual") and years_diff > 0
        display_date = (
            _clamp_recurring_date(year_num, month_num, row["event_date"])
            if row["kind"] in ("past", "recurring_annual")
            else row["event_date"][:10]
        )
        note_parts: list[str] = []
        if is_anniversary:
            label = "1 ano" if years_diff == 1 else f"{years_diff} anos"
            note_parts.append(f"Aniversário de {label}")
        elif row["kind"] == "recurring_annual":
            note_parts.append("Recorrente anual")
        if row["description"]:
            note_parts.append(row["description"])
        entries.append(
            CalendarEntryResponse(
                id=f"milestone:{row['id']}",
                source="milestone",
                source_id=row["id"],
                title=row["title"],
                event_date=display_date,
                event_time=None,
                category="marco",
                notes=" · ".join(note_parts) if note_parts else None,
                editable=False,
                created_by=row["created_by"],
            )
        )

    # 3. Cápsulas do tempo — EXCLUSIVAMENTE via v_time_capsules_public
    #    Nunca selecionar payload_text, payload_json ou photo_upload_id.
    capsule_rows = conn.execute(
        """
        SELECT id, author_id, title, teaser, release_at, opened_at, is_unlocked
        FROM v_time_capsules_public
        WHERE substr(release_at, 1, 7) = ?
        ORDER BY release_at ASC, title ASC
        """,
        (target_month,),
    ).fetchall()
    for row in capsule_rows:
        is_unlocked = bool(row["is_unlocked"])
        is_locked = not is_unlocked
        status_note = (
            "Aberta"
            if row["opened_at"]
            else ("Pronta para abrir" if is_unlocked else "Lacrada")
        )
        notes = f"{status_note} · {row['teaser']}" if row["teaser"] else status_note
        entries.append(
            CalendarEntryResponse(
                id=f"capsule:{row['id']}",
                source="capsule",
                source_id=row["id"],
                title=row["title"],
                event_date=row["release_at"][:10],
                event_time=None,
                category="capsula",
                notes=notes,
                editable=False,
                is_locked=is_locked,
                created_by=row["author_id"],
            )
        )

    # 4. Itens da Estante / Planejador com planned_for no mês
    planner_rows = conn.execute(
        """
        SELECT ci.id, ci.title, ci.status, ci.planned_for, ci.created_by, c.name AS collection_name
        FROM collection_items ci
        LEFT JOIN collections c ON c.id = ci.collection_id
        WHERE ci.planned_for IS NOT NULL AND substr(ci.planned_for, 1, 7) = ?
        ORDER BY ci.planned_for ASC, ci.title ASC
        """,
        (target_month,),
    ).fetchall()
    for row in planner_rows:
        status_label = _PLANNER_STATUS_LABELS.get(row["status"], row["status"])
        col_name = row["collection_name"] or "Estante"
        entries.append(
            CalendarEntryResponse(
                id=f"planner:{row['id']}",
                source="planner",
                source_id=row["id"],
                title=row["title"],
                event_date=row["planned_for"][:10],
                event_time=None,
                category="estante",
                notes=f"{col_name} · {status_label}",
                editable=False,
                created_by=row["created_by"],
            )
        )

    # 5. Lugares com visit_date no mês
    place_rows = conn.execute(
        """
        SELECT id, name, category, location_text, visit_date, created_by
        FROM places
        WHERE visit_date IS NOT NULL AND substr(visit_date, 1, 7) = ?
        ORDER BY visit_date ASC, name ASC
        """,
        (target_month,),
    ).fetchall()
    for row in place_rows:
        entries.append(
            CalendarEntryResponse(
                id=f"place:{row['id']}",
                source="place",
                source_id=row["id"],
                title=row["name"],
                event_date=row["visit_date"][:10],
                event_time=None,
                category=row["category"],
                notes=row["location_text"],
                editable=False,
                created_by=row["created_by"],
            )
        )

    entries.sort(key=lambda item: (item.event_date, item.event_time or "", item.title.lower()))
    return CalendarResponse(month=target_month, items=entries)


@router.post(
    "/calendar/events",
    response_model=CalendarEventResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_calendar_event(
    payload: CalendarEventCreateRequest,
    current_user: CurrentUserDep,
    conn: DbDep,
    ws_manager: WsManagerDep,
) -> CalendarEventResponse:
    title = payload.title.strip()
    if not title:
        raise AppError(
            status_code=422,
            code="VALIDATION_ERROR",
            message="Informe o título do compromisso.",
        )
    event_date = _validate_date(payload.event_date)
    event_time = _validate_time(payload.event_time)
    notes = payload.notes.strip() if payload.notes and payload.notes.strip() else None

    event_id = str(uuid.uuid4())
    now = utc_now_iso()
    conn.execute(
        """
        INSERT INTO calendar_events (
            id, title, event_date, event_time, category, notes, created_by, created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            event_id,
            title,
            event_date,
            event_time,
            payload.category,
            notes,
            current_user["id"],
            now,
            now,
        ),
    )
    conn.commit()

    row = conn.execute(
        """
        SELECT id, title, event_date, event_time, category, notes,
               created_by, created_at, updated_at
        FROM calendar_events WHERE id = ?
        """,
        (event_id,),
    ).fetchone()
    assert row is not None
    await ws_manager.broadcast(
        event="calendar.updated",
        payload={"event_id": event_id, "month": event_date[:7]},
    )
    return _row_to_event_response(dict(row))


@router.patch("/calendar/events/{event_id}", response_model=CalendarEventResponse)
async def update_calendar_event(
    event_id: str,
    payload: CalendarEventUpdateRequest,
    _current_user: CurrentUserDep,
    conn: DbDep,
    ws_manager: WsManagerDep,
) -> CalendarEventResponse:
    existing = conn.execute(
        """
        SELECT id, title, event_date, event_time, category, notes,
               created_by, created_at, updated_at
        FROM calendar_events WHERE id = ?
        """,
        (event_id,),
    ).fetchone()
    if existing is None:
        raise AppError(
            status_code=404,
            code="EVENT_NOT_FOUND",
            message="Compromisso não encontrado.",
        )

    current = dict(existing)
    fields = payload.model_fields_set

    if "title" in fields and payload.title is not None:
        new_title = payload.title.strip()
        if not new_title:
            raise AppError(
                status_code=422,
                code="VALIDATION_ERROR",
                message="O título do compromisso não pode ficar vazio.",
            )
    else:
        new_title = current["title"]

    if "event_date" in fields and payload.event_date is not None:
        new_date = _validate_date(payload.event_date)
    else:
        new_date = current["event_date"]

    if "event_time" in fields:
        new_time = _validate_time(payload.event_time)
    else:
        new_time = current["event_time"]

    if "category" in fields and payload.category is not None:
        new_category = payload.category
    else:
        new_category = current["category"]

    if "notes" in fields:
        new_notes = payload.notes.strip() if payload.notes and payload.notes.strip() else None
    else:
        new_notes = current["notes"]

    conn.execute(
        """
        UPDATE calendar_events
        SET title = ?, event_date = ?, event_time = ?, category = ?, notes = ?
        WHERE id = ?
        """,
        (new_title, new_date, new_time, new_category, new_notes, event_id),
    )
    conn.commit()

    updated = conn.execute(
        """
        SELECT id, title, event_date, event_time, category, notes,
               created_by, created_at, updated_at
        FROM calendar_events WHERE id = ?
        """,
        (event_id,),
    ).fetchone()
    assert updated is not None
    await ws_manager.broadcast(
        event="calendar.updated",
        payload={"event_id": event_id, "month": new_date[:7]},
    )
    return _row_to_event_response(dict(updated))


@router.delete("/calendar/events/{event_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_calendar_event(
    event_id: str,
    _current_user: CurrentUserDep,
    conn: DbDep,
    ws_manager: WsManagerDep,
) -> Response:
    existing = conn.execute(
        "SELECT event_date FROM calendar_events WHERE id = ?",
        (event_id,),
    ).fetchone()
    if existing is None:
        raise AppError(
            status_code=404,
            code="EVENT_NOT_FOUND",
            message="Compromisso não encontrado.",
        )

    conn.execute("DELETE FROM calendar_events WHERE id = ?", (event_id,))
    conn.commit()
    await ws_manager.broadcast(
        event="calendar.updated",
        payload={"event_id": event_id, "month": existing["event_date"][:7]},
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)
