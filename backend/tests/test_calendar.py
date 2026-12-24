from __future__ import annotations

from collections.abc import Iterator
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from app.routers.calendar import router as calendar_router


@pytest.fixture()
def cal_client(test_settings: Settings) -> Iterator[TestClient]:
    app = create_app(test_settings)
    registered_paths = {getattr(route, "path", None) for route in app.routes}
    if "/api/v1/calendar" not in registered_paths:
        app.include_router(calendar_router)
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture()
def cal_headers_a(cal_client: TestClient) -> dict[str, str]:
    resp = cal_client.post(
        "/api/v1/auth/login",
        json={"username": "alice", "password": "senha-forte-alice"},
    )
    assert resp.status_code == 200
    return {"Authorization": f"Bearer {resp.json()['access_token']}"}


def test_calendar_events_crud_and_validation(
    cal_client: TestClient,
    cal_headers_a: dict[str, str],
) -> None:
    # Data inválida deve falhar com 422
    bad_date = cal_client.post(
        "/api/v1/calendar/events",
        headers=cal_headers_a,
        json={"title": "Data quebrada", "event_date": "2026-13-45", "category": "encontro"},
    )
    assert bad_date.status_code == 422

    # Horário inválido deve falhar com 422
    bad_time = cal_client.post(
        "/api/v1/calendar/events",
        headers=cal_headers_a,
        json={
            "title": "Hora quebrada",
            "event_date": "2026-12-10",
            "event_time": "25:99",
            "category": "encontro",
        },
    )
    assert bad_time.status_code == 422

    # Mês inválido deve falhar com 422
    bad_month = cal_client.get("/api/v1/calendar?month=2026-99", headers=cal_headers_a)
    assert bad_month.status_code == 422

    # Criar evento válido
    created = cal_client.post(
        "/api/v1/calendar/events",
        headers=cal_headers_a,
        json={
            "title": "Jantar de Natal",
            "event_date": "2026-12-24",
            "event_time": "20:30",
            "category": "jantar",
            "notes": "Levar vinho tinto",
        },
    )
    assert created.status_code == 201
    event = created.json()
    event_id = event["id"]
    assert event["title"] == "Jantar de Natal"
    assert event["event_time"] == "20:30"
    assert event["category"] == "jantar"

    # Atualizar parcialmente (e limpar event_time passando null)
    patched = cal_client.patch(
        f"/api/v1/calendar/events/{event_id}",
        headers=cal_headers_a,
        json={"title": "Ceia de Natal", "event_time": None, "notes": "Em casa"},
    )
    assert patched.status_code == 200
    assert patched.json()["title"] == "Ceia de Natal"
    assert patched.json()["event_time"] is None
    assert patched.json()["notes"] == "Em casa"
    assert patched.json()["event_date"] == "2026-12-24"

    # Aparece no GET do mês
    month_resp = cal_client.get("/api/v1/calendar?month=2026-12", headers=cal_headers_a)
    assert month_resp.status_code == 200
    items = month_resp.json()["items"]
    assert len(items) == 1
    assert items[0]["source"] == "event"
    assert items[0]["editable"] is True
    assert items[0]["source_id"] == event_id
    assert items[0]["title"] == "Ceia de Natal"

    # Remover evento
    deleted = cal_client.delete(f"/api/v1/calendar/events/{event_id}", headers=cal_headers_a)
    assert deleted.status_code == 204

    # Deletar inexistente -> 404
    missing = cal_client.delete(f"/api/v1/calendar/events/{event_id}", headers=cal_headers_a)
    assert missing.status_code == 404

    # Lista do mês agora vazia
    after = cal_client.get("/api/v1/calendar?month=2026-12", headers=cal_headers_a)
    assert after.status_code == 200
    assert after.json()["items"] == []


