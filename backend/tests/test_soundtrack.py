from __future__ import annotations

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from app.routers.soundtrack import router as soundtrack_router


@pytest.fixture()
def soundtrack_client(test_settings: Settings) -> Iterator[TestClient]:
    app = create_app(test_settings)
    registered_paths = {getattr(route, "path", None) for route in app.routes}
    if "/api/v1/soundtrack" not in registered_paths:
        app.include_router(soundtrack_router)
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture()
def soundtrack_headers_a(soundtrack_client: TestClient) -> dict[str, str]:
    resp = soundtrack_client.post(
        "/api/v1/auth/login",
        json={"username": "alice", "password": "senha-forte-alice"},
    )
    assert resp.status_code == 200
    return {"Authorization": f"Bearer {resp.json()['access_token']}"}


@pytest.fixture()
def soundtrack_headers_b(soundtrack_client: TestClient) -> dict[str, str]:
    resp = soundtrack_client.post(
        "/api/v1/auth/login",
        json={"username": "bruno", "password": "senha-forte-bruno"},
    )
    assert resp.status_code == 200
    return {"Authorization": f"Bearer {resp.json()['access_token']}"}


def test_soundtrack_requires_auth(soundtrack_client: TestClient) -> None:
    resp = soundtrack_client.get("/api/v1/soundtrack")
    assert resp.status_code == 401


def test_soundtrack_crud_and_partner_favorite(
    soundtrack_client: TestClient,
    soundtrack_headers_a: dict[str, str],
    soundtrack_headers_b: dict[str, str],
) -> None:
    # Criar música (201)
    created = soundtrack_client.post(
        "/api/v1/soundtrack",
        headers=soundtrack_headers_a,
        json={
            "title": "Construção",
            "artist": "Chico Buarque",
            "link_url": "https://open.spotify.com/track/12345",
            "memory_date": "2024-06-12",
            "why_note": "Tocou na nossa primeira viagem de carro.",
        },
    )
    assert created.status_code == 201
    track = created.json()
    track_id = track["id"]
    assert track["title"] == "Construção"
    assert track["artist"] == "Chico Buarque"
    assert track["link_url"] == "https://open.spotify.com/track/12345"
    assert track["memory_date"] == "2024-06-12"
    assert track["why_note"] == "Tocou na nossa primeira viagem de carro."
    assert track["is_favorite"] is False
    assert track["author_display_name"] == "Alice"
    assert track["author_role"] == "partner_a"

    # Parceiro B pode favoritar e editar a mesma música
    favorited = soundtrack_client.patch(
        f"/api/v1/soundtrack/{track_id}",
        headers=soundtrack_headers_b,
        json={"is_favorite": True},
    )
    assert favorited.status_code == 200
    fav_data = favorited.json()
    assert fav_data["is_favorite"] is True
    assert fav_data["title"] == "Construção"
    assert fav_data["author_display_name"] == "Alice"
    assert fav_data["author_role"] == "partner_a"

    # Editar parcialmente e limpar campos opcionais com null
    patched = soundtrack_client.patch(
        f"/api/v1/soundtrack/{track_id}",
        headers=soundtrack_headers_a,
        json={
            "title": "Construção (Ao Vivo)",
            "link_url": None,
            "memory_date": None,
            "why_note": None,
        },
    )
    assert patched.status_code == 200
    p_data = patched.json()
    assert p_data["title"] == "Construção (Ao Vivo)"
    assert p_data["artist"] == "Chico Buarque"
    assert p_data["link_url"] is None
    assert p_data["memory_date"] is None
    assert p_data["why_note"] is None
    assert p_data["is_favorite"] is True

    # Listar
    listed = soundtrack_client.get("/api/v1/soundtrack", headers=soundtrack_headers_b)
    assert listed.status_code == 200
    assert len(listed.json()) == 1
    assert listed.json()[0]["id"] == track_id

    # Remover (204)
    deleted = soundtrack_client.delete(
        f"/api/v1/soundtrack/{track_id}",
        headers=soundtrack_headers_b,
    )
    assert deleted.status_code == 204

    # 404 para ID inexistente em PATCH e DELETE
    missing_patch = soundtrack_client.patch(
        f"/api/v1/soundtrack/{track_id}",
        headers=soundtrack_headers_a,
        json={"is_favorite": False},
    )
    assert missing_patch.status_code == 404

    missing_delete = soundtrack_client.delete(
        f"/api/v1/soundtrack/{track_id}",
        headers=soundtrack_headers_a,
    )
    assert missing_delete.status_code == 404

    # Lista vazia após exclusão
    after = soundtrack_client.get("/api/v1/soundtrack", headers=soundtrack_headers_a)
    assert after.status_code == 200
    assert after.json() == []


@pytest.mark.parametrize(
    "bad_url",
    [
        "ftp://example.com/song.mp3",
        "spotify:track:12345",
        "javascript:alert(1)",
        "not-a-url",
        "https://",
        "http://",
    ],
)
def test_soundtrack_invalid_url_returns_422(
    soundtrack_client: TestClient,
    soundtrack_headers_a: dict[str, str],
    bad_url: str,
) -> None:
    resp = soundtrack_client.post(
        "/api/v1/soundtrack",
        headers=soundtrack_headers_a,
        json={
            "title": "Faixa Teste",
            "artist": "Artista Teste",
            "link_url": bad_url,
        },
    )
    assert resp.status_code == 422


