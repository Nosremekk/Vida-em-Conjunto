from __future__ import annotations

import sqlite3
from collections.abc import Iterator
from typing import Annotated, Any

from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.config import Settings
from app.db import connect
from app.errors import AppError
from app.repositories import users as users_repo
from app.security import decode_access_token
from app.services.ntfy import NtfyService
from app.services.push import PushNotificationService
from app.ws_manager import ConnectionManager

_bearer_scheme = HTTPBearer(auto_error=False)


def get_settings(request: Request) -> Settings:
    return request.app.state.settings


SettingsDep = Annotated[Settings, Depends(get_settings)]


def get_db(settings: SettingsDep) -> Iterator[sqlite3.Connection]:
    conn = connect(settings.db_path)
    try:
        yield conn
    finally:
        conn.close()


DbDep = Annotated[sqlite3.Connection, Depends(get_db)]
BearerDep = Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer_scheme)]


def get_current_user(
    credentials: BearerDep,
    conn: DbDep,
    settings: SettingsDep,
) -> dict[str, Any]:
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise AppError(
            status_code=401,
            code="NOT_AUTHENTICATED",
            message="Autenticação obrigatória.",
        )

    payload = decode_access_token(credentials.credentials, settings)
    user = users_repo.get_by_id(conn, str(payload["sub"]))
    if user is None:
        raise AppError(
            status_code=401,
            code="INVALID_TOKEN",
            message="Usuário do token não encontrado.",
        )
    return user


CurrentUserDep = Annotated[dict[str, Any], Depends(get_current_user)]


def get_ws_manager(request: Request) -> ConnectionManager:
    return request.app.state.ws_manager


WsManagerDep = Annotated[ConnectionManager, Depends(get_ws_manager)]


def get_push_service(request: Request) -> PushNotificationService:
    return request.app.state.push_service


PushServiceDep = Annotated[PushNotificationService, Depends(get_push_service)]


def get_ntfy_service(request: Request) -> NtfyService:
    return request.app.state.ntfy_service


NtfyServiceDep = Annotated[NtfyService, Depends(get_ntfy_service)]
