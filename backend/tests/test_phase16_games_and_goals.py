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


def test_geoguess_qa_three_guesses_and_alternating_roles(
    client: TestClient, headers_a: dict[str, str], headers_b: dict[str, str]
) -> None:
    rnd_res = client.get("/api/v1/games/geoguess/random", headers=headers_a)
    assert rnd_res.status_code == 200
    assert "name" in rnd_res.json()

    create_res = client.post(
        "/api/v1/games",
        headers=headers_a,
        json={
            "game_type": "geoguess",
            "mode": "live",
            "config": {"rounds": 2},
        },
    )
    assert create_res.status_code == 201, create_res.text
    game = create_res.json()
    game_id = game["id"]
    a_id = game["state"]["partner_a_id"]
    b_id = game["state"]["partner_b_id"]
    assert game["state"]["phase"] == "picking"
    assert game["state"]["setter_id"] == a_id
    assert game["state"]["guesser_id"] == b_id

    # Alice escolhe Jardim Botânico de Singapura
    pick_res = client.post(
        f"/api/v1/games/{game_id}/moves",
        headers=headers_a,
        json={
            "move": {
                "action": "pick_place",
                "name": "Jardim Botânico de Singapura",
                "lat": 1.3138,
                "lng": 103.8159,
            }
        },
    )
    assert pick_res.status_code == 200, pick_res.text
    assert pick_res.json()["state"]["phase"] == "playing"
    assert pick_res.json()["state"]["current"]["place"]["name"] == "Jardim Botânico de Singapura"

    # Bruno consulta o jogo: lugar secreto deve estar oculto
    bob_view = client.get(f"/api/v1/games/{game_id}", headers=headers_b)
    assert bob_view.status_code == 200
    assert bob_view.json()["state"]["current"]["place"] is None
    assert bob_view.json()["state"]["current"]["place_set"] is True
    assert bob_view.json()["state"]["guesses_remaining"] == 3

    # Bruno faz pergunta e Alice responde "nao"
    ask_res = client.post(
        f"/api/v1/games/{game_id}/moves",
        headers=headers_b,
        json={"move": {"action": "ask", "question": "É na Europa?"}},
    )
    assert ask_res.status_code == 200
    ans_res = client.post(
        f"/api/v1/games/{game_id}/moves",
        headers=headers_a,
        json={"move": {"action": "answer", "question_index": 0, "answer": "nao"}},
    )
    assert ans_res.status_code == 200
    assert ans_res.json()["state"]["current"]["questions"][0]["answer"] == "nao"

    # Chute 1 errado -> Alice recusa -> restam 2 chutes
    g1 = client.post(
        f"/api/v1/games/{game_id}/moves",
        headers=headers_b,
        json={"move": {"action": "guess", "guess": "Central Park"}},
    )
    assert g1.status_code == 200
    assert g1.json()["state"]["current"]["guesses"][0]["status"] == "pending"

    j1 = client.post(
        f"/api/v1/games/{game_id}/moves",
        headers=headers_a,
        json={"move": {"action": "judge_guess", "guess_index": 0, "correct": False}},
    )
    assert j1.status_code == 200
    assert j1.json()["state"]["guesses_remaining"] == 2
    assert j1.json()["state"]["phase"] == "playing"

    # Chute 2 exato (sem acento) -> acerto automático e revela o lugar!
    g2 = client.post(
        f"/api/v1/games/{game_id}/moves",
        headers=headers_b,
        json={"move": {"action": "guess", "guess": "Jardim Botanico de Singapura"}},
    )
    assert g2.status_code == 200
    r1_done = g2.json()["state"]
    assert r1_done["phase"] == "round_result"
    assert r1_done["current"]["won"] is True
    assert r1_done["scores"][b_id] == 1
    assert r1_done["current"]["place"]["name"] == "Jardim Botânico de Singapura"

    # Próxima rodada: revezamento (agora Bruno escolhe e Alice adivinha)
    nxt = client.post(
        f"/api/v1/games/{game_id}/moves",
        headers=headers_a,
        json={"move": {"action": "next_round"}},
    )
    assert nxt.status_code == 200
    assert nxt.json()["state"]["current_round"] == 2
    assert nxt.json()["state"]["phase"] == "picking"
    assert nxt.json()["state"]["setter_id"] == b_id
    assert nxt.json()["state"]["guesser_id"] == a_id

    # Bruno escolhe Coliseu; Alice erra 3 chutes -> fim da rodada e da partida (Bruno vence 1x0)
    client.post(
        f"/api/v1/games/{game_id}/moves",
        headers=headers_b,
        json={"move": {"action": "pick_place", "name": "Coliseu"}},
    )
    for idx, wrong in enumerate(["Torre Eiffel", "Big Ben", "Partenon"]):
        client.post(
            f"/api/v1/games/{game_id}/moves",
            headers=headers_a,
            json={"move": {"action": "guess", "guess": wrong}},
        )
        res_j = client.post(
            f"/api/v1/games/{game_id}/moves",
            headers=headers_b,
            json={"move": {"action": "judge_guess", "guess_index": idx, "correct": False}},
        )
        assert res_j.status_code == 200

    assert res_j.json()["state"]["phase"] == "round_result"
    assert res_j.json()["state"]["current"]["won"] is False

    end_res = client.post(
        f"/api/v1/games/{game_id}/moves",
        headers=headers_b,
        json={"move": {"action": "next_round"}},
    )
    assert end_res.status_code == 200
    final = end_res.json()
    assert final["status"] == "finished"
    assert final["winner_user_id"] == b_id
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


