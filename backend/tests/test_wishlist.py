from __future__ import annotations

from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from app.routers.wishlist import router as wishlist_router


class RecordingWsManager:
    def __init__(self) -> None:
        self.events: list[dict[str, Any]] = []

    async def broadcast(
        self,
        *,
        event: str,
        payload: dict[str, Any],
        exclude_user_id: str | None = None,
    ) -> None:
        self.events.append(
            {
                "event": event,
                "payload": payload,
                "exclude_user_id": exclude_user_id,
            }
        )


@pytest.fixture()
def wishlist_app_and_client(
    test_settings: Settings,
) -> Iterator[tuple[TestClient, RecordingWsManager]]:
    app = create_app(test_settings)
    registered_paths = {getattr(route, "path", None) for route in app.routes}
    if "/api/v1/wishlist" not in registered_paths:
        app.include_router(wishlist_router)
    with TestClient(app) as test_client:
        recorder = RecordingWsManager()
        app.state.ws_manager = recorder
        yield test_client, recorder


@pytest.fixture()
def wl_headers_a(
    wishlist_app_and_client: tuple[TestClient, RecordingWsManager],
) -> dict[str, str]:
    client, _ = wishlist_app_and_client
    resp = client.post(
        "/api/v1/auth/login",
        json={"username": "alice", "password": "senha-forte-alice"},
    )
    assert resp.status_code == 200
    return {"Authorization": f"Bearer {resp.json()['access_token']}"}


@pytest.fixture()
def wl_headers_b(
    wishlist_app_and_client: tuple[TestClient, RecordingWsManager],
) -> dict[str, str]:
    client, _ = wishlist_app_and_client
    resp = client.post(
        "/api/v1/auth/login",
        json={"username": "bruno", "password": "senha-forte-bruno"},
    )
    assert resp.status_code == 200
    return {"Authorization": f"Bearer {resp.json()['access_token']}"}


def test_wishlist_requires_auth(
    wishlist_app_and_client: tuple[TestClient, RecordingWsManager],
) -> None:
    client, _ = wishlist_app_and_client
    resp = client.get("/api/v1/wishlist")
    assert resp.status_code == 401


def test_wishlist_crud_and_filters(
    wishlist_app_and_client: tuple[TestClient, RecordingWsManager],
    wl_headers_a: dict[str, str],
    wl_headers_b: dict[str, str],
) -> None:
    client, ws_recorder = wishlist_app_and_client

    # Criar item público para partner_b
    create_b = client.post(
        "/api/v1/wishlist",
        headers=wl_headers_a,
        json={
            "title": "Vinil de jazz",
            "for_role": "partner_b",
            "url": "https://loja.exemplo/vinil",
            "price_hint": "R$ 180",
            "notes": "Edição dupla se tiver",
            "is_secret": False,
        },
    )
    assert create_b.status_code == 201
    item_b = create_b.json()
    assert item_b["title"] == "Vinil de jazz"
    assert item_b["for_role"] == "partner_b"
    assert item_b["status"] == "aberto"
    assert item_b["is_secret"] is False
    assert item_b["author_display_name"] == "Alice"
    assert item_b["url"] == "https://loja.exemplo/vinil"
    assert len(ws_recorder.events) == 1
    assert ws_recorder.events[0]["event"] == "wishlist.updated"

    # Criar item público para ambos
    create_both = client.post(
        "/api/v1/wishlist",
        headers=wl_headers_b,
        json={
            "title": "Chaleira elétrica",
            "for_role": "both",
            "price_hint": "R$ 250",
        },
    )
    assert create_both.status_code == 201
    assert create_both.json()["author_display_name"] == "Bruno"
    assert len(ws_recorder.events) == 2

    # Listar todos
    all_items = client.get("/api/v1/wishlist", headers=wl_headers_b)
    assert all_items.status_code == 200
    assert len(all_items.json()) == 2

    # Filtro por for_role
    only_b = client.get("/api/v1/wishlist?for_role=partner_b", headers=wl_headers_a)
    assert only_b.status_code == 200
    assert [i["id"] for i in only_b.json()] == [item_b["id"]]

    # PATCH parcial: mudar status e limpar url/price_hint com null
    patched = client.patch(
        f"/api/v1/wishlist/{item_b['id']}",
        headers=wl_headers_b,
        json={"status": "comprado", "url": None, "price_hint": None},
    )
    assert patched.status_code == 200
    data = patched.json()
    assert data["status"] == "comprado"
    assert data["url"] is None
    assert data["price_hint"] is None
    assert data["notes"] == "Edição dupla se tiver"
    assert len(ws_recorder.events) == 3

    # Filtro por status
    bought = client.get("/api/v1/wishlist?status=comprado", headers=wl_headers_a)
    assert bought.status_code == 200
    assert [i["id"] for i in bought.json()] == [item_b["id"]]

    # DELETE público emite broadcast
    deleted = client.delete(f"/api/v1/wishlist/{item_b['id']}", headers=wl_headers_a)
    assert deleted.status_code == 204
    assert len(ws_recorder.events) == 4

    # DELETE inexistente -> 404
    missing = client.delete(f"/api/v1/wishlist/{item_b['id']}", headers=wl_headers_a)
    assert missing.status_code == 404
    assert missing.json()["error"]["code"] == "ITEM_NOT_FOUND"


