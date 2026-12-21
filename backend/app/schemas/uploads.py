from __future__ import annotations

from typing import Literal

from pydantic import BaseModel

UploadKind = Literal["avatar", "cover", "post", "capsule"]


class UploadResponse(BaseModel):
    id: str
    kind: UploadKind
    mime_type: str
    width: int
    height: int
    size_bytes: int
    url: str
    thumb_url: str | None = None
    exif_date: str | None = None
