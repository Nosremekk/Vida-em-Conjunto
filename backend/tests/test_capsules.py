from __future__ import annotations

import io
from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient
from PIL import Image

from app.config import Settings
from app.db import get_db_connection


def _upload_capsule_photo(client: TestClient, headers: dict[str, str]) -> str:
    buf = io.BytesIO()
    Image.new("RGB", (600, 400), color=(184, 93, 67)).save(buf, format="JPEG")
    resp = client.post(
        "/api/v1/uploads",
        headers=headers,
        data={"kind": "capsule"},
        files={"file": ("secreto.jpg", buf.getvalue(), "image/jpeg")},
    )
    assert resp.status_code == 201
    return resp.json()["id"]


def test_capsule_concealment_while_locked_and_release_after_time(
    client: TestClient,
    test_settings: Settings,
    headers_a: dict[str, str],
    headers_b: dict[str, str],
) -> None:
    photo_id = _upload_capsule_photo(client, headers_a)
    future_iso = (datetime.now(UTC) + timedelta(days=30)).strftime("%Y-%m-%dT%H:%M:%S.000Z")

    # Data no passado deve ser rejeitada na criação -> 422
    past_iso = (datetime.now(UTC) - timedelta(days=1)).strftime("%Y-%m-%dT%H:%M:%S.000Z")
    bad_date = client.post(
        "/api/v1/capsules",
        headers=headers_a,
        json={"title": "Passado", "kind": "message", "release_at": past_iso, "payload_text": "oi"},
    )
    assert bad_date.status_code == 422
    assert bad_date.json()["error"]["code"] == "INVALID_RELEASE_DATE"

    # Criar cápsula futura com texto, JSON e foto
    created = client.post(
        "/api/v1/capsules",
        headers=headers_a,
        json={
            "title": "Para nosso aniversário",
            "teaser": "Escrito num domingo de chuva.",
            "kind": "photo",
            "release_at": future_iso,
            "payload_text": "Mensagem secreta que não pode vazar!",
            "payload_json": {"secret_note": "segredo-absoluto"},
            "photo_upload_id": photo_id,
        },
    )
    assert created.status_code == 201
    cap = created.json()
    capsule_id = cap["id"]

    # Mesmo na resposta de criação, listagem e detalhe: ZERO vazamento
    listed_capsules = client.get("/api/v1/capsules", headers=headers_b).json()
    listed_item = next(c for c in listed_capsules if c["id"] == capsule_id)
    for response_data in (
        cap,
        client.get(f"/api/v1/capsules/{capsule_id}", headers=headers_a).json(),
        client.get(f"/api/v1/capsules/{capsule_id}", headers=headers_b).json(),
        listed_item,
    ):
        assert response_data["is_unlocked"] is False
        assert response_data["seconds_remaining"] > 0
        assert response_data["payload_text"] is None
        assert response_data["payload_json"] is None
        assert response_data["photo_url"] is None
        assert response_data["photo_thumb_url"] is None
        assert response_data["teaser"] == "Escrito num domingo de chuva."

    # Upload vinculado retorna 403 CAPSULE_LOCKED enquanto lacrada
    upload_locked = client.get(f"/api/v1/uploads/{photo_id}", headers=headers_b)
    assert upload_locked.status_code == 403
    assert upload_locked.json()["error"]["code"] == "CAPSULE_LOCKED"

    # Tentar abrir antes da hora -> 403 CAPSULE_LOCKED
    early_open = client.post(f"/api/v1/capsules/{capsule_id}/open", headers=headers_b)
    assert early_open.status_code == 403
    assert early_open.json()["error"]["code"] == "CAPSULE_LOCKED"

    # Simula passagem do tempo (release_at no passado)
    unlocked_iso = (datetime.now(UTC) - timedelta(seconds=5)).strftime("%Y-%m-%dT%H:%M:%S.000Z")
    with get_db_connection(test_settings.db_path) as conn:
        conn.execute(
            "UPDATE time_capsules SET release_at = ? WHERE id = ?",
            (unlocked_iso, capsule_id),
        )
        conn.commit()

    # Agora detalhe, upload e abertura funcionam e emitem evento WS capsule.unlocked
    detail = client.get(f"/api/v1/capsules/{capsule_id}", headers=headers_b).json()
    assert detail["is_unlocked"] is True
    assert detail["seconds_remaining"] == 0
    assert detail["payload_text"] == "Mensagem secreta que não pode vazar!"
    assert detail["payload_json"] == {"secret_note": "segredo-absoluto"}
    assert detail["photo_url"] == f"/api/v1/uploads/{photo_id}"

    upload_ok = client.get(f"/api/v1/uploads/{photo_id}", headers=headers_b)
    assert upload_ok.status_code == 200

    token_a = headers_a["Authorization"].split(" ", 1)[1]
    with client.websocket_connect(f"/ws/v1?token={token_a}") as ws_a:
        opened = client.post(f"/api/v1/capsules/{capsule_id}/open", headers=headers_b)
        assert opened.status_code == 200
        assert opened.json()["opened_at"] is not None

        ws_event = ws_a.receive_json()
        assert ws_event["event"] == "capsule.unlocked"
        assert ws_event["payload"]["capsule_id"] == capsule_id


def test_capsule_delete_author_protection(
    client: TestClient,
    headers_a: dict[str, str],
    headers_b: dict[str, str],
) -> None:
    future_iso = (datetime.now(UTC) + timedelta(days=5)).strftime("%Y-%m-%dT%H:%M:%S.000Z")
    created = client.post(
        "/api/v1/capsules",
        headers=headers_a,
        json={
            "title": "Cápsula do Parceiro A",
            "kind": "message",
            "unlock_at": future_iso,
            "payload_text": "Segredo",
        },
    )
    assert created.status_code == 201
    capsule_id = created.json()["id"]

    # Parceiro B não pode remover -> 403
    forbidden = client.delete(f"/api/v1/capsules/{capsule_id}", headers=headers_b)
    assert forbidden.status_code == 403
    assert forbidden.json()["error"]["code"] == "FORBIDDEN_CAPSULE_DELETE"

    # Parceiro A (autor) remove -> 204
    ok = client.delete(f"/api/v1/capsules/{capsule_id}", headers=headers_a)
    assert ok.status_code == 204
    assert client.get(f"/api/v1/capsules/{capsule_id}", headers=headers_a).status_code == 404
