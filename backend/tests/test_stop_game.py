from __future__ import annotations

from fastapi.testclient import TestClient


def test_stop_full_sync_flow_custom_categories_and_scoring(
    client: TestClient,
    headers_a: dict[str, str],
    headers_b: dict[str, str],
) -> None:
    me_a = client.get("/api/v1/auth/me", headers=headers_a).json()["user"]
    me_b = client.get("/api/v1/auth/me", headers=headers_b).json()["user"]

    # Verifica que "stop" está listado nos tipos
    types_res = client.get("/api/v1/games/types", headers=headers_a)
    assert types_res.status_code == 200
    assert any(t["game_type"] == "stop" for t in types_res.json())

    # Cria partida com categorias customizáveis e 1 rodada
    create_res = client.post(
        "/api/v1/games",
        headers=headers_a,
        json={
            "game_type": "stop",
            "mode": "live",
            "config": {
                "categories": ["Nome", "Animal", "Filme"],
                "rounds_total": 1,
                "round_seconds": 60,
            },
        },
    )
    assert create_res.status_code == 201
    game_id = create_res.json()["id"]
    assert create_res.json()["state"]["phase"] == "lobby"
    assert create_res.json()["state"]["categories"] == ["Nome", "Animal", "Filme"]

    # Lobby: ambos ficam prontos -> inicia rodada com letra A (fixada para teste)
    r1 = client.post(
        f"/api/v1/games/{game_id}/moves",
        headers=headers_a,
        json={"move": {"action": "ready"}},
    )
    assert r1.status_code == 200
    assert r1.json()["state"]["phase"] == "lobby"

    r2 = client.post(
        f"/api/v1/games/{game_id}/moves",
        headers=headers_b,
        json={"move": {"action": "ready", "letter": "A"}},
    )
    assert r2.status_code == 200
    assert r2.json()["state"]["phase"] == "playing"
    assert r2.json()["state"]["current_letter"] == "A"

    # Parceiro A aperta STOP! -> entra em collecting sem vazar respostas para B
    stop_res = client.post(
        f"/api/v1/games/{game_id}/moves",
        headers=headers_a,
        json={
            "move": {
                "action": "stop",
                "answers": {"Nome": "Ana", "Animal": "Arara", "Filme": "Avatar"},
            }
        },
    )
    assert stop_res.status_code == 200
    assert stop_res.json()["state"]["phase"] == "collecting"

    detail_b = client.get(f"/api/v1/games/{game_id}", headers=headers_b).json()
    assert "answers" not in detail_b["state"]
    assert detail_b["state"]["opponent_submitted"] is True

    # Parceiro B auto-envia suas respostas -> entra em review
    sub_b = client.post(
        f"/api/v1/games/{game_id}/moves",
        headers=headers_b,
        json={
            "move": {
                "action": "submit",
                "answers": {"Nome": "Ana", "Animal": "Alce", "Filme": "Matrix"},
            }
        },
    )
    assert sub_b.status_code == 200
    st = sub_b.json()["state"]
    assert st["phase"] == "review"
    # Ana == Ana (5 pts), Arara != Alce (10 pts), Avatar (10) vs Matrix inválido (0)
    assert st["round_points"][me_a["id"]] == 25
    assert st["round_points"][me_b["id"]] == 15

    # Toggle manual: anular "Avatar" de A -> A cai para 15 -> empate
    tog = client.post(
        f"/api/v1/games/{game_id}/moves",
        headers=headers_b,
        json={
            "move": {
                "action": "toggle_valid",
                "target_user_id": me_a["id"],
                "category": "Filme",
            }
        },
    )
    assert tog.status_code == 200
    assert tog.json()["state"]["round_points"][me_a["id"]] == 15

    # Re-valida "Avatar" de volta -> A volta para 25 e vence
    tog2 = client.post(
        f"/api/v1/games/{game_id}/moves",
        headers=headers_a,
        json={
            "move": {
                "action": "toggle_valid",
                "target_user_id": me_a["id"],
                "category": "Filme",
            }
        },
    )
    assert tog2.status_code == 200
    assert tog2.json()["state"]["round_points"][me_a["id"]] == 25

    # Ambos confirmam rodada -> encerra partida com A vencedor
    c1 = client.post(
        f"/api/v1/games/{game_id}/moves",
        headers=headers_a,
        json={"move": {"action": "confirm_round"}},
    )
    assert c1.status_code == 200
    assert c1.json()["status"] == "active"

    c2 = client.post(
        f"/api/v1/games/{game_id}/moves",
        headers=headers_b,
        json={"move": {"action": "confirm_round"}},
    )
    assert c2.status_code == 200
    final = c2.json()
    assert final["status"] == "finished"
    assert final["winner_user_id"] == me_a["id"]
    assert final["termination_reason"] == "stop_completed"
    assert final["state"]["scores"][me_a["id"]] == 25
    assert final["state"]["scores"][me_b["id"]] == 15
