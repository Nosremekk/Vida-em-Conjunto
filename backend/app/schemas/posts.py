from __future__ import annotations

from typing import Literal

from pydantic import AliasChoices, BaseModel, Field

PostKind = Literal["diary", "note"]
PartnerRole = Literal["partner_a", "partner_b"]
WidgetSlot = Literal["latest_any", "latest_partner_a", "latest_partner_b"]
DevicePlatform = Literal["android", "ios", "web"]


class PostCreateRequest(BaseModel):
    kind: PostKind = "diary"
    body: str = Field(min_length=1, max_length=10000)
    photo_upload_id: str | None = None
    send_to_widget: bool = Field(
        default=False,
        validation_alias=AliasChoices("send_to_widget", "enviar_para_widget"),
    )
    taken_at: str | None = Field(default=None, max_length=40)


class PostUpdateRequest(BaseModel):
    body: str | None = Field(default=None, min_length=1, max_length=10000)
    photo_upload_id: str | None = None
    send_to_widget: bool | None = Field(
        default=None,
        validation_alias=AliasChoices("send_to_widget", "enviar_para_widget"),
    )
    taken_at: str | None = Field(default=None, max_length=40)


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
    send_to_widget: bool
    taken_at: str | None = None
    comments_count: int = 0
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
