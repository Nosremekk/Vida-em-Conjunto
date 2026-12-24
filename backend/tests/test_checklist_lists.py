from __future__ import annotations

import sqlite3
import uuid

from fastapi.testclient import TestClient

from app.config import Settings


def test_checklist_lists_crud_and_validation(
    client: TestClient,
    headers_a: dict[str, str],
    headers_b: dict[str, str],
) -> None:
    # Primeira leitura cria automaticamente a lista padrão "Geral"
    initial = client.get("/api/v1/checklist/lists", headers=headers_a)
    assert initial.status_code == 200
    lists = initial.json()
    assert len(lists) == 1
    assert lists[0]["name"] == "Geral"
    assert lists[0]["color"] == "#B85D43"
    assert lists[0]["pending_count"] == 0
    assert lists[0]["total_count"] == 0
    default_id = lists[0]["id"]

    # Criar lista personalizada com cor específica
    created_resp = client.post(
        "/api/v1/checklist/lists",
        headers=headers_b,
        json={"name": "Mercado", "color": "#4A6B82"},
    )
    assert created_resp.status_code == 201
    mercado = created_resp.json()
    assert mercado["name"] == "Mercado"
    assert mercado["color"] == "#4A6B82"
    assert mercado["position"] == 1
    assert mercado["pending_count"] == 0
    assert mercado["total_count"] == 0

    # Fallback de cor quando omitida
    fallback_resp = client.post(
        "/api/v1/checklist/lists",
        headers=headers_a,
        json={"name": "Casa"},
    )
    assert fallback_resp.status_code == 201
    casa = fallback_resp.json()
    assert casa["color"] == "#B85D43"

    # Cor inválida -> 422
    invalid_color = client.post(
        "/api/v1/checklist/lists",
        headers=headers_a,
        json={"name": "Invalida", "color": "#123456"},
    )
    assert invalid_color.status_code == 422

    # Nome em branco -> 422
    blank_name = client.post(
        "/api/v1/checklist/lists",
        headers=headers_a,
        json={"name": "   ", "color": "#3D6B4F"},
    )
    assert blank_name.status_code == 422

    # Atualizar nome, cor e posição
    patch_resp = client.patch(
        f"/api/v1/checklist/lists/{mercado['id']}",
        headers=headers_a,
        json={"name": "Supermercado", "color": "#3D6B4F", "position": 0},
    )
    assert patch_resp.status_code == 200
    patched = patch_resp.json()
    assert patched["name"] == "Supermercado"
    assert patched["color"] == "#3D6B4F"
    assert patched["position"] == 0

    # Atualizar com cor inválida -> 422
    bad_patch = client.patch(
        f"/api/v1/checklist/lists/{mercado['id']}",
        headers=headers_a,
        json={"color": "#FFFFFF"},
    )
    assert bad_patch.status_code == 422

    # Lista inexistente -> 404
    not_found = client.patch(
        "/api/v1/checklist/lists/nao-existe",
        headers=headers_a,
        json={"name": "Teste"},
    )
    assert not_found.status_code == 404

    # Ordenação por position ASC, desempate por created_at ASC
    ordered = client.get("/api/v1/checklist/lists", headers=headers_a).json()
    assert [row["id"] for row in ordered] == [default_id, mercado["id"], casa["id"]]

    # Posição menor vem antes mesmo se criada depois
    client.patch(
        f"/api/v1/checklist/lists/{casa['id']}",
        headers=headers_a,
        json={"position": -1},
    )
    ordered_after = client.get("/api/v1/checklist/lists", headers=headers_a).json()
    assert [row["id"] for row in ordered_after] == [casa["id"], default_id, mercado["id"]]


def test_legacy_item_backfill_into_default_list(
    client: TestClient,
    test_settings: Settings,
    headers_a: dict[str, str],
) -> None:
    db_path = test_settings.db_path
    conn = sqlite3.connect(str(db_path))
    conn.row_factory = sqlite3.Row
    user_row = conn.execute("SELECT id FROM users LIMIT 1").fetchone()
    assert user_row is not None
    legacy_id = str(uuid.uuid4())
    conn.execute(
        """
        INSERT INTO checklist_items (id, list_id, text, is_done, created_by)
        VALUES (?, NULL, ?, 0, ?)
        """,
        (legacy_id, "Item antigo sem lista", user_row["id"]),
    )
    conn.commit()
    conn.close()

    lists_resp = client.get("/api/v1/checklist/lists", headers=headers_a)
    assert lists_resp.status_code == 200
    lists = lists_resp.json()
    assert len(lists) == 1
    assert lists[0]["name"] == "Geral"
    assert lists[0]["pending_count"] == 1
    assert lists[0]["total_count"] == 1
    default_id = lists[0]["id"]

    items_resp = client.get(
        f"/api/v1/checklist?list_id={default_id}",
        headers=headers_a,
    )
    assert items_resp.status_code == 200
    items = items_resp.json()
    assert len(items) == 1
    assert items[0]["id"] == legacy_id
    assert items[0]["list_id"] == default_id