def test_wishlist_url_and_title_validation(
    wishlist_app_and_client: tuple[TestClient, RecordingWsManager],
    wl_headers_a: dict[str, str],
) -> None:
    client, _ = wishlist_app_and_client

    for bad_url in [
        "javascript:alert(1)",
        "ftp://arquivos.local/item",
        "loja.com/produto",
        "data:text/html,<script>",
        "http://",
    ]:
        resp = client.post(
            "/api/v1/wishlist",
            headers=wl_headers_a,
            json={"title": "Item teste", "url": bad_url},
        )
        assert resp.status_code == 422, f"URL inválida aceita: {bad_url}"

    # Título em branco
    blank = client.post(
        "/api/v1/wishlist",
        headers=wl_headers_a,
        json={"title": "   "},
    )
    assert blank.status_code == 422

    # URL http:// válida é aceita
    ok_http = client.post(
        "/api/v1/wishlist",
        headers=wl_headers_a,
        json={"title": "Caneca artesanal", "url": "http://loja.local/caneca"},
    )
    assert ok_http.status_code == 201
    assert ok_http.json()["url"] == "http://loja.local/caneca"


def test_wishlist_secret_isolation_and_no_ws_broadcast(
    wishlist_app_and_client: tuple[TestClient, RecordingWsManager],
    wl_headers_a: dict[str, str],
    wl_headers_b: dict[str, str],
) -> None:
    client, ws_recorder = wishlist_app_and_client

    # Alice cria presente secreto para Bruno
    secret_resp = client.post(
        "/api/v1/wishlist",
        headers=wl_headers_a,
        json={
            "title": "Relógio de aniversário",
            "for_role": "partner_b",
            "price_hint": "R$ 450",
            "notes": "Esconder no armário",
            "is_secret": True,
        },
    )
    assert secret_resp.status_code == 201
    secret_id = secret_resp.json()["id"]
    assert secret_resp.json()["is_secret"] is True
    # Zero broadcasts para item secreto
    assert ws_recorder.events == []

    # Alice vê seu item secreto na lista geral e com secret_only=1
    a_list = client.get("/api/v1/wishlist", headers=wl_headers_a)
    assert a_list.status_code == 200
    assert [i["id"] for i in a_list.json()] == [secret_id]

    a_secret = client.get("/api/v1/wishlist?secret_only=1", headers=wl_headers_a)
    assert a_secret.status_code == 200
    assert [i["id"] for i in a_secret.json()] == [secret_id]

    # Bruno NÃO vê em GET geral, filtrado por role, status ou secret_only=1
    for query in [
        "/api/v1/wishlist",
        "/api/v1/wishlist?for_role=partner_b",
        "/api/v1/wishlist?status=aberto",
        "/api/v1/wishlist?secret_only=1",
    ]:
        b_list = client.get(query, headers=wl_headers_b)
        assert b_list.status_code == 200
        assert b_list.json() == [], f"Vazamento em {query}"

    # Bruno recebe 404 ITEM_NOT_FOUND ao tentar PATCH ou DELETE no item secreto de Alice
    b_patch = client.patch(
        f"/api/v1/wishlist/{secret_id}",
        headers=wl_headers_b,
        json={"status": "comprado"},
    )
    assert b_patch.status_code == 404
    assert b_patch.json()["error"]["code"] == "ITEM_NOT_FOUND"

    b_delete = client.delete(
        f"/api/v1/wishlist/{secret_id}",
        headers=wl_headers_b,
    )
    assert b_delete.status_code == 404
    assert b_delete.json()["error"]["code"] == "ITEM_NOT_FOUND"

    # Alice continua vendo e consegue atualizar sem emitir broadcast
    a_patch = client.patch(
        f"/api/v1/wishlist/{secret_id}",
        headers=wl_headers_a,
        json={"status": "comprado"},
    )
    assert a_patch.status_code == 200
    assert a_patch.json()["status"] == "comprado"
    assert ws_recorder.events == []

    # Revelar item secreto (secret -> public) também NÃO emite broadcast
    a_reveal = client.patch(
        f"/api/v1/wishlist/{secret_id}",
        headers=wl_headers_a,
        json={"is_secret": False},
    )
    assert a_reveal.status_code == 200
    assert a_reveal.json()["is_secret"] is False
    assert ws_recorder.events == []

    # Marcar público como secreto novamente NÃO emite broadcast
    a_hide = client.patch(
        f"/api/v1/wishlist/{secret_id}",
        headers=wl_headers_a,
        json={"is_secret": True},
    )
    assert a_hide.status_code == 200
    assert a_hide.json()["is_secret"] is True
    assert ws_recorder.events == []

    # Deletar item secreto NÃO emite broadcast
    a_del = client.delete(f"/api/v1/wishlist/{secret_id}", headers=wl_headers_a)
    assert a_del.status_code == 204
    assert ws_recorder.events == []
