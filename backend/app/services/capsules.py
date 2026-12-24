from __future__ import annotations

import json
import sqlite3
from datetime import UTC, datetime
from typing import Any

from app.db import utc_now_iso
from app.errors import AppError
from app.repositories import capsules as capsules_repo
from app.schemas.capsules import CapsuleCreateRequest, CapsuleResponse


def _parse_utc_iso(value: str) -> datetime:
    cleaned = value.strip()
    if cleaned.endswith("Z"):
        cleaned = cleaned[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(cleaned)
    except ValueError as exc:
        raise AppError(
            status_code=422,
            code="INVALID_RELEASE_DATE",
            message="Data release_at inválida. Use formato ISO-8601 UTC.",
        ) from exc
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


def _format_utc_iso(dt: datetime) -> str:
    return dt.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


def _to_capsule_response(row: dict[str, Any], now_utc: datetime) -> CapsuleResponse:
    release_dt = _parse_utc_iso(row["release_at"])
    is_unlocked = bool(row["is_unlocked"])
    seconds_remaining = 0 if is_unlocked else max(0, int((release_dt - now_utc).total_seconds()))

    # Dupla garantia: mesmo que a view já mascare, nunca serializar payload se lacrada
    if is_unlocked:
        payload_text = row.get("payload_text")
        raw_json = row.get("payload_json")
        payload_json = json.loads(raw_json) if raw_json else None
        photo_id = row.get("photo_upload_id")
        photo_url = f"/api/v1/uploads/{photo_id}" if photo_id else None
        photo_thumb_url = f"/api/v1/uploads/{photo_id}?thumb=true" if photo_id else None
        audio_id = row.get("audio_upload_id")
        audio_url = f"/api/v1/audio/{audio_id}" if audio_id else None
        raw_dur = row.get("audio_duration_sec")
        audio_duration_sec = float(raw_dur) if (audio_id and raw_dur is not None) else None
    else:
        payload_text = None
        payload_json = None
        photo_url = None
        photo_thumb_url = None
        audio_id = None
        audio_url = None
        audio_duration_sec = None

    return CapsuleResponse(
        id=row["id"],
        author_id=row["author_id"],
        author_role=row["author_role"],
        author_display_name=row["author_display_name"],
        author_accent_color=row["author_accent_color"],
        title=row["title"],
        teaser=row["teaser"],
        kind=row["kind"],
        release_at=row["release_at"],
        collection_id=row["collection_id"],
        is_unlocked=is_unlocked,
        seconds_remaining=seconds_remaining,
        opened_at=row["opened_at"],
        payload_text=payload_text,
        payload_json=payload_json,
        photo_url=photo_url,
        photo_thumb_url=photo_thumb_url,
        audio_upload_id=audio_id,
        audio_url=audio_url,
        audio_duration_sec=audio_duration_sec,
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


def list_capsules(conn: sqlite3.Connection) -> list[CapsuleResponse]:
    now_utc = datetime.now(UTC)
    rows = capsules_repo.list_public(conn)
    return [_to_capsule_response(r, now_utc) for r in rows]


def get_capsule(conn: sqlite3.Connection, capsule_id: str) -> CapsuleResponse:
    row = capsules_repo.get_public_by_id(conn, capsule_id)
    if row is None:
        raise AppError(status_code=404, code="CAPSULE_NOT_FOUND", message="Cápsula não encontrada.")
    return _to_capsule_response(row, datetime.now(UTC))


def create_capsule(
    conn: sqlite3.Connection,
    *,
    payload: CapsuleCreateRequest,
    current_user: dict[str, Any],
) -> CapsuleResponse:
    now_utc = datetime.now(UTC)
    release_dt = _parse_utc_iso(payload.release_at)
    if release_dt <= now_utc:
        raise AppError(
            status_code=422,
            code="INVALID_RELEASE_DATE",
            message="A data de liberação (release_at) deve estar no futuro.",
        )

    normalized_release = _format_utc_iso(release_dt)
    try:
        row = capsules_repo.create_capsule(
            conn,
            author_id=current_user["id"],
            title=payload.title,
            teaser=payload.teaser,
            kind=payload.kind,
            release_at=normalized_release,
            payload_text=payload.payload_text,
            payload_json=payload.payload_json,
            photo_upload_id=payload.photo_upload_id,
            audio_upload_id=payload.audio_upload_id,
            collection_id=payload.collection_id,
        )
    except sqlite3.IntegrityError as exc:
        raise AppError(
            status_code=422,
            code="INVALID_REFERENCE",
            message="Referência de mídia ou coleção inválida.",
        ) from exc

    return _to_capsule_response(row, datetime.now(UTC))


def open_capsule(conn: sqlite3.Connection, capsule_id: str) -> tuple[CapsuleResponse, bool]:
    row = capsules_repo.get_public_by_id(conn, capsule_id)
    if row is None:
        raise AppError(status_code=404, code="CAPSULE_NOT_FOUND", message="Cápsula não encontrada.")

    if not bool(row["is_unlocked"]):
        raise AppError(
            status_code=403,
            code="CAPSULE_LOCKED",
            message="Esta cápsula ainda está lacrada.",
        )

    newly_opened = row["opened_at"] is None
    if newly_opened:
        row = capsules_repo.mark_opened(conn, capsule_id=capsule_id, opened_at=utc_now_iso())

    return _to_capsule_response(row, datetime.now(UTC)), newly_opened


def delete_capsule(
    conn: sqlite3.Connection,
    *,
    capsule_id: str,
    current_user: dict[str, Any],
) -> None:
    row = capsules_repo.get_public_by_id(conn, capsule_id)
    if row is None:
        raise AppError(status_code=404, code="CAPSULE_NOT_FOUND", message="Cápsula não encontrada.")

    if row["author_id"] != current_user["id"]:
        raise AppError(
            status_code=403,
            code="FORBIDDEN_CAPSULE_DELETE",
            message="Apenas o autor pode remover esta cápsula.",
        )

    capsules_repo.delete_capsule(conn, capsule_id)
