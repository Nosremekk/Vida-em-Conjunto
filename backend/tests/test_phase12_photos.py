from __future__ import annotations

import io

from fastapi.testclient import TestClient
from PIL import Image


def _make_jpeg_bytes(with_exif_date: str | None = None) -> bytes:
    buf = io.BytesIO()
    img = Image.new("RGB", (240, 180), color=(184, 93, 67))
    if with_exif_date:
        exif = img.getexif()
        exif[36867] = f"{with_exif_date.replace('-', ':')} 15:30:00"
        img.save(buf, format="JPEG", exif=exif)
    else:
        img.save(buf, format="JPEG")
    return buf.getvalue()


def test_photos_crud_exif_filters_and_autosync_from_posts_and_places(
    client: TestClient,
    headers_a: dict[str, str],
) -> None:
    # 1. Upload com EXIF DateTimeOriginal
    up1 = client.post(
        "/api/v1/uploads",
        headers=headers_a,
        data={"kind": "post"},
        files={"file": ("viagem.jpg", _make_jpeg_bytes("2025-07-20"), "image/jpeg")},
    )
    assert up1.status_code == 201
    assert up1.json()["exif_date"] == "2025-07-20"

    # Cria lugar para vincular
    place = client.post(
        "/api/v1/places",
        headers=headers_a,
        json={
            "name": "Mirante da Serra",
            "category": "viagem",
            "status": "fomos",
            "visit_date": "2025-07-20",
        },
    ).json()

    # 2. Cria foto no álbum com share_to_feed=True e lugar vinculado
    created = client.post(
        "/api/v1/photos",
        headers=headers_a,
        json={
            "upload_id": up1.json()["id"],
            "caption": "Pôr do sol no mirante",
            "taken_date": "2025-07-20",
            "kind": "photo",
            "place_id": place["id"],
            "share_to_feed": True,
        },
    )
    assert created.status_code == 201
    p_data = created.json()
    assert p_data["place_name"] == "Mirante da Serra"
    assert p_data["post_id"] is not None

    # 3. Cria um rabisco no Diário -> deve aparecer automaticamente em kind=sketch
    up_sketch = client.post(
        "/api/v1/uploads",
        headers=headers_a,
        data={"kind": "post"},
        files={"file": ("rabisco.jpg", _make_jpeg_bytes(), "image/jpeg")},
    ).json()
    client.post(
        "/api/v1/posts",
        headers=headers_a,
        json={"kind": "note", "body": "Rabisco", "photo_upload_id": up_sketch["id"]},
    )

    # 4. Cria lugar com foto -> deve aparecer automaticamente no álbum preservando place_id
    up_place = client.post(
        "/api/v1/uploads",
        headers=headers_a,
        data={"kind": "post"},
        files={"file": ("cafe.jpg", _make_jpeg_bytes(), "image/jpeg")},
    ).json()
    place2 = client.post(
        "/api/v1/places",
        headers=headers_a,
        json={
            "name": "Café Antigo",
            "category": "cafe",
            "status": "fomos",
            "visit_date": "2026-01-10",
            "photo_upload_id": up_place["id"],
        },
    ).json()

    # Filtros: kind=photo, kind=sketch, kind=all, place_id, month, q
    only_photos = client.get("/api/v1/photos?kind=photo", headers=headers_a).json()
    assert len(only_photos) == 2
    only_sketches = client.get("/api/v1/photos?kind=sketch", headers=headers_a).json()
    assert len(only_sketches) == 1
    all_items = client.get("/api/v1/photos?kind=all", headers=headers_a).json()
    assert len(all_items) == 3

    by_place = client.get(
        f"/api/v1/photos?kind=photo&place_id={place2['id']}",
        headers=headers_a,
    ).json()
    assert len(by_place) == 1
    assert by_place[0]["place_name"] == "Café Antigo"

    by_query = client.get("/api/v1/photos?kind=photo&q=mirante", headers=headers_a).json()
    assert len(by_query) == 1
    assert by_query[0]["id"] == p_data["id"]

    # 5. Edição PATCH
    patched = client.patch(
        f"/api/v1/photos/{p_data['id']}",
        headers=headers_a,
        json={
            "caption": "Pôr do sol dourado",
            "taken_date": "2025-07-21",
            "place_id": place2["id"],
        },
    )
    assert patched.status_code == 200
    assert patched.json()["caption"] == "Pôr do sol dourado"
    assert patched.json()["taken_date"] == "2025-07-21"
    assert patched.json()["place_name"] == "Café Antigo"

    # 6. Memories endpoint
    memories = client.get("/api/v1/photos/memories?kind=photo&limit=10", headers=headers_a)
    assert memories.status_code == 200
    assert len(memories.json()) == 2

    # 7. Delete
    deleted = client.delete(f"/api/v1/photos/{p_data['id']}", headers=headers_a)
    assert deleted.status_code == 204


def test_photo_context_cross_references_same_date(
    client: TestClient,
    headers_a: dict[str, str],
) -> None:
    target_date = "2026-06-12"
    up = client.post(
        "/api/v1/uploads",
        headers=headers_a,
        data={"kind": "post"},
        files={"file": ("jantar.jpg", _make_jpeg_bytes(), "image/jpeg")},
    ).json()

    place = client.post(
        "/api/v1/places",
        headers=headers_a,
        json={
            "name": "Bistrô da Esquina",
            "category": "restaurante",
            "status": "fomos",
            "visit_date": target_date,
        },
    ).json()

    client.post(
        "/api/v1/posts",
        headers=headers_a,
        json={
            "kind": "diary",
            "body": "Noite incrível no bistrô.",
            "taken_at": f"{target_date}T21:00:00Z",
        },
    )

    client.post(
        "/api/v1/milestones",
        headers=headers_a,
        json={
            "title": "Dia dos Namorados",
            "event_date": "2023-06-12",
            "kind": "recurring_annual",
        },
    )

    photo = client.post(
        "/api/v1/photos",
        headers=headers_a,
        json={
            "upload_id": up["id"],
            "caption": "Brinde de junho",
            "taken_date": target_date,
            "place_id": place["id"],
        },
    ).json()

    ctx = client.get(f"/api/v1/photos/{photo['id']}/context", headers=headers_a)
    assert ctx.status_code == 200
    data = ctx.json()
    assert data["taken_date"] == target_date
    assert len(data["posts"]) >= 1
    assert any(m["title"] == "Dia dos Namorados" for m in data["milestones"])
    assert any(pl["title"] == "Bistrô da Esquina" for pl in data["places"])
