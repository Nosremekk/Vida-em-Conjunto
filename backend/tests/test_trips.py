from __future__ import annotations

import io
from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.config import Settings
from app.db import get_db_connection
from app.main import create_app
from app.routers.trips import router as trips_router


@pytest.fixture()
def trips_app(test_settings: Settings):
    app = create_app(test_settings)
    registered_paths = {getattr(route, "path", None) for route in app.routes}
    if "/api/v1/trips" not in registered_paths:
        app.include_router(trips_router)
    return app


@pytest.fixture()
def trips_client(trips_app) -> Iterator[TestClient]:
    with TestClient(trips_app) as test_client:
        yield test_client


@pytest.fixture()
def trips_headers_a(trips_client: TestClient) -> dict[str, str]:
    resp = trips_client.post(
        "/api/v1/auth/login",
        json={"username": "alice", "password": "senha-forte-alice"},
    )
    assert resp.status_code == 200
    return {"Authorization": f"Bearer {resp.json()['access_token']}"}


@pytest.fixture()
def trips_headers_b(trips_client: TestClient) -> dict[str, str]:
    resp = trips_client.post(
        "/api/v1/auth/login",
        json={"username": "bruno", "password": "senha-forte-bruno"},
    )
    assert resp.status_code == 200
    return {"Authorization": f"Bearer {resp.json()['access_token']}"}


def _make_png_bytes(color: tuple[int, int, int] = (74, 107, 130)) -> bytes:
    buf = io.BytesIO()
    img = Image.new("RGB", (64, 64), color=color)
    img.save(buf, format="PNG")
    return buf.getvalue()


def _upload_image(client: TestClient, headers: dict[str, str], kind: str = "cover") -> str:
    resp = client.post(
        "/api/v1/uploads",
        headers=headers,
        data={"kind": kind},
        files={"file": ("capa.png", _make_png_bytes(), "image/png")},
    )
    assert resp.status_code == 201
    return str(resp.json()["id"])


def test_trips_requires_auth(trips_client: TestClient) -> None:
    resp = trips_client.get("/api/v1/trips")
    assert resp.status_code == 401


