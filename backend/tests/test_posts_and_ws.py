from __future__ import annotations

import io

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from starlette.websockets import WebSocketDisconnect


def _upload_post_photo(client: TestClient, headers: dict[str, str]) -> str:
    buf = io.BytesIO()
    Image.new("RGB", (800, 600), color=(194, 142, 54)).save(buf, format="JPEG")
    resp = client.post(
        "/api/v1/uploads",
        headers=headers,
        data={"kind": "post"},
        files={"file": ("memoria.jpg", buf.getvalue(), "image/jpeg")},
    )
    assert resp.status_code == 201
    return resp.json()["id"]


def test_posts_crud_comments_and_author_protection(
    client: TestClient,
    headers_a: dict[str, str],
    headers_b: dict[str, str],
) -> None:
    photo_id = _upload_post_photo(client, headers_a)

    # Parceiro A cria post de diário com foto
    diary_resp = client.post(
        "/api/v1/posts",
        headers=headers_a,
        json={
            "kind": "diary",
            "body": "Café da manhã na varanda depois da chuva.",
            "photo_upload_id": photo_id,
            "taken_at": "2026-12-20T09:00:00.000Z",
        },
    )
    assert diary_resp.status_code == 201
    diary = diary_resp.json()
    assert diary["kind"] == "diary"
    assert diary["photo_url"] == f"/api/v1/uploads/{photo_id}"
    assert diary["send_to_widget"] is False

    # Parceiro B cria recado curto
    note_resp = client.post(
        "/api/v1/posts",
        headers=headers_b,
        json={"kind": "note", "body": "Não esquece o guarda-chuva hoje."},
    )
    assert note_resp.status_code == 201
    note = note_resp.json()
    assert note["author_role"] == "partner_b"

    # Filtros por kind e author_role
    notes_only = client.get(
        "/api/v1/posts?kind=note&author_role=partner_b",
        headers=headers_a,
    )
    assert notes_only.status_code == 200
    assert notes_only.json()["total"] == 1
    assert notes_only.json()["items"][0]["id"] == note["id"]

    # Parceiro B não pode editar nem excluir post de Parceiro A -> 403
    assert (
        client.patch(
            f"/api/v1/posts/{diary['id']}",
            headers=headers_b,
            json={"body": "Tentativa indevida"},
        ).status_code
        == 403
    )
    assert client.delete(f"/api/v1/posts/{diary['id']}", headers=headers_b).status_code == 403

    # Parceiro B comenta no post de Parceiro A
    comment_resp = client.post(
        f"/api/v1/posts/{diary['id']}/comments",
        headers=headers_b,
        json={"body": "Melhor domingo do mês."},
    )
    assert comment_resp.status_code == 201
    comment_id = comment_resp.json()["id"]

    detail = client.get(f"/api/v1/posts/{diary['id']}", headers=headers_a).json()
    assert detail["comments_count"] == 1
    assert detail["comments"][0]["id"] == comment_id

    # Parceiro A não pode deletar comentário do Parceiro B -> 403
    assert (
        client.delete(
            f"/api/v1/posts/{diary['id']}/comments/{comment_id}",
            headers=headers_a,
        ).status_code
        == 403
    )

    # Parceiro B deleta próprio comentário e Parceiro A deleta próprio post
    assert (
        client.delete(
            f"/api/v1/posts/{diary['id']}/comments/{comment_id}",
            headers=headers_b,
        ).status_code
        == 204
    )
    assert client.delete(f"/api/v1/posts/{diary['id']}", headers=headers_a).status_code == 204


def test_widget_state_updates_and_latest_endpoint(
    client: TestClient,
    headers_a: dict[str, str],
    headers_b: dict[str, str],
) -> None:
    # Antes de qualquer envio para widget, retorna post = null
    empty = client.get("/api/v1/widget/latest?slot=latest_any", headers=headers_a)
    assert empty.status_code == 200
    assert empty.json()["post"] is None

    # Parceiro A envia recado para widget
    post_a = client.post(
        "/api/v1/posts",
        headers=headers_a,
        json={
            "kind": "note",
            "body": "Passei na padaria e trouxe pão quente.",
            "send_to_widget": True,
        },
    ).json()

    latest_any = client.get("/api/v1/widget/latest?slot=latest_any", headers=headers_b).json()
    assert latest_any["post"]["id"] == post_a["id"]
    assert latest_any["post"]["author_role"] == "partner_a"

    # Parceiro B envia novo recado usando alias enviar_para_widget
    post_b = client.post(
        "/api/v1/posts",
        headers=headers_b,
        json={
            "kind": "note",
            "body": "Te espero às 19h.",
            "enviar_para_widget": True,
        },
    ).json()

    # latest_any aponta para B, mas latest_partner_a continua preservando A
    slot_any = client.get("/api/v1/widget/latest?slot=latest_any", headers=headers_a).json()
    slot_a = client.get("/api/v1/widget/latest?slot=latest_partner_a", headers=headers_a).json()
    slot_b = client.get("/api/v1/widget/latest?slot=latest_partner_b", headers=headers_a).json()

    assert slot_any["post"]["id"] == post_b["id"]
    assert slot_a["post"]["id"] == post_a["id"]
    assert slot_b["post"]["id"] == post_b["id"]

    # Registro e remoção de push token (push segue desativado por padrão)
    token_resp = client.post(
        "/api/v1/devices/push-token",
        headers=headers_b,
        json={
            "platform": "android",
            "push_token": "ExponentPushToken[test-token-12345]",
            "device_name": "Pixel 8",
        },
    )
    assert token_resp.status_code == 201
    token_id = token_resp.json()["id"]
    del_token = client.delete(f"/api/v1/devices/push-token/{token_id}", headers=headers_b)
    assert del_token.status_code == 204


def test_websocket_auth_and_realtime_events(
    client: TestClient,
    headers_a: dict[str, str],
    headers_b: dict[str, str],
) -> None:
    # Conexão com token inválido deve ser fechada com 4401
    with pytest.raises(WebSocketDisconnect) as exc_info:
        with client.websocket_connect("/ws/v1?token=token-invalido") as ws:
            ws.receive_json()
    assert exc_info.value.code == 4401

    # Conexão autenticada por primeiro frame auth + ping/pong
    token_b = headers_b["Authorization"].split(" ", 1)[1]
    with client.websocket_connect("/ws/v1") as ws_b:
        ws_b.send_json({"type": "auth", "token": token_b})
        ws_b.send_json({"event": "ping", "payload": {}})
        pong = ws_b.receive_json()
        assert pong["event"] == "pong"

        # Parceiro A cria recado com send_to_widget=true -> B recebe post.created e widget.updated
        created = client.post(
            "/api/v1/posts",
            headers=headers_a,
            json={
                "kind": "note",
                "body": "Lembrete ao vivo no widget!",
                "send_to_widget": True,
            },
        )
        assert created.status_code == 201
        post_id = created.json()["id"]

        ev1 = ws_b.receive_json()
        ev2 = ws_b.receive_json()
        assert ev1["event"] == "post.created"
        assert ev1["payload"]["post_id"] == post_id
        assert ev1["payload"]["kind"] == "note"
        assert ev2["event"] == "widget.updated"
        assert ev2["payload"]["post_id"] == post_id
        assert ev2["payload"]["slot"] == "latest_any"
