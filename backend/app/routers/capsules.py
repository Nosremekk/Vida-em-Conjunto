from __future__ import annotations

from fastapi import APIRouter, Response, status

from app.dependencies import CurrentUserDep, DbDep, NtfyServiceDep, WsManagerDep
from app.schemas.capsules import CapsuleCreateRequest, CapsuleResponse
from app.services import capsules as capsules_service

router = APIRouter(prefix="/api/v1", tags=["capsules"])


@router.get("/capsules", response_model=list[CapsuleResponse])
def list_capsules(
    _current_user: CurrentUserDep,
    conn: DbDep,
) -> list[CapsuleResponse]:
    return capsules_service.list_capsules(conn)


@router.post("/capsules", response_model=CapsuleResponse, status_code=status.HTTP_201_CREATED)
def create_capsule(
    payload: CapsuleCreateRequest,
    current_user: CurrentUserDep,
    conn: DbDep,
) -> CapsuleResponse:
    return capsules_service.create_capsule(
        conn,
        payload=payload,
        current_user=current_user,
    )


@router.get("/capsules/{capsule_id}", response_model=CapsuleResponse)
def get_capsule(
    capsule_id: str,
    _current_user: CurrentUserDep,
    conn: DbDep,
) -> CapsuleResponse:
    return capsules_service.get_capsule(conn, capsule_id)


@router.post("/capsules/{capsule_id}/open", response_model=CapsuleResponse)
async def open_capsule(
    capsule_id: str,
    _current_user: CurrentUserDep,
    conn: DbDep,
    ws_manager: WsManagerDep,
    ntfy_service: NtfyServiceDep,
) -> CapsuleResponse:
    capsule, newly_opened = capsules_service.open_capsule(conn, capsule_id)
    if newly_opened:
        await ws_manager.broadcast(
            event="capsule.unlocked",
            payload={
                "capsule_id": capsule.id,
                "title": capsule.title,
            },
        )
        await ntfy_service.notify(
            title="Cápsula do tempo aberta",
            message=f"A cápsula '{capsule.title}' acabou de ser aberta.",
        )
    return capsule


@router.delete("/capsules/{capsule_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_capsule(
    capsule_id: str,
    current_user: CurrentUserDep,
    conn: DbDep,
) -> Response:
    capsules_service.delete_capsule(
        conn,
        capsule_id=capsule_id,
        current_user=current_user,
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)
