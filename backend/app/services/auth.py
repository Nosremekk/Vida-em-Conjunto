from __future__ import annotations

import sqlite3
from datetime import UTC, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from app.config import Settings
from app.db import utc_now_iso
from app.errors import AppError
from app.repositories import refresh_tokens as refresh_repo
from app.repositories import users as users_repo
from app.schemas.auth import AuthTokenResponse, CoupleResponse, MeResponse, UserPublic
from app.security import (
    create_access_token,
    generate_refresh_token,
    hash_password,
    hash_refresh_token,
    verify_password,
)

SAO_PAULO_TZ = ZoneInfo("America/Sao_Paulo")


def _active_daily_status(
    status_note: str | None,
    status_updated_at: str | None,
) -> tuple[str | None, str | None]:
    """Retorna o status apenas se tiver sido atualizado hoje no fuso America/Sao_Paulo."""
    if not status_note or not status_updated_at:
        return None, None
    try:
        parsed = datetime.fromisoformat(status_updated_at.replace("Z", "+00:00"))
    except ValueError:
        return None, None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=UTC)
    updated_local_date = parsed.astimezone(SAO_PAULO_TZ).date().isoformat()
    today_local_date = datetime.now(SAO_PAULO_TZ).date().isoformat()
    if updated_local_date != today_local_date:
        return None, None
    return status_note, status_updated_at


def to_user_public(row: dict[str, Any]) -> UserPublic:
    avatar_id = row.get("avatar_upload_id")
    avatar_url = f"/api/v1/uploads/{avatar_id}?thumb=true" if avatar_id else None
    status_note, status_updated_at = _active_daily_status(
        row.get("status_note"),
        row.get("status_updated_at"),
    )
    return UserPublic(
        id=row["id"],
        role=row["role"],
        username=row["username"],
        display_name=row["display_name"],
        accent_color=row["accent_color"],
        avatar_url=avatar_url,
        status_note=status_note,
        status_updated_at=status_updated_at,
    )


def bootstrap_couple_users(conn: sqlite3.Connection, settings: Settings) -> list[str]:
    """Cria partner_a e partner_b se ainda não existirem. Nunca sobrescreve usuários existentes."""
    created_roles: list[str] = []
    partners = [
        (
            "partner_a",
            settings.partner_a_username,
            settings.partner_a_display_name,
            settings.partner_a_password,
            settings.partner_a_accent_color,
        ),
        (
            "partner_b",
            settings.partner_b_username,
            settings.partner_b_display_name,
            settings.partner_b_password,
            settings.partner_b_accent_color,
        ),
    ]

    for role, username, display_name, password, accent_color in partners:
        existing = users_repo.get_by_role(conn, role)
        if existing is not None:
            continue
        users_repo.create_user(
            conn,
            role=role,
            username=username,
            display_name=display_name,
            password_hash=hash_password(password),
            accent_color=accent_color,
        )
        created_roles.append(role)

    return created_roles


def _issue_tokens(
    conn: sqlite3.Connection,
    *,
    user_row: dict[str, Any],
    device_name: str | None,
    settings: Settings,
) -> AuthTokenResponse:
    access_token, expires_in = create_access_token(
        user_id=user_row["id"],
        role=user_row["role"],
        settings=settings,
    )
    raw_refresh = generate_refresh_token()
    expires_at = (
        datetime.now(UTC) + timedelta(days=settings.jwt_refresh_days)
    ).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"

    refresh_repo.create_token(
        conn,
        user_id=user_row["id"],
        token_hash=hash_refresh_token(raw_refresh),
        device_name=device_name,
        expires_at=expires_at,
    )
    return AuthTokenResponse(
        access_token=access_token,
        refresh_token=raw_refresh,
        expires_in=expires_in,
        user=to_user_public(user_row),
    )


def login(
    conn: sqlite3.Connection,
    *,
    username: str,
    password: str,
    device_name: str | None,
    settings: Settings,
) -> AuthTokenResponse:
    user_row = users_repo.get_by_username(conn, username)
    if user_row is None or not verify_password(password, user_row["password_hash"]):
        raise AppError(
            status_code=401,
            code="INVALID_CREDENTIALS",
            message="Usuário ou senha inválidos.",
        )
    return _issue_tokens(conn, user_row=user_row, device_name=device_name, settings=settings)


def refresh_session(
    conn: sqlite3.Connection,
    *,
    raw_refresh_token: str,
    settings: Settings,
) -> AuthTokenResponse:
    token_hash = hash_refresh_token(raw_refresh_token)
    stored = refresh_repo.get_by_hash(conn, token_hash)
    now_iso = utc_now_iso()

    if stored is None or stored["revoked_at"] is not None or stored["expires_at"] <= now_iso:
        raise AppError(
            status_code=401,
            code="INVALID_REFRESH_TOKEN",
            message="Refresh token inválido, revogado ou expirado.",
        )

    user_row = users_repo.get_by_id(conn, stored["user_id"])
    if user_row is None:
        raise AppError(
            status_code=401,
            code="INVALID_REFRESH_TOKEN",
            message="Usuário associado ao token não encontrado.",
        )

    refresh_repo.revoke_by_id(conn, stored["id"], now_iso)
    return _issue_tokens(
        conn,
        user_row=user_row,
        device_name=stored["device_name"],
        settings=settings,
    )


def logout(
    conn: sqlite3.Connection,
    *,
    user_id: str,
    raw_refresh_token: str,
) -> None:
    token_hash = hash_refresh_token(raw_refresh_token)
    refresh_repo.revoke_by_hash_for_user(
        conn,
        token_hash=token_hash,
        user_id=user_id,
        revoked_at=utc_now_iso(),
    )


def get_me(conn: sqlite3.Connection, current_user: dict[str, Any]) -> MeResponse:
    partner_role = "partner_b" if current_user["role"] == "partner_a" else "partner_a"
    partner_row = users_repo.get_by_role(conn, partner_role)
    return MeResponse(
        user=to_user_public(current_user),
        partner=to_user_public(partner_row) if partner_row else None,
    )


def get_couple(conn: sqlite3.Connection) -> CoupleResponse:
    users = users_repo.list_all(conn)
    by_role = {u["role"]: to_user_public(u) for u in users}
    return CoupleResponse(
        partner_a=by_role.get("partner_a"),
        partner_b=by_role.get("partner_b"),
    )


def update_me(
    conn: sqlite3.Connection,
    *,
    user_id: str,
    display_name: str | None,
    accent_color: str | None,
    avatar_upload_id: str | None,
    update_avatar: bool,
    status_note: str | None = None,
    update_status_note: bool = False,
) -> UserPublic:
    status_updated_at = utc_now_iso() if (update_status_note and status_note) else None
    try:
        updated = users_repo.update_profile(
            conn,
            user_id=user_id,
            display_name=display_name,
            accent_color=accent_color,
            avatar_upload_id=avatar_upload_id,
            update_avatar=update_avatar,
            status_note=status_note,
            status_updated_at=status_updated_at,
            update_status_note=update_status_note,
        )
    except sqlite3.IntegrityError as exc:
        raise AppError(
            status_code=400,
            code="INVALID_AVATAR_UPLOAD",
            message="Referência de avatar inválida.",
        ) from exc

    if updated is None:
        raise AppError(status_code=404, code="USER_NOT_FOUND", message="Usuário não encontrado.")
    return to_user_public(updated)
