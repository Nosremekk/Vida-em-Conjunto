from __future__ import annotations

import asyncio
import base64
import io

from fastapi.testclient import TestClient
from PIL import Image

from app.config import Settings
from app.services.ntfy import NtfyService


def test_global_search_across_modules(
    client: TestClient,
    headers_a: dict[str, str],
) -> None:
    client.post(
        "/api/v1/posts",
        headers=headers_a,
        json={"kind": "diary", "body": "Jantar especial de risoto no domingo."},
    )
    cols = client.get("/api/v1/collections", headers=headers_a).json()
    client.post(
        f"/api/v1/collections/{cols[0]['id']}/items",
        headers=headers_a,
        json={"title": "Receita de Risoto", "status": "planejado"},
    )
    client.post(
        "/api/v1/places",
        headers=headers_a,
        json={"name": "Cantina do Risoto", "category": "restaurante", "status": "quero_ir"},
    )
    client.post(
        "/api/v1/milestones",
        headers=headers_a,
        json={"title": "Noite do Risoto", "event_date": "2026-06-12", "kind": "past"},
    )

    resp = client.get("/api/v1/search?q=risoto", headers=headers_a)
    assert resp.status_code == 200
    data = resp.json()
    assert data["total"] >= 4
    assert len(data["results"]["posts"]) >= 1
    assert len(data["results"]["items"]) >= 1
    assert len(data["results"]["places"]) >= 1
    assert len(data["results"]["milestones"]) >= 1


def test_edit_patch_post_item_place_milestone(
    client: TestClient,
    headers_a: dict[str, str],
) -> None:
    post = client.post(
        "/api/v1/posts",
        headers=headers_a,
        json={"kind": "note", "body": "Texto original"},
    ).json()
    patched_post = client.patch(
        f"/api/v1/posts/{post['id']}",
        headers=headers_a,
        json={"body": "Texto revisado"},
    )
    assert patched_post.status_code == 200
    assert patched_post.json()["body"] == "Texto revisado"

    cols = client.get("/api/v1/collections", headers=headers_a).json()
    item = client.post(
        f"/api/v1/collections/{cols[0]['id']}/items",
        headers=headers_a,
        json={"title": "Título antigo", "status": "planejado"},
    ).json()
    patched_item = client.patch(
        f"/api/v1/items/{item['id']}",
        headers=headers_a,
        json={"title": "Título atualizado", "subtitle": "Novo subtítulo"},
    )
    assert patched_item.status_code == 200
    assert patched_item.json()["title"] == "Título atualizado"

    place = client.post(
        "/api/v1/places",
        headers=headers_a,
        json={"name": "Café Velho", "category": "cafe", "status": "quero_ir"},
    ).json()
    patched_place = client.patch(
        f"/api/v1/places/{place['id']}",
        headers=headers_a,
        json={"name": "Café Novo", "location_text": "Centro", "status": "fomos"},
    )
    assert patched_place.status_code == 200
    assert patched_place.json()["name"] == "Café Novo"
    assert patched_place.json()["status"] == "fomos"

    ms = client.post(
        "/api/v1/milestones",
        headers=headers_a,
        json={"title": "Marco Antigo", "event_date": "2025-05-01", "kind": "past"},
    ).json()
    patched_ms = client.patch(
        f"/api/v1/milestones/{ms['id']}",
        headers=headers_a,
        json={"title": "Marco Novo", "event_date": "2025-05-02"},
    )
    assert patched_ms.status_code == 200
    assert patched_ms.json()["title"] == "Marco Novo"
    assert patched_ms.json()["event_date"] == "2025-05-02"


