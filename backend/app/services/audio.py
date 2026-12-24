from __future__ import annotations

import hashlib
import math
import sqlite3
import uuid
from pathlib import Path
from typing import Any

from pydantic import BaseModel

from app.config import Settings
from app.db import utc_now_iso
from app.errors import AppError

MAX_AUDIO_BYTES = 6 * 1024 * 1024  # 6 MB
MAX_AUDIO_DURATION_SEC = 65.0

ALLOWED_AUDIO_MIME_EXT: dict[str, str] = {
    "audio/webm": "webm",
    "audio/mp4": "mp4",
    "audio/m4a": "m4a",
    "audio/x-m4a": "m4a",
    "audio/mpeg": "mp3",
    "audio/ogg": "ogg",
    "audio/wav": "wav",
    "audio/aac": "aac",
}

EXT_TO_AUDIO_MIME: dict[str, str] = {
    ".webm": "audio/webm",
    ".mp4": "audio/mp4",
    ".m4a": "audio/m4a",
    ".mp3": "audio/mpeg",
    ".ogg": "audio/ogg",
    ".wav": "audio/wav",
    ".aac": "audio/aac",
}


class AudioUploadResponse(BaseModel):
    id: str
    mime_type: str
    duration_sec: float
    size_bytes: int
    url: str


def normalize_audio_mime(mime_type: str | None, filename: str | None = None) -> str:
    raw = (mime_type or "").split(";", 1)[0].strip().lower()
    if raw in ALLOWED_AUDIO_MIME_EXT:
        return raw
    if filename:
        suffix = Path(filename).suffix.lower()
        inferred = EXT_TO_AUDIO_MIME.get(suffix)
        if inferred:
            return inferred
    raise AppError(
        status_code=415,
        code="UNSUPPORTED_AUDIO_TYPE",
        message="Formato de áudio não suportado. Use webm, mp4, m4a, mp3, ogg, wav ou aac.",
    )


def validate_duration(duration_sec: float | None) -> float:
    if duration_sec is None:
        return 0.0
    if math.isnan(duration_sec) or math.isinf(duration_sec) or duration_sec < 0:
        raise AppError(
            status_code=422,
            code="INVALID_AUDIO_DURATION",
            message="Duração de áudio inválida.",
        )
    if duration_sec > MAX_AUDIO_DURATION_SEC:
        raise AppError(
            status_code=422,
            code="AUDIO_TOO_LONG",
            message="A nota de voz deve ter no máximo 60 segundos.",
        )
    return round(float(duration_sec), 2)


def to_audio_response(row: dict[str, Any]) -> AudioUploadResponse:
    audio_id = str(row["id"])
    return AudioUploadResponse(
        id=audio_id,
        mime_type=str(row["mime_type"]),
        duration_sec=float(row["duration_sec"]),
        size_bytes=int(row["size_bytes"]),
        url=f"/api/v1/audio/{audio_id}",
    )


def get_audio_by_id(conn: sqlite3.Connection, audio_id: str) -> dict[str, Any] | None:
    row = conn.execute(
        """
        SELECT id, uploaded_by, storage_path, mime_type, duration_sec,
               size_bytes, sha256, created_at
        FROM audio_uploads
        WHERE id = ?
        """,
        (audio_id,),
    ).fetchone()
    return dict(row) if row else None


def is_audio_locked_by_capsule(conn: sqlite3.Connection, audio_id: str, now_iso: str) -> bool:
    row = conn.execute(
        """
        SELECT 1
        FROM time_capsules
        WHERE audio_upload_id = ?
          AND release_at > ?
        LIMIT 1
        """,
        (audio_id, now_iso),
    ).fetchone()
    return row is not None


def store_audio_upload(
    conn: sqlite3.Connection,
    *,
    raw_bytes: bytes,
    mime_type: str | None,
    duration_sec: float | None,
    uploaded_by: str,
    settings: Settings,
    filename: str | None = None,
) -> AudioUploadResponse:
    if not raw_bytes:
        raise AppError(
            status_code=400,
            code="EMPTY_FILE",
            message="Arquivo de áudio vazio.",
        )
    if len(raw_bytes) > MAX_AUDIO_BYTES:
        raise AppError(
            status_code=413,
            code="FILE_TOO_LARGE",
            message="Arquivo de áudio excede o limite máximo de 6 MB.",
        )

    clean_mime = normalize_audio_mime(mime_type, filename=filename)
    clean_duration = validate_duration(duration_sec)
    ext = ALLOWED_AUDIO_MIME_EXT[clean_mime]

    audio_id = str(uuid.uuid4())
    rel_path = f"audio/{audio_id}.{ext}"
    target_dir = settings.uploads_dir / "audio"
    target_dir.mkdir(parents=True, exist_ok=True)
    file_path = settings.uploads_dir / rel_path
    file_path.write_bytes(raw_bytes)

    digest = hashlib.sha256(raw_bytes).hexdigest()
    conn.execute(
        """
        INSERT INTO audio_uploads (
            id, uploaded_by, storage_path, mime_type, duration_sec, size_bytes, sha256
        )
        VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        (
            audio_id,
            uploaded_by,
            rel_path,
            clean_mime,
            clean_duration,
            len(raw_bytes),
            digest,
        ),
    )
    conn.commit()
    created = get_audio_by_id(conn, audio_id)
    assert created is not None
    return to_audio_response(created)


def resolve_audio_file(
    conn: sqlite3.Connection,
    *,
    audio_id: str,
    settings: Settings,
) -> tuple[Path, str]:
    row = get_audio_by_id(conn, audio_id)
    if row is None:
        raise AppError(
            status_code=404,
            code="AUDIO_NOT_FOUND",
            message="Áudio não encontrado.",
        )

    if is_audio_locked_by_capsule(conn, audio_id, utc_now_iso()):
        raise AppError(
            status_code=403,
            code="CAPSULE_LOCKED",
            message="Este áudio pertence a uma cápsula do tempo ainda lacrada.",
        )

    rel_path = str(row["storage_path"])
    base_dir = settings.uploads_dir.resolve()
    file_path = (base_dir / rel_path).resolve()
    if not file_path.is_relative_to(base_dir) or not file_path.is_file():
        raise AppError(
            status_code=404,
            code="AUDIO_FILE_MISSING",
            message="Arquivo de áudio não encontrado no armazenamento.",
        )
    return file_path, str(row["mime_type"])
