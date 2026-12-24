from __future__ import annotations

from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.db import get_db_connection
from app.services import auth as auth_service

SAO_PAULO_TZ = ZoneInfo("America/Sao_Paulo")


def _set_user_status(
    settings: Settings,
    username: str,
    status_note: str | None,
    status_updated_at: str | None,
) -> None:
    with get_db_connection(settings.db_path) as conn:
        conn.execute(
            "UPDATE users SET status_note = ?, status_updated_at = ? WHERE username = ?",
            (status_note, status_updated_at, username),
        )
        conn.commit()


def test_yesterday_status_expires_in_me_and_couple(
    client: TestClient,
    test_settings: Settings,
    headers_a: dict[str, str],
    headers_b: dict[str, str],
) -> None:
    yesterday_sp = datetime.now(SAO_PAULO_TZ) - timedelta(days=1)
    yesterday_utc_iso = (
        yesterday_sp.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"
    )
    _set_user_status(test_settings, "alice", "ontem mesmo", yesterday_utc_iso)

    me_a = client.get("/api/v1/auth/me", headers=headers_a)
    assert me_a.status_code == 200
    assert me_a.json()["user"]["status_note"] is None
    assert me_a.json()["user"]["status_updated_at"] is None

    me_b = client.get("/api/v1/auth/me", headers=headers_b)
    assert me_b.status_code == 200
    assert me_b.json()["partner"]["status_note"] is None
    assert me_b.json()["partner"]["status_updated_at"] is None

    couple = client.get("/api/v1/couple", headers=headers_b)
    assert couple.status_code == 200
    assert couple.json()["partner_a"]["status_note"] is None
    assert couple.json()["partner_a"]["status_updated_at"] is None


def test_today_status_is_returned_in_me_and_couple(
    client: TestClient,
    headers_a: dict[str, str],
    headers_b: dict[str, str],
) -> None:
    patched = client.patch(
        "/api/v1/users/me",
        headers=headers_a,
        json={"display_name": "Alice S.", "status_note": "no estúdio"},
    )
    assert patched.status_code == 200
    assert patched.json()["display_name"] == "Alice S."
    assert patched.json()["status_note"] == "no estúdio"
    assert patched.json()["status_updated_at"] is not None

    me_a = client.get("/api/v1/auth/me", headers=headers_a).json()
    assert me_a["user"]["status_note"] == "no estúdio"

    me_b = client.get("/api/v1/auth/me", headers=headers_b).json()
    assert me_b["partner"]["status_note"] == "no estúdio"

    couple = client.get("/api/v1/couple", headers=headers_b).json()
    assert couple["partner_a"]["status_note"] == "no estúdio"


def test_status_without_timestamp_is_hidden(
    client: TestClient,
    test_settings: Settings,
    headers_a: dict[str, str],
) -> None:
    _set_user_status(test_settings, "alice", "sem data", None)

    me_a = client.get("/api/v1/auth/me", headers=headers_a).json()
    assert me_a["user"]["status_note"] is None
    assert me_a["user"]["status_updated_at"] is None


def test_status_respects_sao_paulo_midnight_boundary(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class _FrozenDatetime(datetime):
        @classmethod
        def now(cls, tz=None):  # type: ignore[override]
            base = datetime(2026, 5, 10, 3, 15, 0, tzinfo=UTC)  # 00:15 em America/Sao_Paulo
            return base.astimezone(tz) if tz else base

    monkeypatch.setattr(auth_service, "datetime", _FrozenDatetime)

    # 2026-05-10T02:45:00Z é 2026-05-09 23:45 em São Paulo (ontem) -> deve expirar
    row_yesterday = {
        "id": "u1",
        "role": "partner_a",
        "username": "alice",
        "display_name": "Alice",
        "accent_color": "#4A6B82",
        "avatar_upload_id": None,
        "status_note": "indo dormir",
        "status_updated_at": "2026-05-10T02:45:00.000Z",
    }
    public_yesterday = auth_service.to_user_public(row_yesterday)
    assert public_yesterday.status_note is None
    assert public_yesterday.status_updated_at is None

    # 2026-05-10T03:05:00Z é 2026-05-10 00:05 em São Paulo (hoje) -> deve aparecer
    row_today = {
        **row_yesterday,
        "status_note": "virada",
        "status_updated_at": "2026-05-10T03:05:00.000Z",
    }
    public_today = auth_service.to_user_public(row_today)
    assert public_today.status_note == "virada"
    assert public_today.status_updated_at == "2026-05-10T03:05:00.000Z"
