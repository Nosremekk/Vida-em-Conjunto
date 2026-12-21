from __future__ import annotations

import io

from fastapi.testclient import TestClient
from PIL import Image


def _upload_cover(client: TestClient, headers: dict[str, str]) -> str:
    buf = io.BytesIO()
    Image.new("RGB", (400, 600), color=(74, 107, 130)).save(buf, format="PNG")
    resp = client.post(
        "/api/v1/uploads",
        headers=headers,
        data={"kind": "cover"},
        files={"file": ("poster.png", buf.getvalue(), "image/png")},
    )
    assert resp.status_code == 201
    return resp.json()["id"]


def test_collections_crud_and_custom_category(
    client: TestClient,
    headers_a: dict[str, str],
) -> None:
    # Seed inicial cria coleções padrão
    listed = client.get("/api/v1/collections", headers=headers_a)
    assert listed.status_code == 200
    slugs = {c["slug"] for c in listed.json()}
    assert {"filmes", "series", "livros", "albuns"}.issubset(slugs)

    # Criar coleção livre customizada ("Melhores piadas do mês")
    created = client.post(
        "/api/v1/collections",
        headers=headers_a,
        json={
            "name": "Melhores piadas do mês",
            "description": "Ranking interno de piadas inesquecíveis.",
            "kind": "joke",
            "icon_name": "smile",
            "metadata_schema": {
                "type": "object",
                "required": ["month_ref"],
                "properties": {
                    "month_ref": {"type": "string"},
                    "told_by": {"type": "string", "enum": ["partner_a", "partner_b"]},
                    "context": {"type": "string"},
                },
            },
        },
    )
    assert created.status_code == 201
    col = created.json()
    assert col["slug"] == "melhores-piadas-do-mes"
    assert col["kind"] == "joke"
    assert col["counts"]["total"] == 0

    # Slug duplicado -> 409
    dup = client.post(
        "/api/v1/collections",
        headers=headers_a,
        json={"name": "Melhores piadas do mês", "kind": "joke"},
    )
    assert dup.status_code == 409

    # Arquivar e filtrar
    patched = client.patch(
        f"/api/v1/collections/{col['id']}",
        headers=headers_a,
        json={"is_archived": True, "description": "Arquivo 2026"},
    )
    assert patched.status_code == 200
    assert patched.json()["is_archived"] is True

    active_only = client.get("/api/v1/collections", headers=headers_a).json()
    assert all(c["id"] != col["id"] for c in active_only)

    with_archived = client.get(
        "/api/v1/collections?include_archived=true",
        headers=headers_a,
    ).json()
    assert any(c["id"] == col["id"] for c in with_archived)

    # Remover coleção
    deleted = client.delete(f"/api/v1/collections/{col['id']}", headers=headers_a)
    assert deleted.status_code == 204
    assert client.get(f"/api/v1/collections/{col['id']}", headers=headers_a).status_code == 404


