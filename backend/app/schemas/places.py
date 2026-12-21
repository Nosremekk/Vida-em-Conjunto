from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

PlaceCategory = Literal["restaurante", "cafe", "parque", "viagem", "outro"]
PlaceStatus = Literal["quero_ir", "fomos"]


class PlaceCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    category: PlaceCategory = "restaurante"
    location_text: str | None = Field(default=None, max_length=240)
    status: PlaceStatus = "quero_ir"
    visit_date: str | None = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    photo_upload_id: str | None = None
    rating_a: float | None = Field(default=None, ge=0.0, le=10.0)
    rating_b: float | None = Field(default=None, ge=0.0, le=10.0)
    notes_a: str | None = Field(default=None, max_length=3000)
    notes_b: str | None = Field(default=None, max_length=3000)


class PlaceUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=160)
    category: PlaceCategory | None = None
    location_text: str | None = Field(default=None, max_length=240)
    status: PlaceStatus | None = None
    visit_date: str | None = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    photo_upload_id: str | None = None
    rating_a: float | None = Field(default=None, ge=0.0, le=10.0)
    rating_b: float | None = Field(default=None, ge=0.0, le=10.0)
    notes_a: str | None = Field(default=None, max_length=3000)
    notes_b: str | None = Field(default=None, max_length=3000)


class PlaceResponse(BaseModel):
    id: str
    name: str
    category: PlaceCategory
    location_text: str | None = None
    status: PlaceStatus
    visit_date: str | None = None
    photo_upload_id: str | None = None
    photo_url: str | None = None
    photo_thumb_url: str | None = None
    rating_a: float | None = None
    rating_b: float | None = None
    rating_avg: float | None = None
    notes_a: str | None = None
    notes_b: str | None = None
    created_by: str
    created_at: str
    updated_at: str
