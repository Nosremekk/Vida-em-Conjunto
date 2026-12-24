from __future__ import annotations

import base64
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.db import get_db_connection
from app.main import create_app
from app.routers.audio import router as audio_router
from app.services.audio import MAX_AUDIO_BYTES

FAKE_AUDIO_BYTES = b"\x1a\x45\xdf\xa3" + b"diario-audio-payload" * 16


@pytest.fixture()
def audio_client(test_settings: Settings) -> Iterator[TestClient]:
    app = create_app(test_settings)
    # Garante o router de áudio mesmo antes de ser registrado permanentemente em main.py
    registered_paths = {getattr(r, "path", None) for r in app.routes}
    if "/api/v1/audio" not in registered_paths:
        app.include_router(audio_router)
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture()
def audio_headers_a(audio_client: TestClient) -> dict[str, str]:
    resp = audio_client.post(
        "/api/v1/auth/login",
        json={"username": "alice", "password": "senha-forte-alice"},
    )
    assert resp.status_code == 200
    return {"Authorization": f"Bearer {resp.json()['access_token']}"}


@pytest.fixture()
def audio_headers_b(audio_client: TestClient) -> dict[str, str]:
    resp = audio_client.post(
        "/api/v1/auth/login",
        json={"username": "bruno", "password": "senha-forte-bruno"},
    )
    assert resp.status_code == 200
    return {"Authorization": f"Bearer {resp.json()['access_token']}"}


def test_audio_upload_multipart_and_fetch(
    audio_client: TestClient,
    audio_headers_a: dict[str, str],
    audio_headers_b: dict[str, str],
    test_settings: Settings,
) -> None:
    resp = audio_client.post(
        "/api/v1/audio",
        headers=audio_headers_a,
        data={"duration_sec": "12.5"},
        files={"file": ("nota.webm", FAKE_AUDIO_BYTES, "audio/webm;codecs=opus")},
    )
    assert resp.status_code == 201
    data = resp.json()
    assert data["mime_type"] == "audio/webm"
    assert data["duration_sec"] == 12.5
    assert data["size_bytes"] == len(FAKE_AUDIO_BYTES)
    assert data["url"] == f"/api/v1/audio/{data['id']}"

    saved_file = test_settings.uploads_dir / "audio" / f"{data['id']}.webm"
    assert saved_file.is_file()
    assert saved_file.read_bytes() == FAKE_AUDIO_BYTES

    # Autenticação obrigatória para baixar
    unauth = audio_client.get(data["url"])
    assert unauth.status_code == 401

    # Parceiro B consegue ouvir áudio comum
    fetched = audio_client.get(data["url"], headers=audio_headers_b)
    assert fetched.status_code == 200
    assert fetched.headers["content-type"].startswith("audio/webm")
    assert fetched.content == FAKE_AUDIO_BYTES


def test_audio_upload_base64_and_validations(
    audio_client: TestClient,
    audio_headers_a: dict[str, str],
) -> None:
    b64 = base64.b64encode(FAKE_AUDIO_BYTES).decode("ascii")
    resp = audio_client.post(
        "/api/v1/audio/base64",
        headers=audio_headers_a,
        json={
            "data_base64": f"data:audio/mp4;base64,{b64}",
            "duration_sec": 30.0,
        },
    )
    assert resp.status_code == 201
    data = resp.json()
    assert data["mime_type"] == "audio/mp4"
    assert data["duration_sec"] == 30.0

    # MIME não suportado -> 415
    bad_mime = audio_client.post(
        "/api/v1/audio",
        headers=audio_headers_a,
        data={"duration_sec": "5"},
        files={"file": ("script.txt", b"nao e audio", "text/plain")},
    )
    assert bad_mime.status_code == 415
    assert bad_mime.json()["error"]["code"] == "UNSUPPORTED_AUDIO_TYPE"

    # Duração acima de 65s -> 422
    too_long = audio_client.post(
        "/api/v1/audio",
        headers=audio_headers_a,
        data={"duration_sec": "70"},
        files={"file": ("longo.webm", FAKE_AUDIO_BYTES, "audio/webm")},
    )
    assert too_long.status_code == 422
    assert too_long.json()["error"]["code"] == "AUDIO_TOO_LONG"

    # Arquivo vazio -> 400
    empty = audio_client.post(
        "/api/v1/audio",
        headers=audio_headers_a,
        files={"file": ("vazio.webm", b"", "audio/webm")},
    )
    assert empty.status_code == 400
    assert empty.json()["error"]["code"] == "EMPTY_FILE"

    # Arquivo acima de 6 MB -> 413
    too_large = audio_client.post(
        "/api/v1/audio",
        headers=audio_headers_a,
        files={"file": ("grande.webm", b"x" * (MAX_AUDIO_BYTES + 1), "audio/webm")},
    )
    assert too_large.status_code == 413
    assert too_large.json()["error"]["code"] == "FILE_TOO_LARGE"


