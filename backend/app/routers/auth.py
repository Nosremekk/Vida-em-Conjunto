from __future__ import annotations

from fastapi import APIRouter, Response, status

from app.dependencies import CurrentUserDep, DbDep, SettingsDep, WsManagerDep
from app.schemas.auth import (
    AuthTokenResponse,
    CoupleResponse,
    LoginRequest,
    LogoutRequest,
    MeResponse,
    MeUpdateRequest,
    RefreshRequest,
    UserPublic,
)
from app.services import auth as auth_service

router = APIRouter(prefix="/api/v1", tags=["auth"])


@router.post("/auth/login", response_model=AuthTokenResponse)
def login(
    payload: LoginRequest,
    conn: DbDep,
    settings: SettingsDep,
) -> AuthTokenResponse:
    return auth_service.login(
        conn,
        username=payload.username,
        password=payload.password,
        device_name=payload.device_name,
        settings=settings,
    )


@router.post("/auth/refresh", response_model=AuthTokenResponse)
def refresh(
    payload: RefreshRequest,
    conn: DbDep,
    settings: SettingsDep,
) -> AuthTokenResponse:
    return auth_service.refresh_session(
        conn,
        raw_refresh_token=payload.refresh_token,
        settings=settings,
    )


@router.post("/auth/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(
    payload: LogoutRequest,
    current_user: CurrentUserDep,
    conn: DbDep,
) -> Response:
    auth_service.logout(
        conn,
        user_id=current_user["id"],
        raw_refresh_token=payload.refresh_token,
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/auth/me", response_model=MeResponse)
@router.get("/me", response_model=MeResponse)
def me(
    current_user: CurrentUserDep,
    conn: DbDep,
) -> MeResponse:
    return auth_service.get_me(conn, current_user)


@router.patch("/me", response_model=UserPublic)
@router.patch("/users/me", response_model=UserPublic)
async def update_me(
    payload: MeUpdateRequest,
    current_user: CurrentUserDep,
    conn: DbDep,
    ws_manager: WsManagerDep,
) -> UserPublic:
    updated = auth_service.update_me(
        conn,
        user_id=current_user["id"],
        display_name=payload.display_name,
        accent_color=payload.accent_color,
        avatar_upload_id=payload.avatar_upload_id,
        update_avatar="avatar_upload_id" in payload.model_fields_set,
        status_note=payload.status_note,
        update_status_note="status_note" in payload.model_fields_set,
    )
    await ws_manager.broadcast(
        event="profile.updated",
        payload={
            "user_id": updated.id,
            "display_name": updated.display_name,
            "status_note": updated.status_note,
            "status_updated_at": updated.status_updated_at,
        },
    )
    return updated


@router.get("/couple", response_model=CoupleResponse)
def couple(
    _current_user: CurrentUserDep,
    conn: DbDep,
) -> CoupleResponse:
    return auth_service.get_couple(conn)