def test_trips_crud_and_auto_checklist(
    trips_client: TestClient,
    trips_headers_a: dict[str, str],
    trips_headers_b: dict[str, str],
) -> None:
    cover_id = _upload_image(trips_client, trips_headers_a, kind="cover")

    # Cria viagem com create_checklist=True (default)
    long_title = "Fim de semana na serra com lareira, trilhas e cafés artesanais incríveis"
    created_resp = trips_client.post(
        "/api/v1/trips",
        headers=trips_headers_a,
        json={
            "title": long_title,
            "destination": "Campos do Jordão",
            "start_date": "2026-07-10",
            "end_date": "2026-07-13",
            "cover_upload_id": cover_id,
            "notes": "Levar casaco pesado e câmera.",
        },
    )
    assert created_resp.status_code == 201
    trip = created_resp.json()
    trip_id = trip["id"]
    assert trip["title"] == long_title
    assert trip["destination"] == "Campos do Jordão"
    assert trip["start_date"] == "2026-07-10"
    assert trip["end_date"] == "2026-07-13"
    assert trip["cover_upload_id"] == cover_id
    assert trip["cover_url"] == f"/api/v1/uploads/{cover_id}"
    assert trip["cover_thumb_url"] == f"/api/v1/uploads/{cover_id}?thumb=true"
    assert trip["notes"] == "Levar casaco pesado e câmera."
    assert trip["photos_count"] == 0
    assert trip["posts_count"] == 0
    assert trip["places_count"] == 0
    assert trip["checklist_pending_count"] == 0
    assert trip["checklist_list_id"] is not None

    # Verifica lista automática criada com nome truncado em 60 e cor #4A6B82
    lists_resp = trips_client.get("/api/v1/checklist/lists", headers=trips_headers_b)
    assert lists_resp.status_code == 200
    expected_name = f"Viagem: {long_title}"[:60]
    matched = [lst for lst in lists_resp.json() if lst["id"] == trip["checklist_list_id"]]
    assert len(matched) == 1
    assert matched[0]["name"] == expected_name
    assert matched[0]["color"] == "#4A6B82"

    # Cria segunda viagem mais antiga sem checklist automática
    older_resp = trips_client.post(
        "/api/v1/trips",
        headers=trips_headers_b,
        json={
            "title": "Feriado em Paraty",
            "destination": "Paraty, RJ",
            "start_date": "2025-11-14",
            "end_date": "2025-11-16",
            "create_checklist": False,
        },
    )
    assert older_resp.status_code == 201
    older = older_resp.json()
    assert older["checklist_list_id"] is None

    # Cria terceira viagem vinculando a lista existente
    existing_list = trips_client.post(
        "/api/v1/checklist/lists",
        headers=trips_headers_a,
        json={"name": "Malas Praia", "color": "#C28E36"},
    )
    assert existing_list.status_code == 201
    existing_list_id = existing_list.json()["id"]

    linked_resp = trips_client.post(
        "/api/v1/trips",
        headers=trips_headers_a,
        json={
            "title": "Verão em Ilhabela",
            "start_date": "2026-12-28",
            "end_date": "2027-01-03",
            "checklist_list_id": existing_list_id,
            "create_checklist": True,
        },
    )
    assert linked_resp.status_code == 201
    linked = linked_resp.json()
    assert linked["checklist_list_id"] == existing_list_id
    assert linked["checklist_list_name"] == "Malas Praia"

    # Listagem ordenada por start_date DESC
    listed_resp = trips_client.get("/api/v1/trips", headers=trips_headers_a)
    assert listed_resp.status_code == 200
    assert [item["id"] for item in listed_resp.json()] == [
        linked["id"],
        trip_id,
        older["id"],
    ]

    # Atualiza parcialmente (PATCH)
    patch_resp = trips_client.patch(
        f"/api/v1/trips/{trip_id}",
        headers=trips_headers_b,
        json={
            "destination": "Campos do Jordão, SP",
            "notes": None,
            "end_date": "2026-07-14",
        },
    )
    assert patch_resp.status_code == 200
    patched = patch_resp.json()
    assert patched["destination"] == "Campos do Jordão, SP"
    assert patched["notes"] is None
    assert patched["end_date"] == "2026-07-14"
    assert patched["start_date"] == "2026-07-10"

    # Exclui viagem (204)
    del_resp = trips_client.delete(f"/api/v1/trips/{older['id']}", headers=trips_headers_a)
    assert del_resp.status_code == 204

    # 404 para ID inexistente em GET, PATCH e DELETE
    assert (
        trips_client.get(f"/api/v1/trips/{older['id']}", headers=trips_headers_a).status_code == 404
    )
    assert (
        trips_client.patch(
            f"/api/v1/trips/{older['id']}",
            headers=trips_headers_a,
            json={"title": "Não existe"},
        ).status_code
        == 404
    )
    assert (
        trips_client.delete(f"/api/v1/trips/{older['id']}", headers=trips_headers_a).status_code
        == 404
    )


