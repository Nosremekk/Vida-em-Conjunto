from __future__ import annotations

import io
import uuid
from datetime import UTC, datetime
from unittest.mock import patch

from fastapi.testclient import TestClient
from PIL import Image

from app.config import Settings
from app.db import get_db_connection
from app.repositories import uploads as uploads_repo
from app.repositories import users as users_repo
from app.schemas.milestones import MilestoneCreateRequest, MilestoneUpdateRequest
from app.services import milestones as milestones_service
from app.services import retrospectives as retrospectives_service


def _upload_image(client: TestClient, headers: dict[str, str], kind: str = "post") -> str:
    buf = io.BytesIO()
    Image.new("RGB", (200, 200), color=(100, 120, 140)).save(buf, format="PNG")
    resp = client.post(
        "/api/v1/uploads",
        headers=headers,
        data={"kind": kind},
        files={"file": ("legacy.png", buf.getvalue(), "image/png")},
    )
    assert resp.status_code == 201
    return resp.json()["id"]


def test_upload_in_use_by_photo_cannot_be_deleted(
    client: TestClient,
    test_settings: Settings,
    headers_a: dict[str, str],
) -> None:
    upload_id = _upload_image(client, headers_a, kind="post")
    with get_db_connection(test_settings.db_path) as conn:
        alice = users_repo.get_by_role(conn, "partner_a")
        assert alice is not None
        conn.execute(
            """
            INSERT INTO photos (id, upload_id, caption, taken_date, kind, created_by)
            VALUES (?, ?, 'Foto teste', '2026-12-24', 'photo', ?)
            """,
            (str(uuid.uuid4()), upload_id, alice["id"]),
        )
        conn.commit()
        assert uploads_repo.is_referenced(conn, upload_id) is True

    resp = client.delete(f"/api/v1/uploads/{upload_id}", headers=headers_a)
    assert resp.status_code == 409
    assert resp.json()["error"]["code"] == "UPLOAD_IN_USE"


def test_upload_in_use_by_trip_cover_cannot_be_deleted(
    client: TestClient,
    test_settings: Settings,
    headers_a: dict[str, str],
) -> None:
    upload_id = _upload_image(client, headers_a, kind="cover")
    with get_db_connection(test_settings.db_path) as conn:
        alice = users_repo.get_by_role(conn, "partner_a")
        assert alice is not None
        conn.execute(
            """
            INSERT INTO trips (
                id, title, destination, start_date, end_date, cover_upload_id, created_by
            )
            VALUES (?, 'Viagem teste', 'Serra', '2026-12-20', '2026-12-24', ?, ?)
            """,
            (str(uuid.uuid4()), upload_id, alice["id"]),
        )
        conn.commit()
        assert uploads_repo.is_referenced(conn, upload_id) is True

    resp = client.delete(f"/api/v1/uploads/{upload_id}", headers=headers_a)
    assert resp.status_code == 409
    assert resp.json()["error"]["code"] == "UPLOAD_IN_USE"


def test_milestones_use_sao_paulo_timezone_after_21h_br(
    test_settings: Settings,
    headers_a: dict[str, str],
) -> None:
    # 2026-12-25 01:30 UTC == 2026-12-24 22:30 America/Sao_Paulo (-03:00)
    utc_instant = datetime(2026, 12, 25, 1, 30, 0, tzinfo=UTC)

    class _FakeDatetime(datetime):
        @classmethod
        def now(cls, tz=None):  # type: ignore[override]
            if tz is None:
                return utc_instant.replace(tzinfo=None)
            return utc_instant.astimezone(tz)

    with (
        get_db_connection(test_settings.db_path) as conn,
        patch.object(milestones_service, "datetime", _FakeDatetime),
    ):
        alice = users_repo.get_by_role(conn, "partner_a")
        assert alice is not None

        created = milestones_service.create_milestone(
            conn,
            payload=MilestoneCreateRequest(
                title="Véspera de Natal",
                description="Teste de fuso",
                event_date="2026-12-24",
                kind="upcoming",
            ),
            user_id=alice["id"],
        )
        assert created.days_count == 0
        assert created.counter_label == "Hoje"

        listed = milestones_service.list_milestones(conn)
        match = next(m for m in listed if m.id == created.id)
        assert match.days_count == 0
        assert match.counter_label == "Hoje"

        updated = milestones_service.update_milestone(
            conn,
            milestone_id=created.id,
            payload=MilestoneUpdateRequest(event_date="2026-12-25"),
        )
        assert updated.days_count == 1
        assert updated.counter_label == "Faltam 1 dia"


def test_retrospectives_resolve_period_range_uses_sao_paulo_timezone() -> None:
    # 2026-01-01 01:30 UTC == 2025-12-31 22:30 America/Sao_Paulo (-03:00)
    utc_instant = datetime(2026, 1, 1, 1, 30, 0, tzinfo=UTC)

    class _FakeDatetime(datetime):
        @classmethod
        def now(cls, tz=None):  # type: ignore[override]
            if tz is None:
                return utc_instant.replace(tzinfo=None)
            return utc_instant.astimezone(tz)

    with patch.object(retrospectives_service, "datetime", _FakeDatetime):
        m_start, m_end = retrospectives_service.resolve_period_range(
            period="monthly",
            start=None,
            end=None,
            ref_date=None,
        )
        assert (m_start, m_end) == ("2025-12-01", "2025-12-31")

        y_start, y_end = retrospectives_service.resolve_period_range(
            period="annual",
            start=None,
            end=None,
            ref_date=None,
        )
        assert (y_start, y_end) == ("2025-01-01", "2025-12-31")
