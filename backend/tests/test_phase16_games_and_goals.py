from __future__ import annotations

from fastapi.testclient import TestClient


def test_minesweeper_registered_and_full_flow(
    client: TestClient, headers_a: dict[str, str], headers_b: dict[str, str]
) -> None:

    types_res = client.get("/api/v1/games/types", headers=headers_a)
    assert types_res.status_code == 200
    type_keys = {t["game_type"] for t in types_res.json()}
    assert "minesweeper" in type_keys
    assert "geoguess" in type_keys

    # Cria partida determinística 9x9 com 1 única mina em (8, 8)
    create_res = client.post(
        "/api/v1/games",
        headers=headers_a,
        json={
            "game_type": "minesweeper",
            "mode": "live",
            "config": {"difficulty": "facil", "mines": [[8, 8]]},
        },
    )
    assert create_res.status_code == 201, create_res.text
    game = create_res.json()
    game_id = game["id"]

    # Enquanto ativa, as minas ficam ocultas
    assert "mines" not in game["state"]
    assert game["state"]["rows"] == 9
    assert game["state"]["cols"] == 9

    # Parceiro B marca bandeira na mina (8, 8)
    flag_res = client.post(
        f"/api/v1/games/{game_id}/moves",
        headers=headers_b,
        json={"move": {"action": "flag", "row": 8, "col": 8}},
    )
    assert flag_res.status_code == 200, flag_res.text
    assert [8, 8] in flag_res.json()["state"]["flagged"]

    # Parceiro A abre (0, 0) — flood-fill limpa todas as 80 casas seguras e vence!
    reveal_res = client.post(
        f"/api/v1/games/{game_id}/moves",
        headers=headers_a,
        json={"move": {"action": "reveal", "row": 0, "col": 0}},
    )
    assert reveal_res.status_code == 200, reveal_res.text
    after = reveal_res.json()
    assert after["status"] == "finished"
    assert after["termination_reason"] == "minesweeper_cleared"
    assert after["state"]["mines"] == [[8, 8]]


def test_minesweeper_explosion(client: TestClient, headers_a: dict[str, str]) -> None:
    create_res = client.post(
        "/api/v1/games",
        headers=headers_a,
        json={
            "game_type": "minesweeper",
            "mode": "live",
            "config": {"difficulty": "facil", "mines": [[0, 0], [0, 1]]},
        },
    )
    assert create_res.status_code == 201
    game_id = create_res.json()["id"]

    # Abre casa segura adjacente (1, 0) (número 2, não faz flood-fill), depois pisa na mina (0, 0)
    r1 = client.post(
        f"/api/v1/games/{game_id}/moves",
        headers=headers_a,
        json={"move": {"action": "reveal", "row": 1, "col": 0}},
    )
    assert r1.status_code == 200
    assert r1.json()["status"] == "active"

    r2 = client.post(
        f"/api/v1/games/{game_id}/moves",
        headers=headers_a,
        json={"move": {"action": "reveal", "row": 0, "col": 0}},
    )
    assert r2.status_code == 200, r2.text
    body = r2.json()
    assert body["status"] == "finished"
    assert body["termination_reason"] == "minesweeper_exploded"
    assert body["state"]["exploded_cell"] == [0, 0]
    assert [0, 0] in body["state"]["mines"]


