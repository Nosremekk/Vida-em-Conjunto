from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

CollectionKind = Literal[
    "movie",
    "series",
    "book",
    "album",
    "music",
    "place",
    "quote",
    "joke",
    "custom",
]

CollectionSort = Literal[
    "updated_desc",
    "rating_avg_desc",
    "consumed_desc",
    "title_asc",
    "planned_asc",
]

ItemStatus = Literal["planejado", "em_andamento", "concluido"]
PlannerStatus = Literal["planejado", "em_andamento"]
HistoryAction = Literal["created", "updated", "rated", "status_changed", "reviewed"]


class CollectionStatusCounts(BaseModel):
    planejado: int = 0
    em_andamento: int = 0
    concluido: int = 0
    total: int = 0


class CollectionCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    slug: str | None = Field(default=None, min_length=1, max_length=100, pattern=r"^[a-z0-9-]+$")
    description: str | None = Field(default=None, max_length=500)
    kind: CollectionKind = "custom"
    icon_name: str = Field(default="book-open", min_length=1, max_length=50)
    default_sort: CollectionSort = "updated_desc"
    metadata_schema: dict[str, Any] = Field(default_factory=dict)


class CollectionUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    slug: str | None = Field(default=None, min_length=1, max_length=100, pattern=r"^[a-z0-9-]+$")
    description: str | None = Field(default=None, max_length=500)
    kind: CollectionKind | None = None
    icon_name: str | None = Field(default=None, min_length=1, max_length=50)
    default_sort: CollectionSort | None = None
    metadata_schema: dict[str, Any] | None = None
    is_archived: bool | None = None


class CollectionResponse(BaseModel):
    id: str
    slug: str
    name: str
    description: str | None = None
    kind: CollectionKind
    icon_name: str
    default_sort: CollectionSort
    metadata_schema: dict[str, Any]
    is_archived: bool
    created_by: str
    created_at: str
    updated_at: str
    counts: CollectionStatusCounts | None = None


class CollectionItemCreateRequest(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    subtitle: str | None = Field(default=None, max_length=200)
    status: ItemStatus = "planejado"
    metadata: dict[str, Any] = Field(default_factory=dict)
    cover_upload_id: str | None = None
    rating_a: float | None = Field(default=None, ge=0.0, le=10.0)
    rating_b: float | None = Field(default=None, ge=0.0, le=10.0)
    review_a: str | None = Field(default=None, max_length=5000)
    review_b: str | None = Field(default=None, max_length=5000)
    planned_for: str | None = Field(default=None, max_length=32)
    consumed_at: str | None = Field(default=None, max_length=32)


class CollectionItemUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    subtitle: str | None = Field(default=None, max_length=200)
    status: ItemStatus | None = None
    metadata: dict[str, Any] | None = None
    cover_upload_id: str | None = None
    rating_a: float | None = Field(default=None, ge=0.0, le=10.0)
    rating_b: float | None = Field(default=None, ge=0.0, le=10.0)
    review_a: str | None = Field(default=None, max_length=5000)
    review_b: str | None = Field(default=None, max_length=5000)
    planned_for: str | None = Field(default=None, max_length=32)
    consumed_at: str | None = Field(default=None, max_length=32)
    is_favorite: bool | None = None


class CollectionItemResponse(BaseModel):
    id: str
    collection_id: str
    collection_name: str | None = None
    collection_kind: CollectionKind | None = None
    title: str
    subtitle: str | None = None
    status: ItemStatus
    metadata: dict[str, Any]
    cover_upload_id: str | None = None
    cover_url: str | None = None
    cover_thumb_url: str | None = None
    rating_a: float | None = None
    rating_b: float | None = None
    rating_avg: float | None = None
    rating_diff: float | None = None
    review_a: str | None = None
    review_b: str | None = None
    planned_for: str | None = None
    consumed_at: str | None = None
    is_favorite: bool = False
    created_by: str
    updated_by: str
    created_at: str
    updated_at: str


class PaginatedItemsResponse(BaseModel):
    items: list[CollectionItemResponse]
    total: int
    limit: int
    offset: int


class ItemHistoryEntry(BaseModel):
    id: int
    item_id: str
    changed_by: str
    action: HistoryAction
    diff: dict[str, Any]
    created_at: str