def test_on_this_day_returns_only_previous_years(
    client: TestClient,
    headers_a: dict[str, str],
) -> None:
    client.post(
        "/api/v1/posts",
        headers=headers_a,
        json={
            "kind": "diary",
            "body": "Memória de dois anos atrás.",
            "taken_at": "2024-08-15T14:00:00Z",
        },
    )
    client.post(
        "/api/v1/posts",
        headers=headers_a,
        json={
            "kind": "diary",
            "body": "Registro do mesmo ano (não deve aparecer).",
            "taken_at": "2026-08-15T14:00:00Z",
        },
    )

    resp = client.get("/api/v1/feed/on-this-day?ref_date=2026-08-15", headers=headers_a)
    assert resp.status_code == 200
    items = resp.json()
    assert len(items) == 1
    assert items[0]["body"] == "Memória de dois anos atrás."
    assert items[0]["years_ago"] == 2


def test_checklist_crud_and_clear_completed(
    client: TestClient,
    headers_a: dict[str, str],
    headers_b: dict[str, str],
) -> None:
    c1 = client.post("/api/v1/checklist", headers=headers_a, json={"text": "Comprar café"})
    assert c1.status_code == 201
    c2 = client.post("/api/v1/checklist", headers=headers_b, json={"text": "Pagar internet"})
    assert c2.status_code == 201
    id1 = c1.json()["id"]
    id2 = c2.json()["id"]

    toggled = client.patch(
        f"/api/v1/checklist/{id1}",
        headers=headers_b,
        json={"is_done": True, "text": "Comprar café em grão"},
    )
    assert toggled.status_code == 200
    assert toggled.json()["is_done"] is True
    assert toggled.json()["text"] == "Comprar café em grão"

    listed = client.get("/api/v1/checklist", headers=headers_a).json()
    assert len(listed) == 2
    # Pendente vem antes do concluído
    assert listed[0]["id"] == id2
    assert listed[1]["id"] == id1

    cleared = client.delete("/api/v1/checklist/completed", headers=headers_a)
    assert cleared.status_code == 204

    remaining = client.get("/api/v1/checklist", headers=headers_a).json()
    assert len(remaining) == 1
    assert remaining[0]["id"] == id2

    deleted = client.delete(f"/api/v1/checklist/{id2}", headers=headers_a)
    assert deleted.status_code == 204


def test_year_book_html_and_base64_upload_and_ntfy_url(
    client: TestClient,
    test_settings: Settings,
    headers_a: dict[str, str],
) -> None:
    client.post(
        "/api/v1/posts",
        headers=headers_a,
        json={
            "kind": "diary",
            "body": "Viagem inesquecível de 2026 <script>alert(1)</script>",
            "taken_at": "2026-07-10T10:00:00Z",
        },
    )

    yb = client.get("/api/v1/retrospectives/year-book/2026", headers=headers_a)
    assert yb.status_code == 200
    assert "text/html" in yb.headers["content-type"]
    assert "Caderno do Ano 2026" in yb.text
    assert "@media print" in yb.text
    assert "<script>alert(1)</script>" not in yb.text  # HTML escapado

    # Base64 upload (usado pelo SketchPad)
    buf = io.BytesIO()
    Image.new("RGB", (120, 80), color=(255, 253, 250)).save(buf, format="PNG")
    b64 = "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")
    up = client.post(
        "/api/v1/uploads/base64",
        headers=headers_a,
        json={"kind": "post", "data_base64": b64},
    )
    assert up.status_code == 201
    assert up.json()["id"]

    # ntfy ativado apenas via NTFY_URL
    sent: list[tuple[str, bytes, dict[str, str]]] = []

    def fake_sender(url: str, body: bytes, headers: dict[str, str]) -> None:
        sent.append((url, body, headers))

    svc = NtfyService(
        test_settings.model_copy(
            update={"ntfy_url": "http://127.0.0.1:2586", "ntfy_topic": "diario-casal"}
        ),
        sender=fake_sender,
    )
    assert svc.enabled is True
    assert asyncio.run(svc.notify(title="Novo rabisco", message="Enviado agora")) is True
    assert len(sent) == 1
    assert sent[0][0] == "http://127.0.0.1:2586/diario-casal"
