from __future__ import annotations

from typing import Annotated, Literal

from fastapi import APIRouter, Query
from pydantic import BaseModel, Field

from app.dependencies import CurrentUserDep, DbDep
from app.routers.tags import normalize_tag

router = APIRouter(prefix="/api/v1", tags=["search"])

SearchResultType = Literal["post", "photo", "item", "place", "milestone"]


class SearchHit(BaseModel):
    id: str
    type: SearchResultType
    title: str
    snippet: str | None = None
    date: str | None = None


class SearchGroups(BaseModel):
    posts: list[SearchHit] = Field(default_factory=list)
    photos: list[SearchHit] = Field(default_factory=list)
    items: list[SearchHit] = Field(default_factory=list)
    places: list[SearchHit] = Field(default_factory=list)
    milestones: list[SearchHit] = Field(default_factory=list)


class GlobalSearchResponse(BaseModel):
    query: str
    tag: str | None = None
    total: int
    results: SearchGroups


@router.get("/search", response_model=GlobalSearchResponse)
def global_search(
    _current_user: CurrentUserDep,
    conn: DbDep,
    q: Annotated[str | None, Query(max_length=120)] = None,
    tag: Annotated[str | None, Query(max_length=64)] = None,
    limit: Annotated[int, Query(ge=1, le=25)] = 8,
) -> GlobalSearchResponse:
    term = (q or "").strip()
    raw_tag = (tag or "").strip()
    normalized_tag = normalize_tag(raw_tag) if raw_tag else None

    if not term and not normalized_tag:
        empty = SearchGroups(posts=[], photos=[], items=[], places=[], milestones=[])
        return GlobalSearchResponse(query="", tag=None, total=0, results=empty)

    like = f"%{term}%"

    # Posts
    if normalized_tag:
        if term:
            post_rows = conn.execute(
                """
                SELECT p.id, p.kind, p.body, COALESCE(p.taken_at, p.created_at) AS ref_date,
                       u.display_name AS author_name
                FROM posts p
                JOIN users u ON u.id = p.author_id
                JOIN entity_tags et
                  ON et.entity_type = 'post' AND et.entity_id = p.id AND et.tag = ?
                WHERE p.body LIKE ?
                ORDER BY ref_date DESC
                LIMIT ?
                """,
                (normalized_tag, like, limit),
            ).fetchall()
        else:
            post_rows = conn.execute(
                """
                SELECT p.id, p.kind, p.body, COALESCE(p.taken_at, p.created_at) AS ref_date,
                       u.display_name AS author_name
                FROM posts p
                JOIN users u ON u.id = p.author_id
                JOIN entity_tags et
                  ON et.entity_type = 'post' AND et.entity_id = p.id AND et.tag = ?
                ORDER BY ref_date DESC
                LIMIT ?
                """,
                (normalized_tag, limit),
            ).fetchall()
    else:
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

    # Photos
    if normalized_tag:
        if term:
            photo_rows = conn.execute(
                """
                SELECT ph.id, ph.caption, ph.kind, ph.taken_date, ph.created_at,
                       pl.name AS place_name
                FROM photos ph
                LEFT JOIN places pl ON pl.id = ph.place_id
                JOIN entity_tags et
                  ON et.entity_type = 'photo' AND et.entity_id = ph.id AND et.tag = ?
                WHERE COALESCE(ph.caption, '') LIKE ? OR COALESCE(pl.name, '') LIKE ?
                ORDER BY ph.taken_date DESC, ph.created_at DESC
                LIMIT ?
                """,
                (normalized_tag, like, like, limit),
            ).fetchall()
        else:
            photo_rows = conn.execute(
                """
                SELECT ph.id, ph.caption, ph.kind, ph.taken_date, ph.created_at,
                       pl.name AS place_name
                FROM photos ph
                LEFT JOIN places pl ON pl.id = ph.place_id
                JOIN entity_tags et
                  ON et.entity_type = 'photo' AND et.entity_id = ph.id AND et.tag = ?
                ORDER BY ph.taken_date DESC, ph.created_at DESC
                LIMIT ?
                """,
                (normalized_tag, limit),
            ).fetchall()
    else:
        photo_rows = conn.execute(
            """
            SELECT ph.id, ph.caption, ph.kind, ph.taken_date, ph.created_at,
                   pl.name AS place_name
            FROM photos ph
            LEFT JOIN places pl ON pl.id = ph.place_id
            WHERE COALESCE(ph.caption, '') LIKE ? OR COALESCE(pl.name, '') LIKE ?
            ORDER BY ph.taken_date DESC, ph.created_at DESC
            LIMIT ?
            """,
            (like, like, limit),
        ).fetchall()

    photos = [
        SearchHit(
            id=r["id"],
            type="photo",
            title=(
                str(r["caption"])[:60]
                if r["caption"]
                else ("Rabisco" if r["kind"] == "sketch" else "Foto")
            ),
            snippet=(
                str(r["place_name"])
                if r["place_name"]
                else ("Rabisco do álbum" if r["kind"] == "sketch" else "Foto do álbum")
            ),
            date=r["taken_date"] or r["created_at"],
        )
        for r in photo_rows
    ]

    # Collection items
    if normalized_tag:
        if term:
            item_rows = conn.execute(
                """
                SELECT ci.id, ci.title, ci.subtitle, ci.status, ci.consumed_at, ci.created_at,
                       c.name AS collection_name
                FROM collection_items ci
                JOIN collections c ON c.id = ci.collection_id
                JOIN entity_tags et
                  ON et.entity_type = 'item' AND et.entity_id = ci.id AND et.tag = ?
                WHERE ci.title LIKE ? OR COALESCE(ci.subtitle, '') LIKE ?
                   OR COALESCE(ci.review_a, '') LIKE ? OR COALESCE(ci.review_b, '') LIKE ?
                   OR c.name LIKE ?
                ORDER BY ci.updated_at DESC
                LIMIT ?
                """,
                (normalized_tag, like, like, like, like, like, limit),
            ).fetchall()
        else:
            item_rows = conn.execute(
                """
                SELECT ci.id, ci.title, ci.subtitle, ci.status, ci.consumed_at, ci.created_at,
                       c.name AS collection_name
                FROM collection_items ci
                JOIN collections c ON c.id = ci.collection_id
                JOIN entity_tags et
                  ON et.entity_type = 'item' AND et.entity_id = ci.id AND et.tag = ?
                ORDER BY ci.updated_at DESC
                LIMIT ?
                """,
                (normalized_tag, limit),
            ).fetchall()
    else:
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

    # Places and milestones are only searched when there is a text term
    places: list[SearchHit] = []
    milestones: list[SearchHit] = []
    if term:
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
        photos=photos,
        items=items,
        places=places,
        milestones=milestones,
    )
    total = len(posts) + len(photos) + len(items) + len(places) + len(milestones)
    return GlobalSearchResponse(
        query=term,
        tag=normalized_tag,
        total=total,
        results=groups,
    )
