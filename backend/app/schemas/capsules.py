from __future__ import annotations

from typing import Any, Literal

from pydantic import AliasChoices, BaseModel, Field

CapsuleKind = Literal["message", "photo", "collection_snapshot"]
PartnerRole = Literal["partner_a", "partner_b"]


class CapsuleCreateRequest(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    teaser: str | None = Field(default=None, max_length=400)
    kind: CapsuleKind = "message"
    release_at: str = Field(
        min_length=10,
        max_length=40,
        validation_alias=AliasChoices("release_at", "unlock_at", "liberar_em"),
    )
    payload_text: str | None = Field(default=None, max_length=20000)
    payload_json: dict[str, Any] | list[Any] | None = None
    photo_upload_id: str | None = None
    audio_upload_id: str | None = None
    collection_id: str | None = None


class CapsuleResponse(BaseModel):
    id: str
    author_id: str
    author_role: PartnerRole
    author_display_name: str
    author_accent_color: str
    title: str
    teaser: str | None = None
    kind: CapsuleKind
    release_at: str
    collection_id: str | None = None
    is_unlocked: bool
    seconds_remaining: int
    opened_at: str | None = None
    payload_text: str | None = None
    payload_json: dict[str, Any] | list[Any] | None = None
    photo_url: str | None = None
    photo_thumb_url: str | None = None
    audio_upload_id: str | None = None
    audio_url: str | None = None
    audio_duration_sec: float | None = None
    created_at: str
    updated_at: str
