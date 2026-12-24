from __future__ import annotations

import base64
from typing import Annotated

from fastapi import APIRouter, File, Form, UploadFile, status
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from app.dependencies import CurrentUserDep, DbDep, SettingsDep
from app.errors import AppError
from app.services import audio as audio_service
from app.services.audio import MAX_AUDIO_BYTES, AudioUploadResponse

router = APIRouter(prefix="/api/v1", tags=["audio"])


class Base64AudioUploadRequest(BaseModel):
    data_base64: str = Field(min_length=4)
    mime_type: str | None = None
    duration_sec: float | None = 0.0


@router.post("/audio", response_model=AudioUploadResponse, status_code=status.HTTP_201_CREATED)
async def upload_audio(
    current_user: CurrentUserDep,
    conn: DbDep,
    settings: SettingsDep,
    file: Annotated[UploadFile, File(...)],
    duration_sec: Annotated[float | None, Form()] = None,
) -> AudioUploadResponse:
    raw_bytes = await file.read(MAX_AUDIO_BYTES + 1)
    return audio_service.store_audio_upload(
        conn,
        raw_bytes=raw_bytes,
        mime_type=file.content_type,
        duration_sec=duration_sec,
        uploaded_by=current_user["id"],
        settings=settings,
        filename=file.filename,
    )


@router.post(
    "/audio/base64",
    response_model=AudioUploadResponse,
    status_code=status.HTTP_201_CREATED,
)
def upload_audio_base64(
    payload: Base64AudioUploadRequest,
    current_user: CurrentUserDep,
    conn: DbDep,
    settings: SettingsDep,
) -> AudioUploadResponse:
    raw_b64 = payload.data_base64.strip()
    inferred_mime = payload.mime_type
    if "," in raw_b64 and raw_b64.startswith("data:"):
        header, raw_b64 = raw_b64.split(",", 1)
        if not inferred_mime:
            inferred_mime = header[5:].split(";", 1)[0].strip() or None
    if not inferred_mime:
        inferred_mime = "audio/webm"
    try:
        raw_bytes = base64.b64decode(raw_b64, validate=True)
    except ValueError as exc:
        raise AppError(
            status_code=400,
            code="INVALID_AUDIO",
            message="Conteúdo base64 de áudio inválido.",
        ) from exc
    return audio_service.store_audio_upload(
        conn,
        raw_bytes=raw_bytes,
        mime_type=inferred_mime,
        duration_sec=payload.duration_sec,
        uploaded_by=current_user["id"],
        settings=settings,
    )


@router.get("/audio/{audio_id}")
def get_audio(
    audio_id: str,
    _current_user: CurrentUserDep,
    conn: DbDep,
    settings: SettingsDep,
) -> FileResponse:
    file_path, mime_type = audio_service.resolve_audio_file(
        conn,
        audio_id=audio_id,
        settings=settings,
    )
    return FileResponse(path=file_path, media_type=mime_type)
