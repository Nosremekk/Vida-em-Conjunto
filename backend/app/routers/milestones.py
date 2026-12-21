from __future__ import annotations

from fastapi import APIRouter, Response, status

from app.dependencies import CurrentUserDep, DbDep
from app.schemas.milestones import (
    MilestoneCreateRequest,
    MilestoneResponse,
    MilestoneUpdateRequest,
)
from app.services import milestones as milestones_service

router = APIRouter(prefix="/api/v1", tags=["milestones"])


@router.get("/milestones", response_model=list[MilestoneResponse])
def list_milestones(
    _current_user: CurrentUserDep,
    conn: DbDep,
) -> list[MilestoneResponse]:
    return milestones_service.list_milestones(conn)


@router.post("/milestones", response_model=MilestoneResponse, status_code=status.HTTP_201_CREATED)
def create_milestone(
    payload: MilestoneCreateRequest,
    current_user: CurrentUserDep,
    conn: DbDep,
) -> MilestoneResponse:
    return milestones_service.create_milestone(conn, payload=payload, user_id=current_user["id"])


@router.patch("/milestones/{milestone_id}", response_model=MilestoneResponse)
def update_milestone(
    milestone_id: str,
    payload: MilestoneUpdateRequest,
    _current_user: CurrentUserDep,
    conn: DbDep,
) -> MilestoneResponse:
    return milestones_service.update_milestone(
        conn,
        milestone_id=milestone_id,
        payload=payload,
    )


@router.delete("/milestones/{milestone_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_milestone(
    milestone_id: str,
    _current_user: CurrentUserDep,
    conn: DbDep,
) -> Response:
    milestones_service.delete_milestone(conn, milestone_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