def test_geoguess_hidden_guesses_and_scoring(
    client: TestClient, headers_a: dict[str, str], headers_b: dict[str, str]
) -> None:

    create_res = client.post(
        "/api/v1/games",
        headers=headers_a,
        json={
            "game_type": "geoguess",
            "mode": "live",
            "config": {"rounds": 2, "location_ids": ["rio-cristo", "paris-eiffel"]},
        },
    )
    assert create_res.status_code == 201, create_res.text
    game = create_res.json()
    game_id = game["id"]
    assert game["state"]["phase"] == "guessing"
    assert game["state"]["current"]["target"] is None
    assert game["state"]["current"]["clue_2"] is None

    # Revela pista extra
    clue_res = client.post(
        f"/api/v1/games/{game_id}/moves",
        headers=headers_a,
        json={"move": {"action": "reveal_clue"}},
    )
    assert clue_res.status_code == 200
    assert clue_res.json()["state"]["current"]["clue_2"] is not None

    # Alice acerta em cheio no Rio de Janeiro (-22.95, -43.21)
    g1 = client.post(
        f"/api/v1/games/{game_id}/moves",
        headers=headers_a,
        json={"move": {"action": "guess", "lat": -22.9519, "lng": -43.2105}},
    )
    assert g1.status_code == 200
    assert g1.json()["state"]["phase"] == "guessing"

    # Bob consulta o jogo: não pode ver o alvo nem as coordenadas de Alice
    bob_view = client.get(f"/api/v1/games/{game_id}", headers=headers_b)
    assert bob_view.status_code == 200
    bob_cur = bob_view.json()["state"]["current"]
    assert bob_cur["target"] is None
    assert bob_cur["partner_guessed"] is True
    assert bob_cur["guesses"] == {}

    # Bob chuta longe (Tóquio)
    g2 = client.post(
        f"/api/v1/games/{game_id}/moves",
        headers=headers_b,
        json={"move": {"action": "guess", "lat": 35.68, "lng": 139.76}},
    )
    assert g2.status_code == 200
    r1_done = g2.json()["state"]
    assert r1_done["phase"] == "round_result"
    assert r1_done["current"]["target"]["city"] == "Rio de Janeiro"
    a_id = r1_done["partner_a_id"]
    b_id = r1_done["partner_b_id"]
    assert r1_done["current"]["guesses"][a_id]["points"] == 5000
    assert r1_done["current"]["guesses"][b_id]["points"] < 500

    # Avança para rodada 2 (Paris)
    nxt = client.post(
        f"/api/v1/games/{game_id}/moves",
        headers=headers_a,
        json={"move": {"action": "next_round"}},
    )
    assert nxt.status_code == 200
    assert nxt.json()["state"]["current_round"] == 2
    assert nxt.json()["state"]["phase"] == "guessing"

    # Ambos chutam na rodada 2
    client.post(
        f"/api/v1/games/{game_id}/moves",
        headers=headers_a,
        json={"move": {"action": "guess", "lat": 48.85, "lng": 2.29}},
    )
    client.post(
        f"/api/v1/games/{game_id}/moves",
        headers=headers_b,
        json={"move": {"action": "guess", "lat": 48.85, "lng": 2.29}},
    )
    end_res = client.post(
        f"/api/v1/games/{game_id}/moves",
        headers=headers_b,
        json={"move": {"action": "next_round"}},
    )
    assert end_res.status_code == 200
    final = end_res.json()
    assert final["status"] == "finished"
    assert final["winner_user_id"] == a_id
    assert final["termination_reason"] == "geoguess_completed"


def test_goals_crud_and_steps_progress(
    client: TestClient, headers_a: dict[str, str], headers_b: dict[str, str]
) -> None:

    # Cria meta
    create_res = client.post(
        "/api/v1/goals",
        headers=headers_a,
        json={
            "title": "Comprar nosso apartamento",
            "description": "Juntar entrada e escolher bairro",
            "category": "casa",
            "horizon": "longo_prazo",
            "target_date": "2028-12-31",
        },
    )
    assert create_res.status_code == 201, create_res.text
    goal = create_res.json()
    goal_id = goal["id"]
    assert goal["progress"] == 0
    assert goal["status"] == "planejada"

    # Adiciona 2 etapas -> progresso 0%
    s1 = client.post(
        f"/api/v1/goals/{goal_id}/steps",
        headers=headers_a,
        json={"title": "Definir orçamento mensal"},
    )
    assert s1.status_code == 201
    s2 = client.post(
        f"/api/v1/goals/{goal_id}/steps",
        headers=headers_b,
        json={"title": "Visitar bairros"},
    )
    assert s2.status_code == 201
    steps = s2.json()["steps"]
    assert len(steps) == 2

    # Marca 1 etapa concluída -> 50% e status vira em_andamento
    t1 = client.patch(
        f"/api/v1/goals/{goal_id}/steps/{steps[0]['id']}",
        headers=headers_b,
        json={"is_done": True},
    )
    assert t1.status_code == 200
    assert t1.json()["progress"] == 50
    assert t1.json()["status"] == "em_andamento"

    # Marca 2ª etapa concluída -> 100% e status vira concluida
    t2 = client.patch(
        f"/api/v1/goals/{goal_id}/steps/{steps[1]['id']}",
        headers=headers_a,
        json={"is_done": True},
    )
    assert t2.status_code == 200
    assert t2.json()["progress"] == 100
    assert t2.json()["status"] == "concluida"

    # Filtro por categoria e status
    list_res = client.get("/api/v1/goals?category=casa&status=concluida", headers=headers_a)
    assert list_res.status_code == 200
    assert len(list_res.json()) == 1
    assert list_res.json()[0]["id"] == goal_id

    # Apaga etapa e depois apaga meta
    del_step = client.delete(
        f"/api/v1/goals/{goal_id}/steps/{steps[1]['id']}",
        headers=headers_a,
    )
    assert del_step.status_code == 200
    assert len(del_step.json()["steps"]) == 1

    del_goal = client.delete(f"/api/v1/goals/{goal_id}", headers=headers_a)
    assert del_goal.status_code == 204

    list_after = client.get("/api/v1/goals", headers=headers_a)
    assert list_after.status_code == 200
    assert list_after.json() == []