def test_filter_move_and_clear_completed_per_list(
    client: TestClient,
    headers_a: dict[str, str],
    headers_b: dict[str, str],
) -> None:
    mercado = client.post(
        "/api/v1/checklist/lists",
        headers=headers_a,
        json={"name": "Mercado", "color": "#4A6B82"},
    ).json()
    casa = client.post(
        "/api/v1/checklist/lists",
        headers=headers_b,
        json={"name": "Casa", "color": "#C28E36"},
    ).json()

    # Criar item sem list_id vai para a lista padrão ("Geral")
    default_item = client.post(
        "/api/v1/checklist",
        headers=headers_a,
        json={"text": "Responder mensagem"},
    )
    assert default_item.status_code == 201
    default_list_id = default_item.json()["list_id"]
    assert default_list_id is not None

    # Criar item em list_id inexistente -> 404
    missing_list = client.post(
        "/api/v1/checklist",
        headers=headers_a,
        json={"text": "Orfao", "list_id": "lista-inexistente"},
    )
    assert missing_list.status_code == 404

    i_m1 = client.post(
        "/api/v1/checklist",
        headers=headers_a,
        json={"text": "Arroz", "list_id": mercado["id"]},
    ).json()
    i_m2 = client.post(
        "/api/v1/checklist",
        headers=headers_a,
        json={"text": "Feijao", "list_id": mercado["id"]},
    ).json()
    i_c1 = client.post(
        "/api/v1/checklist",
        headers=headers_b,
        json={"text": "Trocar lampada", "list_id": casa["id"]},
    ).json()

    # Filtro por list_id
    mercado_items = client.get(
        f"/api/v1/checklist?list_id={mercado['id']}",
        headers=headers_a,
    ).json()
    assert {i["id"] for i in mercado_items} == {i_m1["id"], i_m2["id"]}

    # Sem list_id retorna todos
    all_items = client.get("/api/v1/checklist", headers=headers_a).json()
    assert len(all_items) == 4

    # Mover i_m2 de Mercado para Casa
    moved = client.patch(
        f"/api/v1/checklist/{i_m2['id']}",
        headers=headers_b,
        json={"list_id": casa["id"]},
    )
    assert moved.status_code == 200
    assert moved.json()["list_id"] == casa["id"]

    # Mover para lista inexistente -> 404
    bad_move = client.patch(
        f"/api/v1/checklist/{i_m2['id']}",
        headers=headers_b,
        json={"list_id": "nao-existe"},
    )
    assert bad_move.status_code == 404

    # Concluir 1 item em Mercado e 1 item em Casa
    client.patch(
        f"/api/v1/checklist/{i_m1['id']}",
        headers=headers_a,
        json={"is_done": True},
    )
    client.patch(
        f"/api/v1/checklist/{i_c1['id']}",
        headers=headers_b,
        json={"is_done": True},
    )

    # Verificar contagens antes da limpeza
    lists_before = {
        row["id"]: row for row in client.get("/api/v1/checklist/lists", headers=headers_a).json()
    }
    assert lists_before[mercado["id"]]["pending_count"] == 0
    assert lists_before[mercado["id"]]["total_count"] == 1
    assert lists_before[casa["id"]]["pending_count"] == 1
    assert lists_before[casa["id"]]["total_count"] == 2

    # Limpar concluídos apenas de Mercado
    cleared = client.delete(
        f"/api/v1/checklist/completed?list_id={mercado['id']}",
        headers=headers_a,
    )
    assert cleared.status_code == 204

    mercado_after = client.get(
        f"/api/v1/checklist?list_id={mercado['id']}",
        headers=headers_a,
    ).json()
    assert len(mercado_after) == 0

    casa_after = client.get(
        f"/api/v1/checklist?list_id={casa['id']}",
        headers=headers_a,
    ).json()
    assert len(casa_after) == 2


def test_delete_list_cascades_and_blocks_last_list(
    client: TestClient,
    headers_a: dict[str, str],
) -> None:
    initial_lists = client.get("/api/v1/checklist/lists", headers=headers_a).json()
    assert len(initial_lists) == 1
    default_id = initial_lists[0]["id"]

    # Tentar apagar a única lista restante -> 400 LAST_LIST
    blocked = client.delete(
        f"/api/v1/checklist/lists/{default_id}",
        headers=headers_a,
    )
    assert blocked.status_code == 400
    assert blocked.json()["error"]["code"] == "LAST_LIST"

    # Criar segunda lista e adicionar item
    extra = client.post(
        "/api/v1/checklist/lists",
        headers=headers_a,
        json={"name": "Viagem", "color": "#6B665E"},
    ).json()
    item = client.post(
        "/api/v1/checklist",
        headers=headers_a,
        json={"text": "Passaporte", "list_id": extra["id"]},
    ).json()

    # Apagar segunda lista remove item em cascata
    deleted = client.delete(
        f"/api/v1/checklist/lists/{extra['id']}",
        headers=headers_a,
    )
    assert deleted.status_code == 204

    all_items = client.get("/api/v1/checklist", headers=headers_a).json()
    assert all(row["id"] != item["id"] for row in all_items)

    # Apagar lista inexistente -> 404
    missing = client.delete(
        "/api/v1/checklist/lists/nao-existe",
        headers=headers_a,
    )
    assert missing.status_code == 404
