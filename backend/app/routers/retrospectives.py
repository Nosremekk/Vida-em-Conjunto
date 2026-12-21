from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Query

from app.dependencies import CurrentUserDep, DbDep
from app.schemas.retrospectives import RetrospectivePeriod, RetrospectiveResponse
from app.services import retrospectives as retro_service

router = APIRouter(prefix="/api/v1", tags=["retrospectives"])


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