def test_trips_validation_errors(
    trips_client: TestClient,
    trips_headers_a: dict[str, str],
) -> None:
    # start_date > end_date na criação -> 422
    inverted = trips_client.post(
        "/api/v1/trips",
        headers=trips_headers_a,
        json={
            "title": "Datas invertidas",
            "start_date": "2026-08-10",
            "end_date": "2026-08-05",
        },
    )
    assert inverted.status_code == 422

    # Título em branco -> 422
    blank_title = trips_client.post(
        "/api/v1/trips",
        headers=trips_headers_a,
        json={
            "title": "   ",
            "start_date": "2026-08-01",
            "end_date": "2026-08-02",
        },
    )
    assert blank_title.status_code == 422

    # Data inválida -> 422
    bad_date = trips_client.post(
        "/api/v1/trips",
        headers=trips_headers_a,
        json={
            "title": "Data impossível",
            "start_date": "2026-02-30",
            "end_date": "2026-03-01",
        },
    )
    assert bad_date.status_code == 422

    # Referências inválidas -> 422
    bad_cover = trips_client.post(
        "/api/v1/trips",
        headers=trips_headers_a,
        json={
            "title": "Capa inválida",
            "start_date": "2026-08-01",
            "end_date": "2026-08-02",
            "cover_upload_id": "upload-inexistente",
        },
    )
    assert bad_cover.status_code == 422

    bad_list = trips_client.post(
        "/api/v1/trips",
        headers=trips_headers_a,
        json={
            "title": "Lista inválida",
            "start_date": "2026-08-01",
            "end_date": "2026-08-02",
            "checklist_list_id": "lista-inexistente",
        },
    )
    assert bad_list.status_code == 422

    # Mesmo dia (start_date == end_date) é válido
    same_day = trips_client.post(
        "/api/v1/trips",
        headers=trips_headers_a,
        json={
            "title": "Bate e volta em Santos",
            "start_date": "2026-09-07",
            "end_date": "2026-09-07",
        },
    )
    assert same_day.status_code == 201
    trip_id = same_day.json()["id"]

    # start_date > end_date no PATCH -> 422
    bad_patch = trips_client.patch(
        f"/api/v1/trips/{trip_id}",
        headers=trips_headers_a,
        json={"end_date": "2026-09-06"},
    )
    assert bad_patch.status_code == 422


