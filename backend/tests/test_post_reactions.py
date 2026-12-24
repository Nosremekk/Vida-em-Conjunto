from __future__ import annotations

from fastapi.testclient import TestClient


def test_post_reactions_toggle_batch_and_ws(
    client: TestClient,
    headers_a: dict[str, str],
    headers_b: dict[str, str],
) -> None:
    me_a = client.get("/api/v1/auth/me", headers=headers_a).json()["user"]
    me_b = client.get("/api/v1/auth/me", headers=headers_b).json()["user"]

    post_resp = client.post(
        "/api/v1/posts",
        headers=headers_a,
        json={
            "kind": "diary",
            "body": "Piquenique no final da tarde.",
            "taken_at": "2024-06-15T17:00:00.000Z",
        },
    )
    assert post_resp.status_code == 201
    post_data = post_resp.json()
    post_id = post_data["id"]
    assert post_data["reactions"] == []

    # Post inexistente e kind inválido
    assert (
        client.post(
            "/api/v1/posts/nao-existe/reactions",
            headers=headers_a,
            json={"kind": "heart"},
        ).status_code
        == 404
    )
    assert (
        client.post(
            f"/api/v1/posts/{post_id}/reactions",
            headers=headers_a,
            json={"kind": "clap"},
        ).status_code
        == 422
    )

    token_b = headers_b["Authorization"].split(" ", 1)[1]
    with client.websocket_connect("/ws/v1") as ws_b:
        ws_b.send_json({"type": "auth", "token": token_b})
        ws_b.send_json({"event": "ping", "payload": {}})
        assert ws_b.receive_json()["event"] == "pong"

        # A reage com heart
        r1 = client.post(
            f"/api/v1/posts/{post_id}/reactions",
            headers=headers_a,
            json={"kind": "heart"},
        )
        assert r1.status_code == 200
        assert r1.json() == [
            {
                "kind": "heart",
                "count": 1,
                "reacted_by_me": True,
                "user_ids": [me_a["id"]],
            }
        ]
        ev = ws_b.receive_json()
        assert ev["event"] == "post.updated"
        assert ev["payload"]["post_id"] == post_id

        # B também reage com heart e com bookmark
        r2 = client.post(
            f"/api/v1/posts/{post_id}/reactions",
            headers=headers_b,
            json={"kind": "heart"},
        )
        assert r2.status_code == 200
        assert r2.json() == [
            {
                "kind": "heart",
                "count": 2,
                "reacted_by_me": True,
                "user_ids": [me_a["id"], me_b["id"]],
            }
        ]
        assert ws_b.receive_json()["event"] == "post.updated"

        r3 = client.post(
            f"/api/v1/posts/{post_id}/reactions",
            headers=headers_b,
            json={"kind": "bookmark"},
        )
        assert r3.status_code == 200
        assert [x["kind"] for x in r3.json()] == ["heart", "bookmark"]
        assert ws_b.receive_json()["event"] == "post.updated"

    # A consulta GET /posts -> heart reacted_by_me=True, bookmark reacted_by_me=False
    feed_a = client.get("/api/v1/posts", headers=headers_a)
    assert feed_a.status_code == 200
    item_a = feed_a.json()["items"][0]
    assert item_a["id"] == post_id
    by_kind_a = {r["kind"]: r for r in item_a["reactions"]}
    assert by_kind_a["heart"]["count"] == 2
    assert by_kind_a["heart"]["reacted_by_me"] is True
    assert by_kind_a["bookmark"]["count"] == 1
    assert by_kind_a["bookmark"]["reacted_by_me"] is False

    # PATCH de favorito preserva reactions na resposta
    fav_resp = client.patch(
        f"/api/v1/posts/{post_id}",
        headers=headers_b,
        json={"is_favorite": True},
    )
    assert fav_resp.status_code == 200
    assert {r["kind"] for r in fav_resp.json()["reactions"]} == {"heart", "bookmark"}

    # GET /posts/{id} também inclui reactions
    detail = client.get(f"/api/v1/posts/{post_id}", headers=headers_b).json()
    assert {r["kind"] for r in detail["reactions"]} == {"heart", "bookmark"}

    # GET /feed/on-this-day também inclui reactions
    otd = client.get("/api/v1/feed/on-this-day?ref_date=2026-06-15", headers=headers_a).json()
    assert len(otd) == 1
    assert {r["kind"] for r in otd[0]["reactions"]} == {"heart", "bookmark"}

    # A adiciona quote e remove heart
    assert (
        client.post(
            f"/api/v1/posts/{post_id}/reactions",
            headers=headers_a,
            json={"kind": "quote"},
        ).status_code
        == 200
    )
    after_toggle_off = client.post(
        f"/api/v1/posts/{post_id}/reactions",
        headers=headers_a,
        json={"kind": "heart"},
    )
    assert after_toggle_off.status_code == 200
    by_kind_after = {r["kind"]: r for r in after_toggle_off.json()}
    assert by_kind_after["heart"]["count"] == 1
    assert by_kind_after["heart"]["reacted_by_me"] is False
    assert by_kind_after["heart"]["user_ids"] == [me_b["id"]]
    assert by_kind_after["quote"]["count"] == 1
    assert by_kind_after["quote"]["reacted_by_me"] is True

    # B remove heart -> kind heart desaparece da lista
    removed_all_hearts = client.post(
        f"/api/v1/posts/{post_id}/reactions",
        headers=headers_b,
        json={"kind": "heart"},
    )
    assert removed_all_hearts.status_code == 200
    assert all(r["kind"] != "heart" for r in removed_all_hearts.json())


