from __future__ import annotations

from typing import Annotated, Literal

from fastapi import APIRouter, Query
from pydantic import BaseModel

from app.dependencies import CurrentUserDep, DbDep

router = APIRouter(prefix="/api/v1", tags=["search"])

SearchResultType = Literal["post", "item", "place", "milestone"]


class SearchHit(BaseModel):
    id: str
    type: SearchResultType
    title: str
    snippet: str | None = None
    date: str | None = None


class SearchGroups(BaseModel):
    posts: list[SearchHit]
    items: list[SearchHit]
    places: list[SearchHit]
    milestones: list[SearchHit]


class GlobalSearchResponse(BaseModel):
    query: str
    total: int
    results: SearchGroups


@router.get("/search", response_model=GlobalSearchResponse)
def global_search(
    _current_user: CurrentUserDep,
    conn: DbDep,
    q: Annotated[str, Query(min_length=1, max_length=120)],
    limit: Annotated[int, Query(ge=1, le=25)] = 8,
) -> GlobalSearchResponse:
    term = q.strip()
    if not term:
        empty = SearchGroups(posts=[], items=[], places=[], milestones=[])
        return GlobalSearchResponse(query="", total=0, results=empty)

    like = f"%{term}%"

    post_rows = conn.execute(
        """
        SELECT p.id, p.kind, p.body, COALESCE(p.taken_at, p.created_at) AS ref_date,
               u.display_name AS author_name
        FROM posts p
        JOIN users u ON u.id = p.author_id
        WHERE p.body LIKE ?
        ORDER BY ref_date DESC
        LIMIT ?
        """,
        (like, limit),
    ).fetchall()
    posts = [
        SearchHit(
            id=r["id"],
            type="post",
            title=f"{'Recado' if r['kind'] == 'note' else 'Diário'} · {r['author_name']}",
            snippet=str(r["body"])[:120],
            date=r["ref_date"],
        )
        for r in post_rows
    ]

    item_rows = conn.execute(
        """
        SELECT ci.id, ci.title, ci.subtitle, ci.status, ci.consumed_at, ci.created_at,
               c.name AS collection_name
        FROM collection_items ci
        JOIN collections c ON c.id = ci.collection_id
        WHERE ci.title LIKE ? OR COALESCE(ci.subtitle, '') LIKE ?
           OR COALESCE(ci.review_a, '') LIKE ? OR COALESCE(ci.review_b, '') LIKE ?
           OR c.name LIKE ?
        ORDER BY ci.updated_at DESC
        LIMIT ?
        """,
        (like, like, like, like, like, limit),
    ).fetchall()
    items = [
        SearchHit(
            id=r["id"],
            type="item",
            title=r["title"],
            snippet=(
                f"{r['collection_name']} · {r['subtitle']}"
                if r["subtitle"]
                else str(r["collection_name"])
            ),
            date=r["consumed_at"] or r["created_at"],
        )
        for r in item_rows
    ]

    place_rows = conn.execute(
        """
        SELECT id, name, category, location_text, visit_date, created_at
        FROM places
        WHERE name LIKE ? OR COALESCE(location_text, '') LIKE ?
           OR COALESCE(notes_a, '') LIKE ? OR COALESCE(notes_b, '') LIKE ?
        ORDER BY updated_at DESC
        LIMIT ?
        """,
        (like, like, like, like, limit),
    ).fetchall()
    places = [
        SearchHit(
            id=r["id"],
            type="place",
            title=r["name"],
            snippet=r["location_text"] or r["category"],
            date=r["visit_date"] or r["created_at"],
        )
        for r in place_rows
    ]

    milestone_rows = conn.execute(
        """
        SELECT id, title, description, event_date
        FROM milestones
        WHERE title LIKE ? OR COALESCE(description, '') LIKE ?
        ORDER BY event_date DESC
        LIMIT ?
        """,
        (like, like, limit),
    ).fetchall()
    milestones = [
        SearchHit(
            id=r["id"],
            type="milestone",
            title=r["title"],
            snippet=r["description"],
            date=r["event_date"],
        )
        for r in milestone_rows
    ]

    groups = SearchGroups(
        posts=posts,
        items=items,
        places=places,
        milestones=milestones,
    )
    total = len(posts) + len(items) + len(places) + len(milestones)
    return GlobalSearchResponse(query=term, total=total, results=groups)
