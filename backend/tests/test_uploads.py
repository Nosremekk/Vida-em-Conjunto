from __future__ import annotations

import io
import uuid
from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient
from PIL import Image

from app.config import Settings
from app.db import get_db_connection
from app.repositories import users as users_repo


def _make_jpeg_bytes(width: int = 2000, height: int = 1000, with_exif: bool = True) -> bytes:
    img = Image.new("RGB", (width, height), color=(184, 93, 67))
    buf = io.BytesIO()
    if with_exif:
        exif = img.getexif()
        exif[271] = "FakeCameraBrand"  # Make tag
        exif[305] = "SecretGPSApp"     # Software tag
        img.save(buf, format="JPEG", exif=exif.tobytes())
    else:
        img.save(buf, format="JPEG")
    return buf.getvalue()


def test_upload_valid_image_strips_exif_resizes_and_serves_auth(
    client: TestClient,
    headers_a: dict[str, str],
) -> None:
    raw = _make_jpeg_bytes(width=2000, height=1000, with_exif=True)
    resp = client.post(
        "/api/v1/uploads",
        headers=headers_a,
        data={"kind": "cover"},
        files={"file": ("capa.jpg", raw, "image/jpeg")},
    )
    assert resp.status_code == 201
    data = resp.json()
    assert data["kind"] == "cover"
    assert data["mime_type"] == "image/webp"
    assert data["width"] == 1600
    assert data["height"] == 800
    assert data["thumb_url"] == f"/api/v1/uploads/{data['id']}?thumb=true"

    # Sem autenticação deve falhar com 401
    unauth = client.get(data["url"])
    assert unauth.status_code == 401

    # Com autenticação entrega WebP sem EXIF
    get_main = client.get(data["url"], headers=headers_a)
    assert get_main.status_code == 200
    assert get_main.headers["content-type"] == "image/webp"
    saved_main = Image.open(io.BytesIO(get_main.content))
    assert saved_main.size == (1600, 800)
    assert len(saved_main.getexif()) == 0

    # Thumbnail redimensionada
    get_thumb = client.get(data["thumb_url"], headers=headers_a)
    assert get_thumb.status_code == 200
    saved_thumb = Image.open(io.BytesIO(get_thumb.content))
    assert saved_thumb.size == (480, 240)


def test_upload_rejects_invalid_image_and_fake_extension(
    client: TestClient,
    headers_a: dict[str, str],
) -> None:
    resp = client.post(
        "/api/v1/uploads",
        headers=headers_a,
        data={"kind": "cover"},
        files={"file": ("falso.jpg", b"isto nao e uma imagem valida", "image/jpeg")},
    )
    assert resp.status_code == 400
    assert resp.json()["error"]["code"] == "INVALID_IMAGE"


def test_upload_blocked_when_linked_to_locked_time_capsule(
    client: TestClient,
    test_settings: Settings,
    headers_a: dict[str, str],
) -> None:
    raw = _make_jpeg_bytes(width=400, height=300, with_exif=False)
    up_resp = client.post(
        "/api/v1/uploads",
        headers=headers_a,
        data={"kind": "capsule"},
        files={"file": ("segredo.jpg", raw, "image/jpeg")},
    )
    assert up_resp.status_code == 201
    upload_id = up_resp.json()["id"]

    future_iso = (datetime.now(UTC) + timedelta(days=10)).strftime("%Y-%m-%dT%H:%M:%S.000Z")
    with get_db_connection(test_settings.db_path) as conn:
        alice = users_repo.get_by_role(conn, "partner_a")
        assert alice is not None
        conn.execute(
            """
            INSERT INTO time_capsules (id, author_id, title, kind, release_at, photo_upload_id)
            VALUES (?, ?, 'Segredo futuro', 'photo', ?, ?)
            """,
            (str(uuid.uuid4()), alice["id"], future_iso, upload_id),
        )
        conn.commit()

    blocked = client.get(f"/api/v1/uploads/{upload_id}", headers=headers_a)
    assert blocked.status_code == 403
    assert blocked.json()["error"]["code"] == "CAPSULE_LOCKED"


def test_upload_delete_ownership(
    client: TestClient,
    headers_a: dict[str, str],
    headers_b: dict[str, str],
) -> None:
    raw = _make_jpeg_bytes(width=300, height=300, with_exif=False)
    up_resp = client.post(
        "/api/v1/uploads",
        headers=headers_a,
        data={"kind": "cover"},
        files={"file": ("capa.jpg", raw, "image/jpeg")},
    )
    upload_id = up_resp.json()["id"]

    # Outro parceiro não pode deletar
    forbidden = client.delete(f"/api/v1/uploads/{upload_id}", headers=headers_b)
    assert forbidden.status_code == 403

    # Autor pode deletar quando não está em uso
    ok = client.delete(f"/api/v1/uploads/{upload_id}", headers=headers_a)
    assert ok.status_code == 204
    assert client.get(f"/api/v1/uploads/{upload_id}", headers=headers_a).status_code == 404