def test_pin_post_to_widget_updates_slots_and_preserves_created_at(
    client: TestClient,
    headers_a: dict[str, str],
    headers_b: dict[str, str],
) -> None:
    # Post antigo de A sem send_to_widget
    old_post = client.post(
        "/api/v1/posts",
        headers=headers_a,
        json={"kind": "note", "body": "Lembrança boa daquela viagem."},
    ).json()
    old_id = old_post["id"]
    old_created_at = old_post["created_at"]

    # Post mais novo de B enviado ao widget
    newer_post = client.post(
        "/api/v1/posts",
        headers=headers_b,
        json={
            "kind": "note",
            "body": "Recado mais recente.",
            "send_to_widget": True,
        },
    ).json()
    assert (
        client.get("/api/v1/widget/latest?slot=latest_any", headers=headers_a).json()["post"]["id"]
        == newer_post["id"]
    )

    # Pin de post inexistente -> 404
    assert (
        client.post("/api/v1/posts/nao-existe/pin-widget", headers=headers_b).status_code == 404
    )

    token_a = headers_a["Authorization"].split(" ", 1)[1]
    with client.websocket_connect("/ws/v1") as ws_a:
        ws_a.send_json({"type": "auth", "token": token_a})
        ws_a.send_json({"event": "ping", "payload": {}})
        assert ws_a.receive_json()["event"] == "pong"

        # Parceiro B lembra o post antigo de A no widget
        pin_resp = client.post(f"/api/v1/posts/{old_id}/pin-widget", headers=headers_b)
        assert pin_resp.status_code == 200
        pinned_widget = pin_resp.json()
        assert pinned_widget["slot"] == "latest_any"
        assert pinned_widget["post"]["id"] == old_id
        assert pinned_widget["post"]["author_role"] == "partner_a"

        ev = ws_a.receive_json()
        assert ev["event"] == "widget.updated"
        assert ev["payload"]["slot"] == "latest_any"
        assert ev["payload"]["post_id"] == old_id

    # latest_any e latest_partner_a apontam para o post de A; latest_partner_b segue com B
    slot_any = client.get("/api/v1/widget/latest?slot=latest_any", headers=headers_a).json()
    slot_a = client.get("/api/v1/widget/latest?slot=latest_partner_a", headers=headers_a).json()
    slot_b = client.get("/api/v1/widget/latest?slot=latest_partner_b", headers=headers_a).json()
    assert slot_any["post"]["id"] == old_id
    assert slot_a["post"]["id"] == old_id
    assert slot_b["post"]["id"] == newer_post["id"]

    # created_at do post não foi alterado
    refreshed = client.get(f"/api/v1/posts/{old_id}", headers=headers_a).json()
    assert refreshed["created_at"] == old_created_at