@pytest.mark.parametrize(
    "bad_date",
    [
        "2026-13-45",
        "2026-02-30",
        "24/12/2026",
        "2026-1-5",
        "data-invalida",
    ],
)
def test_soundtrack_invalid_date_returns_422(
    soundtrack_client: TestClient,
    soundtrack_headers_a: dict[str, str],
    bad_date: str,
) -> None:
    resp = soundtrack_client.post(
        "/api/v1/soundtrack",
        headers=soundtrack_headers_a,
        json={
            "title": "Faixa Teste",
            "artist": "Artista Teste",
            "memory_date": bad_date,
        },
    )
    assert resp.status_code == 422


def test_soundtrack_blank_required_fields_and_patch_validation(
    soundtrack_client: TestClient,
    soundtrack_headers_a: dict[str, str],
) -> None:
    blank_title = soundtrack_client.post(
        "/api/v1/soundtrack",
        headers=soundtrack_headers_a,
        json={"title": "   ", "artist": "Gal Costa"},
    )
    assert blank_title.status_code == 422

    blank_artist = soundtrack_client.post(
        "/api/v1/soundtrack",
        headers=soundtrack_headers_a,
        json={"title": "Baby", "artist": "   "},
    )
    assert blank_artist.status_code == 422

    created = soundtrack_client.post(
        "/api/v1/soundtrack",
        headers=soundtrack_headers_a,
        json={"title": "Baby", "artist": "Gal Costa"},
    )
    assert created.status_code == 201
    track_id = created.json()["id"]

    bad_patch_url = soundtrack_client.patch(
        f"/api/v1/soundtrack/{track_id}",
        headers=soundtrack_headers_a,
        json={"link_url": "ftp://invalid.example/track"},
    )
    assert bad_patch_url.status_code == 422

    bad_patch_date = soundtrack_client.patch(
        f"/api/v1/soundtrack/{track_id}",
        headers=soundtrack_headers_a,
        json={"memory_date": "2025-99-01"},
    )
    assert bad_patch_date.status_code == 422


def test_soundtrack_filter_favorite_search_and_ordering(
    soundtrack_client: TestClient,
    soundtrack_headers_a: dict[str, str],
    soundtrack_headers_b: dict[str, str],
) -> None:
    t1 = soundtrack_client.post(
        "/api/v1/soundtrack",
        headers=soundtrack_headers_a,
        json={
            "title": "Águas de Março",
            "artist": "Elis Regina e Tom Jobim",
            "memory_date": "2023-03-10",
            "why_note": "Chuva na varanda do apartamento.",
            "is_favorite": False,
        },
    ).json()

    t2 = soundtrack_client.post(
        "/api/v1/soundtrack",
        headers=soundtrack_headers_b,
        json={
            "title": "Tempo Perdido",
            "artist": "Legião Urbana",
            "memory_date": "2025-01-15",
            "why_note": "Estrada para a serra 100% vazia.",
            "is_favorite": False,
        },
    ).json()

    t3 = soundtrack_client.post(
        "/api/v1/soundtrack",
        headers=soundtrack_headers_a,
        json={
            "title": "Sozinho",
            "artist": "Caetano Veloso",
            "memory_date": "2024-02-20",
            "why_note": "Jantar de sábado à noite.",
            "is_favorite": True,
        },
    ).json()

    t4 = soundtrack_client.post(
        "/api/v1/soundtrack",
        headers=soundtrack_headers_b,
        json={
            "title": "Preciso Me Encontrar",
            "artist": "Cartola",
            "why_note": "Domingo de vinil.",
            "is_favorite": False,
        },
    ).json()

    # Ordenação: favoritas primeiro, depois memory_date DESC (nulos por último)
    all_tracks = soundtrack_client.get(
        "/api/v1/soundtrack",
        headers=soundtrack_headers_a,
    ).json()
    assert [item["id"] for item in all_tracks] == [t3["id"], t2["id"], t1["id"], t4["id"]]

    # Filtro ?favorite=1
    favs = soundtrack_client.get(
        "/api/v1/soundtrack?favorite=1",
        headers=soundtrack_headers_a,
    ).json()
    assert [item["id"] for item in favs] == [t3["id"]]

    # Busca por título (case-insensitive)
    by_title = soundtrack_client.get(
        "/api/v1/soundtrack?q=sozinho",
        headers=soundtrack_headers_a,
    ).json()
    assert [item["id"] for item in by_title] == [t3["id"]]

    # Busca por artista
    by_artist = soundtrack_client.get(
        "/api/v1/soundtrack?q=cartola",
        headers=soundtrack_headers_a,
    ).json()
    assert [item["id"] for item in by_artist] == [t4["id"]]

    # Busca por why_note
    by_note = soundtrack_client.get(
        "/api/v1/soundtrack?q=varanda",
        headers=soundtrack_headers_a,
    ).json()
    assert [item["id"] for item in by_note] == [t1["id"]]

    # Busca literal com caractere '%' escapado corretamente
    by_percent = soundtrack_client.get(
        "/api/v1/soundtrack?q=100%25",
        headers=soundtrack_headers_a,
    ).json()
    assert [item["id"] for item in by_percent] == [t2["id"]]

    # Busca combinada com ?favorite=1
    combined_empty = soundtrack_client.get(
        "/api/v1/soundtrack?favorite=1&q=cartola",
        headers=soundtrack_headers_a,
    ).json()
    assert combined_empty == []
