from __future__ import annotations

import io

from fastapi.testclient import TestClient
from PIL import Image


def _make_jpeg_bytes(color: tuple[int, int, int] = (180, 120, 90)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (64, 64), color).save(buf, format="JPEG")
    return buf.getvalue()


def test_favorites_in_photos_and_collections(
    client: TestClient, headers_a: dict[str, str]
) -> None:
    headers = headers_a

    # 1) Favoritos em Fotos
    up1 = client.post(
        "/api/v1/uploads",
        headers=headers,
        data={"kind": "post"},
        files={"file": ("p1.jpg", _make_jpeg_bytes((120, 90, 70)), "image/jpeg")},
    )
    assert up1.status_code == 201
    up2 = client.post(
        "/api/v1/uploads",
        headers=headers,
        data={"kind": "post"},
        files={"file": ("p2.jpg", _make_jpeg_bytes((90, 120, 140)), "image/jpeg")},
    )
    assert up2.status_code == 201

    ph1 = client.post(
        "/api/v1/photos",
        headers=headers,
        json={"upload_id": up1.json()["id"], "caption": "Foto 1", "taken_date": "2026-12-10"},
    )
    assert ph1.status_code == 201
    assert ph1.json()["is_favorite"] is False

    ph2 = client.post(
        "/api/v1/photos",
        headers=headers,
        json={"upload_id": up2.json()["id"], "caption": "Foto 2", "taken_date": "2026-12-11"},
    )
    assert ph2.status_code == 201

    patched_ph = client.patch(
        f"/api/v1/photos/{ph1.json()['id']}",
        headers=headers,
        json={"is_favorite": True},
    )
    assert patched_ph.status_code == 200
    assert patched_ph.json()["is_favorite"] is True

    fav_photos = client.get("/api/v1/photos?favorite=1", headers=headers)
    assert fav_photos.status_code == 200
    assert [p["id"] for p in fav_photos.json()] == [ph1.json()["id"]]

    # 2) Favoritos na Estante (collection_items)
    col = client.post(
        "/api/v1/collections",
        headers=headers,
        json={"name": "Filmes Fav", "kind": "movie"},
    )
    assert col.status_code == 201
    col_id = col.json()["id"]

    it1 = client.post(
        f"/api/v1/collections/{col_id}/items",
        headers=headers,
        json={"title": "In the Mood for Love", "status": "concluido"},
    )
    assert it1.status_code == 201
    assert it1.json()["is_favorite"] is False

    it2 = client.post(
        f"/api/v1/collections/{col_id}/items",
        headers=headers,
        json={"title": "Outro Filme", "status": "planejado"},
    )
    assert it2.status_code == 201

    patched_it = client.patch(
        f"/api/v1/items/{it1.json()['id']}",
        headers=headers,
        json={"is_favorite": True},
    )
    assert patched_it.status_code == 200
    assert patched_it.json()["is_favorite"] is True

    col_favs = client.get(f"/api/v1/collections/{col_id}/items?favorite=1", headers=headers)
    assert col_favs.status_code == 200
    assert [i["id"] for i in col_favs.json()["items"]] == [it1.json()["id"]]

    all_favs = client.get("/api/v1/items/favorites", headers=headers)
    assert all_favs.status_code == 200
    assert [i["id"] for i in all_favs.json()["items"]] == [it1.json()["id"]]


def test_retrospectives_includes_photos_milestones_and_timeline(
    client: TestClient, headers_a: dict[str, str]
) -> None:
    headers = headers_a

    # Cria foto, post e marco em dezembro de 2026
    up = client.post(
        "/api/v1/uploads",
        headers=headers,
        data={"kind": "post"},
        files={"file": ("dez.jpg", _make_jpeg_bytes((150, 110, 90)), "image/jpeg")},
    )
    assert up.status_code == 201

    ph = client.post(
        "/api/v1/photos",
        headers=headers,
        json={
            "upload_id": up.json()["id"],
            "caption": "Jantar de dezembro",
            "taken_date": "2026-12-15",
            "share_to_feed": True,
        },
    )
    assert ph.status_code == 201

    ms = client.post(
        "/api/v1/milestones",
        headers=headers,
        json={
            "title": "Aniversário de namoro",
            "event_date": "2024-12-18",
            "kind": "recurring_annual",
        },
    )
    assert ms.status_code == 201

    retro = client.get(
        "/api/v1/retrospectives?period=monthly&ref_date=2026-12-21",
        headers=headers,
    )
    assert retro.status_code == 200
    data = retro.json()

    assert len(data["photos"]) >= 1
    assert data["photos"][0]["caption"] == "Jantar de dezembro"

    assert len(data["milestones"]) >= 1
    assert any(m["title"] == "Aniversário de namoro" for m in data["milestones"])

    assert len(data["timeline"]) >= 1
    total_photos_in_tl = sum(w["photos_count"] for w in data["timeline"])
    total_ms_in_tl = sum(w["milestones_count"] for w in data["timeline"])
    assert total_photos_in_tl >= 1
    assert total_ms_in_tl >= 1
