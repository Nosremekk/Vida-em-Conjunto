from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, File, Form, Response, UploadFile, status
from fastapi.responses import FileResponse

from app.dependencies import CurrentUserDep, DbDep, SettingsDep
from app.schemas.uploads import UploadKind, UploadResponse
from app.services import uploads as uploads_service

router = APIRouter(prefix="/api/v1", tags=["uploads"])


@router.post("/uploads", response_model=UploadResponse, status_code=status.HTTP_201_CREATED)
async def upload_image(
    current_user: CurrentUserDep,
    conn: DbDep,
    settings: SettingsDep,
    file: Annotated[UploadFile, File(...)],
    kind: Annotated[UploadKind, Form(...)],
) -> UploadResponse:
    raw_bytes = await file.read()
    return uploads_service.process_and_store_upload(
        conn,
        raw_bytes=raw_bytes,
        kind=kind,
        uploaded_by=current_user["id"],
        settings=settings,
    )


@router.get("/uploads/{upload_id}")
def get_upload(
    upload_id: str,
    _current_user: CurrentUserDep,
    conn: DbDep,
    settings: SettingsDep,
    thumb: bool = False,
) -> FileResponse:
    file_path, mime_type = uploads_service.resolve_upload_file(
        conn,
        upload_id=upload_id,
        thumb=thumb,
        settings=settings,
    )
    return FileResponse(path=file_path, media_type=mime_type)


@router.delete("/uploads/{upload_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_upload(
    upload_id: str,
    current_user: CurrentUserDep,
    conn: DbDep,
    settings: SettingsDep,
) -> Response:
    uploads_service.delete_upload(
        conn,
        upload_id=upload_id,
        requester_id=current_user["id"],
        settings=settings,
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)
