from __future__ import annotations

import io
from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient
from PIL import Image


def _upload_photo(client: TestClient, headers: dict[str, str]) -> str:
    buf = io.BytesIO()
    Image.new("RGB", (300, 300), color=(74, 107, 130)).save(buf, format="PNG")
    resp = client.post(
        "/api/v1/uploads",
        headers=headers,
        data={"kind": "post"},
        files={"file": ("foto.png", buf.getvalue(), "image/png")},
    )
    assert resp.status_code == 201
    return resp.json()["id"]


def test_retrospectives_monthly_annual_and_custom_rankings(
    client: TestClient,
    headers_a: dict[str, str],
    headers_b: dict[str, str],
) -> None:
    cols = client.get("/api/v1/collections", headers=headers_a).json()
    movies = next(c for c in cols if c["slug"] == "filmes")

    # Cria coleção customizada "Melhores piadas do mês"
    jokes = client.post(
        "/api/v1/collections",
        headers=headers_a,
        json={"name": "Melhores piadas do mês", "kind": "joke"},
    ).json()

    # Item 1 (Dez/2026): alta média (9.5), baixa divergência (0.0)
    m1 = client.post(
        f"/api/v1/collections/{movies['id']}/items",
        headers=headers_a,
        json={
            "title": "Past Lives",
            "status": "concluido",
            "rating_a": 9.5,
            "consumed_at": "2026-12-05",
        },
    ).json()
    client.patch(f"/api/v1/items/{m1['id']}", headers=headers_b, json={"rating_b": 9.5})

    # Item 2 (Dez/2026): maior divergência (A=9.0, B=3.0 -> diff=6.0, avg=6.0)
    m2 = client.post(
        f"/api/v1/collections/{movies['id']}/items",
        headers=headers_a,
        json={
            "title": "Filme Polêmico",
            "status": "concluido",
            "rating_a": 9.0,
            "consumed_at": "2026-12-12",
        },
    ).json()
    client.patch(f"/api/v1/items/{m2['id']}", headers=headers_b, json={"rating_b": 3.0})

    # Item 3 (Dez/2026) na coleção customizada de piadas
    j1 = client.post(
        f"/api/v1/collections/{jokes['id']}/items",
        headers=headers_a,
        json={
            "title": "A piada do café",
            "status": "concluido",
            "rating_a": 10.0,
            "consumed_at": "2026-12-15",
        },
    ).json()
    client.patch(f"/api/v1/items/{j1['id']}", headers=headers_b, json={"rating_b": 9.0})

    # Item 4 (Jul/2026): fora de dezembro, dentro do anual 2026
    client.post(
        f"/api/v1/collections/{movies['id']}/items",
        headers=headers_a,
        json={
            "title": "Filme de Julho",
            "status": "concluido",
            "rating_a": 8.0,
            "consumed_at": "2026-07-10",
        },
    )

    # Posts (diário com foto + recado) em Dez/2026
    photo_id = _upload_photo(client, headers_a)
    client.post(
        "/api/v1/posts",
        headers=headers_a,
        json={
            "kind": "diary",
            "body": "Memória de dezembro.",
            "photo_upload_id": photo_id,
            "taken_at": "2026-12-18T10:00:00.000Z",
        },
    )
    client.post(
        "/api/v1/posts",
        headers=headers_b,
        json={"kind": "note", "body": "Recado rápido"},
    )

    # Cápsula criada hoje
    future_iso = (datetime.now(UTC) + timedelta(days=60)).strftime("%Y-%m-%dT%H:%M:%S.000Z")
    client.post(
        "/api/v1/capsules",
        headers=headers_a,
        json={"title": "Cápsula 2027", "kind": "message", "release_at": future_iso},
    )

    # 1. Retrospectiva mensal (Dez/2026)
    monthly = client.get(
        "/api/v1/retrospectives?period=monthly&ref_date=2026-12-21",
        headers=headers_a,
    )
    assert monthly.status_code == 200
    m_data = monthly.json()
    assert m_data["range"] == {"start": "2026-12-01", "end": "2026-12-31"}
    assert m_data["summary"]["items_completed"] == 3
    assert m_data["summary"]["posts_diary"] == 1
    assert m_data["summary"]["notes_sent"] == 1
    assert m_data["summary"]["photos_shared"] == 1
    assert m_data["summary"]["capsules_created"] == 1
    assert m_data["summary"]["avg_rating_couple"] == 8.33

    # Top rated e maior divergência
    assert m_data["top_rated"][0]["title"] == "A piada do café"
    assert m_data["top_rated"][0]["rating_avg"] == 9.5
    assert m_data["biggest_divergences"][0]["title"] == "Filme Polêmico"
    assert m_data["biggest_divergences"][0]["rating_diff"] == 6.0

    # Ranking por coleção inclui coleção customizada
    col_names = {c["collection_name"]: c for c in m_data["by_collection"]}
    assert col_names["Filmes"]["completed_count"] == 2
    assert col_names["Melhores piadas do mês"]["completed_count"] == 1
    assert col_names["Melhores piadas do mês"]["top_items"][0]["title"] == "A piada do café"

    # 2. Retrospectiva anual (2026) inclui também o item de julho
    annual = client.get(
        "/api/v1/retrospectives?period=annual&ref_date=2026-12-21",
        headers=headers_a,
    )
    assert annual.status_code == 200
    assert annual.json()["summary"]["items_completed"] == 4

    # 3. Intervalo customizado usando aliases from/to e filtro por collection_id
    custom = client.get(
        f"/api/v1/retrospectives?period=custom&from=2026-12-10&to=2026-12-20&collection_id={jokes['id']}",
        headers=headers_a,
    )
    assert custom.status_code == 200
    assert custom.json()["summary"]["items_completed"] == 1
    assert custom.json()["top_rated"][0]["id"] == j1["id"]

    # Validação de erro para período custom sem datas e invertido
    assert client.get("/api/v1/retrospectives?period=custom", headers=headers_a).status_code == 422
    assert (
        client.get(
            "/api/v1/retrospectives?period=custom&start=2026-12-20&end=2026-12-01",
            headers=headers_a,
        ).status_code
        == 400
    )
