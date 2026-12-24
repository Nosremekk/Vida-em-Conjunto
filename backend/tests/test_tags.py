from __future__ import annotations

import io
from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.config import Settings
from app.errors import AppError
from app.main import create_app
from app.routers import tags as tags_router


@pytest.fixture()
def tags_client(test_settings: Settings) -> Iterator[TestClient]:
    app = create_app(test_settings)
    paths = {getattr(route, "path", "") for route in app.routes}
    if "/api/v1/tags" not in paths:
        app.include_router(tags_router.router)
    with TestClient(app) as test_client:
        yield test_client


def _auth_headers(client: TestClient, username: str, password: str) -> dict[str, str]:
    resp = client.post(
        "/api/v1/auth/login",
        json={"username": username, "password": password},
    )
    assert resp.status_code == 200
    return {"Authorization": f"Bearer {resp.json()['access_token']}"}


def _upload_sample_png(client: TestClient, headers: dict[str, str]) -> str:
    buf = io.BytesIO()
    Image.new("RGB", (64, 64), color=(247, 244, 238)).save(buf, format="PNG")
    resp = client.post(
        "/api/v1/uploads",
        headers=headers,
        data={"kind": "post"},
        files={"file": ("foto.png", buf.getvalue(), "image/png")},
    )
    assert resp.status_code == 201
    return str(resp.json()["id"])


def test_normalize_tag_rules() -> None:
    assert tags_router.normalize_tag("#Viagem Praia") == "viagem-praia"
    assert tags_router.normalize_tag("  ##Café  Especial  ") == "café-especial"
    assert tags_router.normalize_tag("ano_2026-verão") == "ano_2026-verão"

    for invalid in ["", "   ", "#", "viagem!", "tag/invalida", "a" * 33]:
        with pytest.raises(AppError) as exc_info:
            tags_router.normalize_tag(invalid)
        assert exc_info.value.status_code == 422


def test_tags_crud_batch_and_ordering(tags_client: TestClient) -> None:
    headers = _auth_headers(tags_client, "alice", "senha-forte-alice")

    p1 = tags_client.post(
        "/api/v1/posts",
        headers=headers,
        json={"kind": "diary", "body": "Primeiro dia em Paraty."},
    ).json()
    p2 = tags_client.post(
        "/api/v1/posts",
        headers=headers,
        json={"kind": "note", "body": "Comprar passagens."},
    ).json()
    p3 = tags_client.post(
        "/api/v1/posts",
        headers=headers,
        json={"kind": "note", "body": "Sem etiqueta."},
    ).json()

    put1 = tags_client.put(
        f"/api/v1/tags/post/{p1['id']}",
        headers=headers,
        json={"tags": ["#Viagem", "Praia", "viagem", "Fim de Semana"]},
    )
    assert put1.status_code == 200
    assert put1.json() == {
        "entity_type": "post",
        "entity_id": p1["id"],
        "tags": ["fim-de-semana", "praia", "viagem"],
    }

    get1 = tags_client.get(f"/api/v1/tags/post/{p1['id']}", headers=headers)
    assert get1.status_code == 200
    assert get1.json()["tags"] == ["fim-de-semana", "praia", "viagem"]

    # Substituição atômica
    put1_replace = tags_client.put(
        f"/api/v1/tags/post/{p1['id']}",
        headers=headers,
        json={"tags": ["viagem", "paraty"]},
    )
    assert put1_replace.status_code == 200
    assert put1_replace.json()["tags"] == ["paraty", "viagem"]

    put2 = tags_client.put(
        f"/api/v1/tags/post/{p2['id']}",
        headers=headers,
        json={"tags": ["viagem"]},
    )
    assert put2.status_code == 200

    # Listagem ordenada por count DESC, tag ASC
    summary = tags_client.get("/api/v1/tags", headers=headers)
    assert summary.status_code == 200
    assert summary.json() == [
        {"tag": "viagem", "count": 2},
        {"tag": "paraty", "count": 1},
    ]

    # Busca em lote
    batch = tags_client.get(
        f"/api/v1/tags/by-entities?entity_type=post&ids={p1['id']},{p2['id']},{p3['id']}",
        headers=headers,
    )
    assert batch.status_code == 200
    assert batch.json() == {
        p1["id"]: ["paraty", "viagem"],
        p2["id"]: ["viagem"],
        p3["id"]: [],
    }


