from __future__ import annotations

from typing import Literal

from pydantic import AliasChoices, BaseModel, Field, model_validator

PostKind = Literal["diary", "note"]
PartnerRole = Literal["partner_a", "partner_b"]
WidgetSlot = Literal["latest_any", "latest_partner_a", "latest_partner_b"]
DevicePlatform = Literal["android", "ios", "web"]
ReactionKind = Literal["heart", "bookmark", "quote"]


class PostReactionToggleRequest(BaseModel):
    kind: ReactionKind


class PostReactionSummary(BaseModel):
    kind: ReactionKind
    count: int
    reacted_by_me: bool
    user_ids: list[str]


class PostCreateRequest(BaseModel):
    kind: PostKind = "diary"
    body: str = Field(default="", max_length=10000)
    photo_upload_id: str | None = None
    audio_upload_id: str | None = None
    send_to_widget: bool = Field(
        default=False,
        validation_alias=AliasChoices("send_to_widget", "enviar_para_widget"),
    )
    taken_at: str | None = Field(default=None, max_length=40)

    @model_validator(mode="after")
    def validate_body_or_audio(self) -> PostCreateRequest:
        if not self.body.strip():
            if self.audio_upload_id:
                self.body = "Nota de voz"
            else:
                raise ValueError("Informe o texto do registro ou anexe uma nota de voz.")
        return self


class PostUpdateRequest(BaseModel):
    body: str | None = Field(default=None, min_length=1, max_length=10000)
    photo_upload_id: str | None = None
    send_to_widget: bool | None = Field(
        default=None,
        validation_alias=AliasChoices("send_to_widget", "enviar_para_widget"),
    )
    taken_at: str | None = Field(default=None, max_length=40)
    is_favorite: bool | None = None


class PostCommentCreateRequest(BaseModel):
    body: str = Field(min_length=1, max_length=3000)


class PostCommentResponse(BaseModel):
    id: str
    post_id: str
    author_id: str
    author_role: PartnerRole
    author_display_name: str
    author_accent_color: str
    author_avatar_url: str | None = None
    body: str
    created_at: str
    updated_at: str


class PostResponse(BaseModel):
    id: str
    author_id: str
    author_role: PartnerRole
    author_display_name: str
    author_accent_color: str
    author_avatar_url: str | None = None
    kind: PostKind
    body: str
    photo_upload_id: str | None = None
    photo_url: str | None = None
    photo_thumb_url: str | None = None
    audio_upload_id: str | None = None
    audio_url: str | None = None
    audio_duration_sec: float | None = None
    send_to_widget: bool
    is_favorite: bool = False
    taken_at: str | None = None
    comments_count: int = 0
    reactions: list[PostReactionSummary] = Field(default_factory=list)
    created_at: str
    updated_at: str


class PostDetailResponse(PostResponse):
    comments: list[PostCommentResponse] = Field(default_factory=list)


class PaginatedPostsResponse(BaseModel):
    items: list[PostResponse]
    total: int
    limit: int
    offset: int


class WidgetPostSummary(BaseModel):
    id: str
    kind: PostKind
    body: str
    author_role: PartnerRole
    author_display_name: str
    author_accent_color: str
    author_avatar_url: str | None = None
    photo_thumb_url: str | None = None
    created_at: str


class WidgetLatestResponse(BaseModel):
    slot: WidgetSlot
    updated_at: str | None = None
    post: WidgetPostSummary | None = None


class PushTokenCreateRequest(BaseModel):
    platform: DevicePlatform
    push_token: str = Field(min_length=8, max_length=512)
    device_name: str | None = Field(default=None, max_length=120)


class PushTokenResponse(BaseModel):
    id: str
    user_id: str
    platform: DevicePlatform
    push_token: str
    device_name: str | None = None
    is_active: bool
    created_at: str
    updated_at: str
