from __future__ import annotations

import hashlib
import io
import sqlite3
import uuid
from pathlib import Path
from typing import Any

from PIL import Image, ImageOps, UnidentifiedImageError

from app.config import Settings
from app.db import utc_now_iso
from app.errors import AppError
from app.repositories import uploads as uploads_repo
from app.schemas.uploads import UploadKind, UploadResponse

MAX_MAIN_WIDTH = 1600
MAX_THUMB_WIDTH = 480
KIND_SUBDIRS: dict[UploadKind, str] = {
    "avatar": "avatars",
    "cover": "covers",
    "post": "posts",
    "capsule": "capsules",
}


def to_upload_response(row: dict[str, Any]) -> UploadResponse:
    upload_id = row["id"]
    thumb_url = f"/api/v1/uploads/{upload_id}?thumb=true" if row.get("thumb_path") else None
    return UploadResponse(
        id=upload_id,
        kind=row["kind"],
        mime_type=row["mime_type"],
        width=row["width"],
        height=row["height"],
        size_bytes=row["size_bytes"],
        url=f"/api/v1/uploads/{upload_id}",
        thumb_url=thumb_url,
    )


def _resize_max_width(image: Image.Image, max_width: int) -> Image.Image:
    if image.width <= max_width:
        return image.copy()
    ratio = max_width / float(image.width)
    new_height = max(1, int(round(image.height * ratio)))
    return image.resize((max_width, new_height), Image.Resampling.LANCZOS)


def _extract_exif_date(img: Image.Image) -> str | None:
    try:
        exif = img.getexif()
        if not exif:
            return None
        # 36867 = DateTimeOriginal, 306 = DateTime
        raw = exif.get(36867) or exif.get(306)
        if not raw:
            sub = exif.get_ifd(0x8769)
            if isinstance(sub, dict):
                raw = sub.get(36867) or sub.get(36868)
        if isinstance(raw, str) and len(raw) >= 10:
            date_part = raw[:10].replace(":", "-")
            if len(date_part) == 10 and date_part[4] == "-" and date_part[7] == "-":
                return date_part
    except Exception:
        return None
    return None


def _prepare_clean_image(raw_bytes: bytes) -> tuple[Image.Image, str | None]:
    try:
        with Image.open(io.BytesIO(raw_bytes)) as probe:
            probe.verify()
        with Image.open(io.BytesIO(raw_bytes)) as img:
            exif_date = _extract_exif_date(img)
            transposed = ImageOps.exif_transpose(img)
            if transposed.mode in ("RGBA", "LA") or (
                transposed.mode == "P" and "transparency" in transposed.info
            ):
                clean = transposed.convert("RGBA")
            else:
                clean = transposed.convert("RGB")
            # Criar cópia limpa sem dicionário de info/EXIF herdado
            stripped = Image.new(clean.mode, clean.size)
            stripped.paste(clean)
            return stripped, exif_date
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError, ValueError) as exc:
        raise AppError(
            status_code=400,
            code="INVALID_IMAGE",
            message="Arquivo enviado não é uma imagem válida.",
        ) from exc


def process_and_store_upload(
    conn: sqlite3.Connection,
    *,
    raw_bytes: bytes,
    kind: UploadKind,
    uploaded_by: str,
    settings: Settings,
) -> UploadResponse:
    max_bytes = settings.max_upload_mb * 1024 * 1024
    if not raw_bytes:
        raise AppError(
            status_code=400,
            code="EMPTY_FILE",
            message="Arquivo vazio.",
        )
    if len(raw_bytes) > max_bytes:
        raise AppError(
            status_code=413,
            code="FILE_TOO_LARGE",
            message=f"Arquivo excede o limite máximo de {settings.max_upload_mb} MB.",
        )

    clean_img, exif_date = _prepare_clean_image(raw_bytes)
    main_img = _resize_max_width(clean_img, MAX_MAIN_WIDTH)
    thumb_img = _resize_max_width(main_img, MAX_THUMB_WIDTH)

    upload_id = str(uuid.uuid4())
    subdir = KIND_SUBDIRS[kind]
    rel_main = f"{subdir}/{upload_id}.webp"
    rel_thumb = f"{subdir}/{upload_id}_thumb.webp"

    target_dir = settings.uploads_dir / subdir
    target_dir.mkdir(parents=True, exist_ok=True)
    main_path = settings.uploads_dir / rel_main
    thumb_path = settings.uploads_dir / rel_thumb

    main_buf = io.BytesIO()
    main_img.save(main_buf, format="WEBP", quality=85, method=4)
    main_bytes = main_buf.getvalue()
    main_path.write_bytes(main_bytes)

    thumb_buf = io.BytesIO()
    thumb_img.save(thumb_buf, format="WEBP", quality=80, method=4)
    thumb_path.write_bytes(thumb_buf.getvalue())

    digest = hashlib.sha256(main_bytes).hexdigest()
    row = uploads_repo.create_upload(
        conn,
        upload_id=upload_id,
        uploaded_by=uploaded_by,
        kind=kind,
        storage_path=rel_main,
        thumb_path=rel_thumb,
        mime_type="image/webp",
        width=main_img.width,
        height=main_img.height,
        size_bytes=len(main_bytes),
        sha256=digest,
    )
    resp = to_upload_response(row)
    resp.exif_date = exif_date
    return resp


def resolve_upload_file(
    conn: sqlite3.Connection,
    *,
    upload_id: str,
    thumb: bool,
    settings: Settings,
) -> tuple[Path, str]:
    row = uploads_repo.get_by_id(conn, upload_id)
    if row is None:
        raise AppError(
            status_code=404,
            code="UPLOAD_NOT_FOUND",
            message="Arquivo não encontrado.",
        )

    if uploads_repo.is_locked_by_capsule(conn, upload_id, utc_now_iso()):
        raise AppError(
            status_code=403,
            code="CAPSULE_LOCKED",
            message="Esta mídia pertence a uma cápsula do tempo ainda lacrada.",
        )

    rel_path = row["thumb_path"] if (thumb and row["thumb_path"]) else row["storage_path"]
    base_dir = settings.uploads_dir.resolve()
    file_path = (base_dir / rel_path).resolve()
    if not file_path.is_relative_to(base_dir) or not file_path.is_file():
        raise AppError(
            status_code=404,
            code="UPLOAD_FILE_MISSING",
            message="Arquivo físico não encontrado no armazenamento.",
        )
    return file_path, row["mime_type"]


def delete_upload(
    conn: sqlite3.Connection,
    *,
    upload_id: str,
    requester_id: str,
    settings: Settings,
) -> None:
    row = uploads_repo.get_by_id(conn, upload_id)
    if row is None:
        raise AppError(
            status_code=404,
            code="UPLOAD_NOT_FOUND",
            message="Arquivo não encontrado.",
        )

    if row["uploaded_by"] is not None and row["uploaded_by"] != requester_id:
        raise AppError(
            status_code=403,
            code="FORBIDDEN_UPLOAD_DELETE",
            message="Apenas quem enviou o arquivo pode removê-lo.",
        )

    if uploads_repo.is_referenced(conn, upload_id):
        raise AppError(
            status_code=409,
            code="UPLOAD_IN_USE",
            message="Arquivo ainda está referenciado por outro registro.",
        )

    uploads_repo.delete_by_id(conn, upload_id)
    for rel in (row["storage_path"], row["thumb_path"]):
        if not rel:
            continue
        file_path = settings.uploads_dir / rel
        if file_path.is_file():
            file_path.unlink(missing_ok=True)
