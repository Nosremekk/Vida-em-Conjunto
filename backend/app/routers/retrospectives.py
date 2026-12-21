from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Query
from fastapi.responses import HTMLResponse

from app.dependencies import CurrentUserDep, DbDep
from app.schemas.retrospectives import RetrospectivePeriod, RetrospectiveResponse
from app.services import retrospectives as retro_service
from app.services.year_book import render_year_book_html

router = APIRouter(prefix="/api/v1", tags=["retrospectives"])


@router.get("/retrospectives/year-book/{year}", response_class=HTMLResponse)
def get_year_book(
    year: int,
    _current_user: CurrentUserDep,
    conn: DbDep,
) -> HTMLResponse:
    html_content = render_year_book_html(conn, year)
    return HTMLResponse(content=html_content)


@router.get("/retrospectives", response_model=RetrospectiveResponse)
def get_retrospective(
    _current_user: CurrentUserDep,
    conn: DbDep,
    period: RetrospectivePeriod = "monthly",
    start: str | None = None,
    end: str | None = None,
    from_date: Annotated[str | None, Query(alias="from")] = None,
    to_date: Annotated[str | None, Query(alias="to")] = None,
    ref_date: str | None = None,
    collection_id: str | None = None,
    top_n: Annotated[int, Query(ge=1, le=25)] = 5,
) -> RetrospectiveResponse:
    return retro_service.generate_retrospective(
        conn,
        period=period,
        start=start or from_date,
        end=end or to_date,
        ref_date=ref_date,
        collection_id=collection_id,
        top_n=top_n,
    )