def test_reset_games_scoreboard(client: TestClient, headers_a: dict[str, str]) -> None:
    g1 = client.post(
        "/api/v1/games",
        headers=headers_a,
        json={"game_type": "tictactoe", "mode": "live", "config": {}},
    ).json()["id"]
    g2 = client.post(
        "/api/v1/games",
        headers=headers_a,
        json={"game_type": "tictactoe", "mode": "live", "config": {}},
    ).json()["id"]

    # Encerra g1 por desistência; g2 fica ativa
    client.post(f"/api/v1/games/{g1}/resign", headers=headers_a)

    # Reset apenas encerradas -> remove g1, mantém g2
    r1 = client.post("/api/v1/games/reset-scoreboard", headers=headers_a)
    assert r1.status_code == 200
    assert r1.json()["deleted"] == 1
    rem = client.get("/api/v1/games", headers=headers_a).json()["items"]
    assert len(rem) == 1
    assert rem[0]["id"] == g2

    # Reset tudo -> remove g2 também
    r2 = client.post("/api/v1/games/reset-scoreboard?include_active=true", headers=headers_a)
    assert r2.status_code == 200
    assert r2.json()["deleted"] == 1
    assert client.get("/api/v1/games", headers=headers_a).json()["items"] == []


def test_widget_pin_and_unpin_toggle(client: TestClient, headers_a: dict[str, str]) -> None:
    post_res = client.post(
        "/api/v1/posts",
        headers=headers_a,
        json={"kind": "note", "body": "Lembrete no widget", "send_to_widget": False},
    )
    assert post_res.status_code == 201
    post_id = post_res.json()["id"]

    pin_res = client.post(f"/api/v1/posts/{post_id}/pin-widget", headers=headers_a)
    assert pin_res.status_code == 200
    assert pin_res.json()["post"]["id"] == post_id

    unpin_res = client.delete("/api/v1/widget/pin", headers=headers_a)
    assert unpin_res.status_code == 200
    assert unpin_res.json()["post"] is None

    latest = client.get("/api/v1/widget/latest", headers=headers_a)
    assert latest.status_code == 200
    assert latest.json()["post"] is None