def test_capsule_audio_locked_until_release(
    audio_client: TestClient,
    test_settings: Settings,
    audio_headers_a: dict[str, str],
    audio_headers_b: dict[str, str],
) -> None:
    # Upload do áudio
    up = audio_client.post(
        "/api/v1/audio",
        headers=audio_headers_a,
        data={"duration_sec": "42.3"},
        files={"file": ("recado_futuro.m4a", FAKE_AUDIO_BYTES, "audio/m4a")},
    )
    assert up.status_code == 201
    audio_id = up.json()["id"]

    future_iso = (datetime.now(UTC) + timedelta(days=15)).strftime("%Y-%m-%dT%H:%M:%S.000Z")
    created = audio_client.post(
        "/api/v1/capsules",
        headers=audio_headers_a,
        json={
            "title": "Nota de voz para o futuro",
            "teaser": "Gravei com chuva.",
            "kind": "message",
            "release_at": future_iso,
            "payload_text": "Ouça com carinho.",
            "audio_upload_id": audio_id,
        },
    )
    assert created.status_code == 201
    cap = created.json()
    capsule_id = cap["id"]

    # Zero vazamento enquanto lacrada (criação, listagem e detalhe)
    listed = audio_client.get("/api/v1/capsules", headers=audio_headers_b).json()
    listed_item = next(c for c in listed if c["id"] == capsule_id)
    for item in (
        cap,
        audio_client.get(f"/api/v1/capsules/{capsule_id}", headers=audio_headers_a).json(),
        audio_client.get(f"/api/v1/capsules/{capsule_id}", headers=audio_headers_b).json(),
        listed_item,
    ):
        assert item["is_unlocked"] is False
        assert item["audio_upload_id"] is None
        assert item["audio_url"] is None
        assert item["audio_duration_sec"] is None

    # GET /api/v1/audio/{audio_id} deve retornar 403 CAPSULE_LOCKED para ambos
    for headers in (audio_headers_a, audio_headers_b):
        locked_resp = audio_client.get(f"/api/v1/audio/{audio_id}", headers=headers)
        assert locked_resp.status_code == 403
        assert locked_resp.json()["error"]["code"] == "CAPSULE_LOCKED"

    # Libera a cápsula simulando passagem do tempo
    unlocked_iso = (datetime.now(UTC) - timedelta(seconds=5)).strftime("%Y-%m-%dT%H:%M:%S.000Z")
    with get_db_connection(test_settings.db_path) as conn:
        conn.execute(
            "UPDATE time_capsules SET release_at = ? WHERE id = ?",
            (unlocked_iso, capsule_id),
        )
        conn.commit()

    detail = audio_client.get(f"/api/v1/capsules/{capsule_id}", headers=audio_headers_b).json()
    assert detail["is_unlocked"] is True
    assert detail["audio_upload_id"] == audio_id
    assert detail["audio_url"] == f"/api/v1/audio/{audio_id}"
    assert detail["audio_duration_sec"] == 42.3

    ok_audio = audio_client.get(f"/api/v1/audio/{audio_id}", headers=audio_headers_b)
    assert ok_audio.status_code == 200
    assert ok_audio.content == FAKE_AUDIO_BYTES


def test_post_with_audio_upload_and_audio_only(
    audio_client: TestClient,
    audio_headers_a: dict[str, str],
    audio_headers_b: dict[str, str],
) -> None:
    up = audio_client.post(
        "/api/v1/audio",
        headers=audio_headers_a,
        data={"duration_sec": "18.4"},
        files={"file": ("diario.webm", FAKE_AUDIO_BYTES, "audio/webm")},
    )
    assert up.status_code == 201
    audio_id = up.json()["id"]

    # Post apenas com áudio (body vazio vira "Nota de voz")
    created = audio_client.post(
        "/api/v1/posts",
        headers=audio_headers_a,
        json={
            "kind": "note",
            "body": "",
            "audio_upload_id": audio_id,
            "taken_at": "2024-05-10T09:00:00.000Z",
        },
    )
    assert created.status_code == 201
    post = created.json()
    assert post["body"] == "Nota de voz"
    assert post["audio_upload_id"] == audio_id
    assert post["audio_url"] == f"/api/v1/audio/{audio_id}"
    assert post["audio_duration_sec"] == 18.4
    assert post["is_favorite"] is False

    # Post vazio SEM áudio deve continuar falhando com 422
    invalid = audio_client.post(
        "/api/v1/posts",
        headers=audio_headers_a,
        json={"kind": "note", "body": ""},
    )
    assert invalid.status_code == 422

    # Listagem, detalhe e on-this-day retornam áudio e is_favorite
    fav = audio_client.patch(
        f"/api/v1/posts/{post['id']}",
        headers=audio_headers_b,
        json={"is_favorite": True},
    )
    assert fav.status_code == 200
    assert fav.json()["is_favorite"] is True
    assert fav.json()["audio_url"] == f"/api/v1/audio/{audio_id}"

    detail = audio_client.get(f"/api/v1/posts/{post['id']}", headers=audio_headers_b).json()
    assert detail["audio_upload_id"] == audio_id
    assert detail["audio_duration_sec"] == 18.4
    assert detail["is_favorite"] is True

    otd = audio_client.get(
        "/api/v1/feed/on-this-day?ref_date=2026-05-10",
        headers=audio_headers_b,
    ).json()
    assert len(otd) == 1
    assert otd[0]["audio_url"] == f"/api/v1/audio/{audio_id}"
    assert otd[0]["audio_duration_sec"] == 18.4
    assert otd[0]["is_favorite"] is True
