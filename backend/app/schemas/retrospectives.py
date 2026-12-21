from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.collections import CollectionKind

RetrospectivePeriod = Literal["weekly", "monthly", "semiannual", "annual", "custom"]


class DateRangeResponse(BaseModel):
    start: str
    end: str


class RetrospectiveItemSummary(BaseModel):
    id: str
    collection_id: str
    collection_name: str
    collection_kind: CollectionKind
    title: str
    subtitle: str | None = None
    rating_a: float | None = None
    rating_b: float | None = None
    rating_avg: float | None = None
    rating_diff: float | None = None
    consumed_at: str | None = None


class RetrospectiveSummary(BaseModel):
    items_completed: int
    posts_diary: int
    notes_sent: int
    photos_shared: int
    capsules_created: int
    capsules_opened: int
    avg_rating_couple: float | None = None


class CollectionRetrospective(BaseModel):
    collection_id: str
    collection_name: str
    kind: CollectionKind
    completed_count: int
    avg_rating: float | None = None
    top_items: list[RetrospectiveItemSummary] = Field(default_factory=list)


class RetrospectivePhotoSummary(BaseModel):
    id: str
    upload_id: str
    url: str
    thumb_url: str
    caption: str | None = None
    taken_date: str
    place_name: str | None = None


class RetrospectiveMilestoneSummary(BaseModel):
    id: str
    title: str
    event_date: str
    kind: str
    description: str | None = None


class RetrospectiveTimelineWeek(BaseModel):
    week_start: str
    week_end: str
    posts_count: int = 0
    photos_count: int = 0
    items_count: int = 0
    milestones_count: int = 0


class RetrospectiveResponse(BaseModel):
    period: RetrospectivePeriod
    range: DateRangeResponse
    summary: RetrospectiveSummary
    top_rated: list[RetrospectiveItemSummary] = Field(default_factory=list)
    biggest_divergences: list[RetrospectiveItemSummary] = Field(default_factory=list)
    by_collection: list[CollectionRetrospective] = Field(default_factory=list)
    photos: list[RetrospectivePhotoSummary] = Field(default_factory=list)
    milestones: list[RetrospectiveMilestoneSummary] = Field(default_factory=list)
    timeline: list[RetrospectiveTimelineWeek] = Field(default_factory=list)
