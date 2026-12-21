from __future__ import annotations

import re
from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator

HEX_COLOR_RE = re.compile(r"^#[0-9A-Fa-f]{6}$")


class HealthResponse(BaseModel):
    status: Literal["ok", "degraded"]
    db: Literal["ok", "error"]


class ErrorDetail(BaseModel):
    code: str
    message: str
    details: dict[str, Any] = Field(default_factory=dict)


class ErrorResponse(BaseModel):
    error: ErrorDetail


class UserPublic(BaseModel):
    id: str
    role: Literal["partner_a", "partner_b"]
    username: str
    display_name: str
    accent_color: str
    avatar_url: str | None = None
    status_note: str | None = None
    status_updated_at: str | None = None


class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=64)
    password: str = Field(min_length=1, max_length=256)
    device_name: str | None = Field(default=None, max_length=120)


class RefreshRequest(BaseModel):
    refresh_token: str = Field(min_length=16, max_length=512)


class LogoutRequest(BaseModel):
    refresh_token: str = Field(min_length=16, max_length=512)


class AuthTokenResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: Literal["bearer"] = "bearer"
    expires_in: int
    user: UserPublic


class MeResponse(BaseModel):
    user: UserPublic
    partner: UserPublic | None = None


class CoupleResponse(BaseModel):
    partner_a: UserPublic | None = None
    partner_b: UserPublic | None = None


class MeUpdateRequest(BaseModel):
    display_name: str | None = Field(default=None, min_length=1, max_length=80)
    accent_color: str | None = Field(default=None)
    avatar_upload_id: str | None = Field(default=None)
    status_note: str | None = Field(default=None, max_length=24)

    @field_validator("status_note")
    @classmethod
    def normalize_status_note(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if len(cleaned) > 24:
            raise ValueError("status_note deve ter no máximo 24 caracteres.")
        return cleaned or None

    @field_validator("accent_color")
    @classmethod
    def validate_hex_color(cls, value: str | None) -> str | None:
        if value is not None and not HEX_COLOR_RE.match(value):
            raise ValueError("accent_color deve estar no formato hexadecimal #RRGGBB.")
        return value