def test_trips_detail_aggregates_photos_posts_places_and_checklist(
    trips_client: TestClient,
    trips_headers_a: dict[str, str],
    trips_headers_b: dict[str, str],
    test_settings: Settings,
) -> None:
    # Cria viagem de 2026-05-01 a 2026-05-05
    trip_resp = trips_client.post(
        "/api/v1/trips",
        headers=trips_headers_a,
        json={
            "title": "Roteiro em Tiradentes",
            "destination": "Tiradentes, MG",
            "start_date": "2026-05-01",
            "end_date": "2026-05-05",
            "create_checklist": True,
        },
    )
    assert trip_resp.status_code == 201
    trip = trip_resp.json()
    trip_id = trip["id"]
    list_id = trip["checklist_list_id"]
    assert list_id is not None

    # Checklist: 2 pendentes, 1 concluído nesta viagem + 1 em outra lista
    item_1 = trips_client.post(
        "/api/v1/checklist",
        headers=trips_headers_a,
        json={"text": "Reservar pousada", "list_id": list_id},
    ).json()
    item_2 = trips_client.post(
        "/api/v1/checklist",
        headers=trips_headers_b,
        json={"text": "Separar tênis de trilha", "list_id": list_id},
    ).json()
    item_3 = trips_client.post(
        "/api/v1/checklist",
        headers=trips_headers_a,
        json={"text": "Comprar filme analógico", "list_id": list_id},
    ).json()
    trips_client.patch(
        f"/api/v1/checklist/{item_1['id']}",
        headers=trips_headers_a,
        json={"is_done": True},
    )

    other_list = trips_client.post(
        "/api/v1/checklist/lists",
        headers=trips_headers_a,
        json={"name": "Supermercado"},
    ).json()
    trips_client.post(
        "/api/v1/checklist",
        headers=trips_headers_a,
        json={"text": "Café", "list_id": other_list["id"]},
    )

    # Fotos: 2 dentro do intervalo (ordem fora de sequência na criação) + 1 fora
    up1 = _upload_image(trips_client, trips_headers_a, kind="post")
    up2 = _upload_image(trips_client, trips_headers_b, kind="post")
    up_out = _upload_image(trips_client, trips_headers_a, kind="post")

    ph_late = trips_client.post(
        "/api/v1/photos",
        headers=trips_headers_a,
        json={"upload_id": up1, "caption": "Mirante ao pôr do sol", "taken_date": "2026-05-04"},
    ).json()
    ph_early = trips_client.post(
        "/api/v1/photos",
        headers=trips_headers_b,
        json={"upload_id": up2, "caption": "Chegada na estação", "taken_date": "2026-05-01"},
    ).json()
    trips_client.post(
        "/api/v1/photos",
        headers=trips_headers_a,
        json={"upload_id": up_out, "caption": "Fora da viagem", "taken_date": "2026-05-10"},
    )

    # Lugares: 1 dentro, 1 fora, 1 sem visit_date
    pl_in = trips_client.post(
        "/api/v1/places",
        headers=trips_headers_a,
        json={
            "name": "Café do Largo",
            "category": "cafe",
            "status": "fomos",
            "visit_date": "2026-05-03",
            "rating_a": 9.5,
        },
    ).json()
    trips_client.post(
        "/api/v1/places",
        headers=trips_headers_a,
        json={
            "name": "Parque Fora",
            "category": "parque",
            "status": "fomos",
            "visit_date": "2026-04-20",
        },
    )
    trips_client.post(
        "/api/v1/places",
        headers=trips_headers_b,
        json={
            "name": "Restaurante Sem Data",
            "category": "restaurante",
            "status": "quero_ir",
        },
    )

    # Posts: taken_at dentro, created_at dentro com taken_at null, e um fora
    post_taken = trips_client.post(
        "/api/v1/posts",
        headers=trips_headers_a,
        json={"kind": "diary", "body": "Manhã na matriz de Santo Antônio."},
    ).json()
    post_created = trips_client.post(
        "/api/v1/posts",
        headers=trips_headers_b,
        json={"kind": "note", "body": "Lembrar de voltar pela estrada real."},
    ).json()
    post_outside = trips_client.post(
        "/api/v1/posts",
        headers=trips_headers_a,
        json={"kind": "diary", "body": "Dia comum em casa."},
    ).json()

    with get_db_connection(test_settings.db_path) as conn:
        conn.execute(
            "UPDATE posts SET taken_at = ? WHERE id = ?",
            ("2026-05-02T14:30:00Z", post_taken["id"]),
        )
        conn.execute(
            "UPDATE posts SET taken_at = NULL, created_at = ? WHERE id = ?",
            ("2026-05-05T19:00:00.000Z", post_created["id"]),
        )
        conn.execute(
            "UPDATE posts SET taken_at = NULL, created_at = ? WHERE id = ?",
            ("2026-06-01T10:00:00.000Z", post_outside["id"]),
        )
        conn.commit()

    # Confere contadores no resumo (GET /api/v1/trips)
    summary_list = trips_client.get("/api/v1/trips", headers=trips_headers_a).json()
    summary = next(item for item in summary_list if item["id"] == trip_id)
    assert summary["photos_count"] == 2
    assert summary["posts_count"] == 2
    assert summary["places_count"] == 1
    assert summary["checklist_pending_count"] == 2

    # Confere agregação completa (GET /api/v1/trips/{trip_id})
    detail_resp = trips_client.get(f"/api/v1/trips/{trip_id}", headers=trips_headers_b)
    assert detail_resp.status_code == 200
    detail = detail_resp.json()

    assert [p["id"] for p in detail["photos"]] == [ph_early["id"], ph_late["id"]]
    assert [p["id"] for p in detail["posts"]] == [post_taken["id"], post_created["id"]]
    assert [pl["id"] for pl in detail["places"]] == [pl_in["id"]]
    assert detail["places"][0]["rating_avg"] == 9.5

    # Pendentes primeiro, concluído depois
    checklist_ids = [ci["id"] for ci in detail["checklist_items"]]
    assert checklist_ids == [item_2["id"], item_3["id"], item_1["id"]]
    assert [ci["is_done"] for ci in detail["checklist_items"]] == [False, False, True]
