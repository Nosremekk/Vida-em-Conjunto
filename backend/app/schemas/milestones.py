from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

MilestoneKind = Literal["past", "upcoming", "recurring_annual"]


class MilestoneCreateRequest(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    description: str | None = Field(default=None, max_length=500)
    event_date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    kind: MilestoneKind = "past"


class MilestoneUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=160)
    description: str | None = Field(default=None, max_length=500)
    event_date: str | None = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    kind: MilestoneKind | None = None


class MilestoneResponse(BaseModel):
    id: str
    title: str
    description: str | None = None
    event_date: str
    kind: MilestoneKind
    days_count: int
    counter_label: str
    created_by: str
    created_at: str
    updated_at: str