def test_tags_validation_and_404(tags_client: TestClient) -> None:
    headers = _auth_headers(tags_client, "alice", "senha-forte-alice")

    for entity_type in ("post", "photo", "item"):
        resp = tags_client.put(
            f"/api/v1/tags/{entity_type}/nao-existe-id",
            headers=headers,
            json={"tags": ["viagem"]},
        )
        assert resp.status_code == 404

    post = tags_client.post(
        "/api/v1/posts",
        headers=headers,
        json={"kind": "note", "body": "Teste de limite"},
    ).json()

    too_many = [f"tag{i}" for i in range(13)]
    resp_limit = tags_client.put(
        f"/api/v1/tags/post/{post['id']}",
        headers=headers,
        json={"tags": too_many},
    )
    assert resp_limit.status_code == 422

    resp_bad = tags_client.put(
        f"/api/v1/tags/post/{post['id']}",
        headers=headers,
        json={"tags": ["invalida!"]},
    )
    assert resp_bad.status_code == 422


def test_search_filter_by_tag_and_query(tags_client: TestClient) -> None:
    headers = _auth_headers(tags_client, "alice", "senha-forte-alice")

    post = tags_client.post(
        "/api/v1/posts",
        headers=headers,
        json={"kind": "diary", "body": "Caminhada na praia ao pôr do sol."},
    ).json()
    post_other = tags_client.post(
        "/api/v1/posts",
        headers=headers,
        json={"kind": "diary", "body": "Praia sem etiqueta."},
    ).json()

    upload_id = _upload_sample_png(tags_client, headers)
    photo = tags_client.post(
        "/api/v1/photos",
        headers=headers,
        json={"upload_id": upload_id, "caption": "Horizonte na praia", "kind": "photo"},
    ).json()

    cols = tags_client.get("/api/v1/collections", headers=headers).json()
    item = tags_client.post(
        f"/api/v1/collections/{cols[0]['id']}/items",
        headers=headers,
        json={"title": "Guia de viagem", "status": "planejado"},
    ).json()

    tags_client.put(
        f"/api/v1/tags/post/{post['id']}",
        headers=headers,
        json={"tags": ["viagem"]},
    )
    tags_client.put(
        f"/api/v1/tags/photo/{photo['id']}",
        headers=headers,
        json={"tags": ["#Viagem"]},
    )
    tags_client.put(
        f"/api/v1/tags/item/{item['id']}",
        headers=headers,
        json={"tags": ["viagem"]},
    )

    # Busca apenas por tag
    by_tag = tags_client.get("/api/v1/search?tag=viagem", headers=headers)
    assert by_tag.status_code == 200
    data = by_tag.json()
    assert data["tag"] == "viagem"
    assert data["total"] == 3
    assert [h["id"] for h in data["results"]["posts"]] == [post["id"]]
    assert [h["id"] for h in data["results"]["photos"]] == [photo["id"]]
    assert [h["id"] for h in data["results"]["items"]] == [item["id"]]
    assert data["results"]["places"] == []
    assert data["results"]["milestones"] == []

    # Busca combinando q + tag exclui post sem tag e item sem "praia"
    combined = tags_client.get("/api/v1/search?q=praia&tag=viagem", headers=headers)
    assert combined.status_code == 200
    cdata = combined.json()
    assert [h["id"] for h in cdata["results"]["posts"]] == [post["id"]]
    assert post_other["id"] not in [h["id"] for h in cdata["results"]["posts"]]
    assert [h["id"] for h in cdata["results"]["photos"]] == [photo["id"]]
    assert cdata["results"]["items"] == []

    # Busca sem q nem tag retorna vazio com todas as 5 chaves
    empty = tags_client.get("/api/v1/search", headers=headers)
    assert empty.status_code == 200
    edata = empty.json()
    assert edata["total"] == 0
    assert set(edata["results"].keys()) == {"posts", "photos", "items", "places", "milestones"}

    # Busca apenas por q inclui fotos
    by_q = tags_client.get("/api/v1/search?q=horizonte", headers=headers)
    assert by_q.status_code == 200
    assert [h["id"] for h in by_q.json()["results"]["photos"]] == [photo["id"]]

    # Tag inválida na busca -> 422
    bad_tag = tags_client.get("/api/v1/search?tag=ruim!", headers=headers)
    assert bad_tag.status_code == 422