def test_calendar_aggregates_all_five_sources_and_hides_locked_capsule(
    cal_client: TestClient,
    cal_headers_a: dict[str, str],
) -> None:
    # Usamos um mês futuro garantido para que a cápsula esteja lacrada
    future_date = (datetime.now(UTC) + timedelta(days=90)).replace(day=15)
    target_month = future_date.strftime("%Y-%m")
    target_year = future_date.year
    target_mm = future_date.strftime("%m")

    # 1. Evento próprio
    ev = cal_client.post(
        "/api/v1/calendar/events",
        headers=cal_headers_a,
        json={
            "title": "Show acústico",
            "event_date": f"{target_month}-12",
            "event_time": "21:00",
            "category": "show",
        },
    )
    assert ev.status_code == 201

    # 2. Marco recorrente anual de 2 anos atrás + marco único do mês
    ms_rec = cal_client.post(
        "/api/v1/milestones",
        headers=cal_headers_a,
        json={
            "title": "Primeiro beijo",
            "event_date": f"{target_year - 2}-{target_mm}-05",
            "kind": "recurring_annual",
            "description": "No café da esquina",
        },
    )
    assert ms_rec.status_code == 201

    ms_other_month = cal_client.post(
        "/api/v1/milestones",
        headers=cal_headers_a,
        json={
            "title": "Outro mês",
            "event_date": f"{target_year}-{('01' if target_mm != '01' else '02')}-10",
            "kind": "past",
        },
    )
    assert ms_other_month.status_code == 201

    # 3. Cápsula do tempo LACRADA — segredo NUNCA pode vazar
    secret_text = "SEGREDO_ULTRASSECRETO_NAO_VAZAR_998877"
    cap = cal_client.post(
        "/api/v1/capsules",
        headers=cal_headers_a,
        json={
            "title": "Carta do futuro",
            "teaser": "Abrir juntos",
            "kind": "message",
            "release_at": f"{target_month}-15T18:00:00.000Z",
            "payload_text": secret_text,
        },
    )
    assert cap.status_code == 201

    # 4. Item da estante com planned_for no mês
    col = cal_client.post(
        "/api/v1/collections",
        headers=cal_headers_a,
        json={"name": "Filmes do Mês", "kind": "movie"},
    )
    assert col.status_code == 201
    planner_item = cal_client.post(
        f"/api/v1/collections/{col.json()['id']}/items",
        headers=cal_headers_a,
        json={
            "title": "Antes do Amanhecer",
            "status": "planejado",
            "planned_for": f"{target_month}-18",
        },
    )
    assert planner_item.status_code == 201

    # 5. Lugar com visit_date no mês
    place = cal_client.post(
        "/api/v1/places",
        headers=cal_headers_a,
        json={
            "name": "Bistrô do Jardim",
            "category": "restaurante",
            "location_text": "Pinheiros",
            "status": "fomos",
            "visit_date": f"{target_month}-22",
        },
    )
    assert place.status_code == 201

    # Consulta o calendário do mês
    resp = cal_client.get(f"/api/v1/calendar?month={target_month}", headers=cal_headers_a)
    assert resp.status_code == 200
    raw_body = resp.text
    assert secret_text not in raw_body

    data = resp.json()
    assert data["month"] == target_month
    items = data["items"]

    # Deve conter exatamente os 5 itens esperados, em ordem cronológica
    assert [i["source"] for i in items] == [
        "milestone",
        "event",
        "capsule",
        "planner",
        "place",
    ]
    assert [i["event_date"] for i in items] == [
        f"{target_month}-05",
        f"{target_month}-12",
        f"{target_month}-15",
        f"{target_month}-18",
        f"{target_month}-22",
    ]

    # Verifica flags editable e segurança da cápsula
    assert items[0]["editable"] is False
    assert "2 anos" in (items[0]["notes"] or "")
    assert items[1]["editable"] is True
    assert items[1]["event_time"] == "21:00"
    assert items[2]["editable"] is False
    assert items[2]["is_locked"] is True
    assert "payload_text" not in items[2]
    assert "payload_json" not in items[2]
    assert "photo_upload_id" not in items[2]
    assert items[3]["editable"] is False
    assert items[3]["title"] == "Antes do Amanhecer"
    assert items[4]["editable"] is False
    assert items[4]["title"] == "Bistrô do Jardim"


def test_calendar_shows_past_milestone_anniversaries(
    cal_client: TestClient,
    cal_headers_a: dict[str, str],
) -> None:
    ms = cal_client.post(
        "/api/v1/milestones",
        headers=cal_headers_a,
        json={
            "title": "Nosso dia",
            "event_date": "2026-01-06",
            "kind": "past",
        },
    )
    assert ms.status_code == 201

    # No ano anterior não deve aparecer
    prev_resp = cal_client.get("/api/v1/calendar?month=2025-01", headers=cal_headers_a)
    assert prev_resp.status_code == 200
    assert prev_resp.json()["items"] == []

    # No ano original aparece normalmente
    orig_resp = cal_client.get("/api/v1/calendar?month=2026-01", headers=cal_headers_a)
    assert orig_resp.status_code == 200
    orig_items = orig_resp.json()["items"]
    assert len(orig_items) == 1
    assert orig_items[0]["event_date"] == "2026-01-06"
    assert orig_items[0]["notes"] is None

    # No ano seguinte (2027-01) aparece como aniversário de 1 ano
    next_resp = cal_client.get("/api/v1/calendar?month=2027-01", headers=cal_headers_a)
    assert next_resp.status_code == 200
    next_items = next_resp.json()["items"]
    assert len(next_items) == 1
    assert next_items[0]["event_date"] == "2027-01-06"
    assert "Aniversário de 1 ano" in (next_items[0]["notes"] or "")