def test_items_crud_metadata_validation_and_planner(
    client: TestClient,
    headers_a: dict[str, str],
) -> None:
    cols = client.get("/api/v1/collections", headers=headers_a).json()
    movies = next(c for c in cols if c["slug"] == "filmes")
    cover_id = _upload_cover(client, headers_a)

    # Metadata incompatível com schema (year como texto) -> 422
    invalid_meta = client.post(
        f"/api/v1/collections/{movies['id']}/items",
        headers=headers_a,
        json={
            "title": "Past Lives",
            "status": "concluido",
            "metadata": {"year": "dois mil e vinte e tres"},
        },
    )
    assert invalid_meta.status_code == 422
    assert invalid_meta.json()["error"]["code"] == "METADATA_VALIDATION_ERROR"

    # Criar item concluído com capa
    done_resp = client.post(
        f"/api/v1/collections/{movies['id']}/items",
        headers=headers_a,
        json={
            "title": "Past Lives",
            "subtitle": "Celine Song",
            "status": "concluido",
            "metadata": {"year": 2023, "director": "Celine Song", "runtime_min": 106},
            "cover_upload_id": cover_id,
            "rating_a": 9.5,
            "consumed_at": "2026-12-10",
        },
    )
    assert done_resp.status_code == 201
    done_item = done_resp.json()
    assert done_item["cover_url"] == f"/api/v1/uploads/{cover_id}"
    assert done_item["rating_avg"] == 9.5

    # Criar item planejado
    plan_resp = client.post(
        f"/api/v1/collections/{movies['id']}/items",
        headers=headers_a,
        json={
            "title": "Anatomy of a Fall",
            "subtitle": "Justine Triet",
            "status": "planejado",
            "metadata": {"year": 2023},
            "planned_for": "2026-12-28",
        },
    )
    assert plan_resp.status_code == 201
    plan_item = plan_resp.json()

    # Upload referenciado como capa não pode ser deletado -> 409
    assert client.delete(f"/api/v1/uploads/{cover_id}", headers=headers_a).status_code == 409

    # Planejador lista apenas planejado / em_andamento
    planner = client.get("/api/v1/planner", headers=headers_a)
    assert planner.status_code == 200
    planner_ids = [i["id"] for i in planner.json()["items"]]
    assert plan_item["id"] in planner_ids
    assert done_item["id"] not in planner_ids

    # Busca textual na coleção
    search = client.get(
        f"/api/v1/collections/{movies['id']}/items?q=Celine",
        headers=headers_a,
    )
    assert search.status_code == 200
    assert search.json()["total"] == 1
    assert search.json()["items"][0]["id"] == done_item["id"]


def test_partner_ratings_stats_history_and_cross_edit_block(
    client: TestClient,
    headers_a: dict[str, str],
    headers_b: dict[str, str],
) -> None:
    cols = client.get("/api/v1/collections", headers=headers_a).json()
    books = next(c for c in cols if c["slug"] == "livros")

    # Parceiro A não pode criar item já preenchendo nota do Parceiro B -> 403
    bad_create = client.post(
        f"/api/v1/collections/{books['id']}/items",
        headers=headers_a,
        json={
            "title": "A Hora da Estrela",
            "status": "concluido",
            "rating_b": 8.0,
        },
    )
    assert bad_create.status_code == 403
    assert bad_create.json()["error"]["code"] == "FORBIDDEN_PARTNER_FIELD"

    # Parceiro A cria com sua própria nota e resenha
    created = client.post(
        f"/api/v1/collections/{books['id']}/items",
        headers=headers_a,
        json={
            "title": "A Hora da Estrela",
            "subtitle": "Clarice Lispector",
            "status": "concluido",
            "metadata": {"author": "Clarice Lispector", "pages": 88, "format": "fisico"},
            "rating_a": 9.5,
            "review_a": "Curto e cortante.",
        },
    )
    assert created.status_code == 201
    item_id = created.json()["id"]
    assert created.json()["rating_avg"] == 9.5
    assert created.json()["rating_diff"] is None

    # Parceiro B tenta alterar nota/resenha do Parceiro A -> 403
    cross_edit = client.patch(
        f"/api/v1/items/{item_id}",
        headers=headers_b,
        json={"rating_a": 5.0},
    )
    assert cross_edit.status_code == 403
    assert cross_edit.json()["error"]["code"] == "FORBIDDEN_PARTNER_FIELD"

    # Parceiro B registra sua própria nota e resenha
    rated_b = client.patch(
        f"/api/v1/items/{item_id}",
        headers=headers_b,
        json={"rating_b": 7.5, "review_b": "Gostei muito do estilo, mas prefiro outros dela."},
    )
    assert rated_b.status_code == 200
    data = rated_b.json()
    assert data["rating_a"] == 9.5
    assert data["rating_b"] == 7.5
    assert data["rating_avg"] == 8.5
    assert data["rating_diff"] == 2.0

    # Histórico registra criação e atualização
    history = client.get(f"/api/v1/items/{item_id}/history", headers=headers_a)
    assert history.status_code == 200
    actions = [h["action"] for h in history.json()]
    assert "created" in actions
    assert len(actions) == 2
