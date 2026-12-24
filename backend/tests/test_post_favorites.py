from __future__ import annotations

from fastapi.testclient import TestClient


def test_post_favorites_toggle_filter_and_permissions(
    client: TestClient,
    headers_a: dict[str, str],
    headers_b: dict[str, str],
) -> None:
    # Parceiro A cria dois registros (um marcado para o widget e outro antigo para Neste Dia)
    post_a = client.post(
        "/api/v1/posts",
        headers=headers_a,
        json={
            "kind": "diary",
            "body": "Manhã ensolarada no parque.",
            "send_to_widget": True,
            "taken_at": "2024-06-15T10:00:00.000Z",
        },
    )
    assert post_a.status_code == 201
    post_a_data = post_a.json()
    assert post_a_data["is_favorite"] is False
    post_a_id = post_a_data["id"]

    # Parceiro B cria um recado
    post_b = client.post(
        "/api/v1/posts",
        headers=headers_b,
        json={"kind": "note", "body": "Café passado na cozinha."},
    )
    assert post_b.status_code == 201
    post_b_data = post_b.json()
    assert post_b_data["is_favorite"] is False
    post_b_id = post_b_data["id"]

    # Autor (A) consegue favoritar e desfavoritar o próprio post
    fav_by_author = client.patch(
        f"/api/v1/posts/{post_a_id}",
        headers=headers_a,
        json={"is_favorite": True},
    )
    assert fav_by_author.status_code == 200
    assert fav_by_author.json()["is_favorite"] is True

    unfav_by_author = client.patch(
        f"/api/v1/posts/{post_a_id}",
        headers=headers_a,
        json={"is_favorite": False},
    )
    assert unfav_by_author.status_code == 200
    assert unfav_by_author.json()["is_favorite"] is False

    # Parceiro (B) consegue favoritar o post do parceiro (A)
    fav_by_partner = client.patch(
        f"/api/v1/posts/{post_a_id}",
        headers=headers_b,
        json={"is_favorite": True},
    )
    assert fav_by_partner.status_code == 200
    assert fav_by_partner.json()["is_favorite"] is True
    assert fav_by_partner.json()["body"] == "Manhã ensolarada no parque."

    # Widget continua íntegro e com o autor original (partner_a)
    widget = client.get("/api/v1/widget/latest?slot=latest_any", headers=headers_a)
    assert widget.status_code == 200
    assert widget.json()["post"]["id"] == post_a_id
    assert widget.json()["post"]["author_role"] == "partner_a"

    # Filtro ?favorite=1 retorna apenas posts favoritados
    only_fav = client.get("/api/v1/posts?favorite=1", headers=headers_a)
    assert only_fav.status_code == 200
    assert only_fav.json()["total"] == 1
    assert only_fav.json()["items"][0]["id"] == post_a_id
    assert only_fav.json()["items"][0]["is_favorite"] is True

    # Filtro ?favorite=0 retorna apenas posts não favoritados
    non_fav = client.get("/api/v1/posts?favorite=0", headers=headers_a)
    assert non_fav.status_code == 200
    assert non_fav.json()["total"] == 1
    assert non_fav.json()["items"][0]["id"] == post_b_id

    # Endpoint /feed/on-this-day também expõe is_favorite
    on_this_day = client.get("/api/v1/feed/on-this-day?ref_date=2026-06-15", headers=headers_b)
    assert on_this_day.status_code == 200
    otd_items = on_this_day.json()
    assert len(otd_items) == 1
    assert otd_items[0]["id"] == post_a_id
    assert otd_items[0]["is_favorite"] is True

    # Parceiro (B) recebe 403 ao tentar editar body, send_to_widget, taken_at ou misto
    for forbidden_payload in (
        {"body": "Tentativa indevida"},
        {"send_to_widget": False},
        {"taken_at": "2025-01-01T00:00:00.000Z"},
        {"is_favorite": False, "body": "Alteração junto com favorito"},
    ):
        resp = client.patch(
            f"/api/v1/posts/{post_a_id}",
            headers=headers_b,
            json=forbidden_payload,
        )
        assert resp.status_code == 403

    # Parceiro (A) também pode desfavoritar o post do parceiro se (B) favoritar o próprio
    assert (
        client.patch(
            f"/api/v1/posts/{post_b_id}",
            headers=headers_a,
            json={"is_favorite": True},
        ).status_code
        == 200
    )
    all_fav = client.get("/api/v1/posts?favorite=1", headers=headers_b)
    assert all_fav.status_code == 200
    assert all_fav.json()["total"] == 2
