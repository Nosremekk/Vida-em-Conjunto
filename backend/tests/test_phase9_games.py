from __future__ import annotations

import json

from fastapi.testclient import TestClient

from app.config import Settings
from app.db import get_db_connection


def _get_raw_state(settings: Settings, game_id: str) -> dict:
    with get_db_connection(settings.db_path) as conn:
        row = conn.execute("SELECT state_json FROM games WHERE id = ?", (game_id,)).fetchone()
        assert row is not None
        return json.loads(row[0])


def test_sudoku_notes_undo_and_limited_hints(
    client: TestClient,
    test_settings: Settings,
    headers_a: dict[str, str],
    headers_b: dict[str, str],
) -> None:
    created = client.post(
        "/api/v1/games",
        headers=headers_a,
        json={"game_type": "sudoku", "mode": "live", "config": {"difficulty": "facil"}},
    )
    assert created.status_code == 201
    game = created.json()
    gid = game["id"]
    assert "solution" not in game["state"]
    assert game["state"]["hints_used"] == 0
    assert game["state"]["max_hints"] == 3
    assert game["state"]["can_undo"] is False

    # Undo sem lances restantes -> 400 NOTHING_TO_UNDO
    no_undo = client.post(
        f"/api/v1/games/{gid}/moves",
        headers=headers_a,
        json={"move": {"action": "undo"}},
    )
    assert no_undo.status_code == 400
    assert no_undo.json()["error"]["code"] == "NOTHING_TO_UNDO"

    initial = game["state"]["initial_board"]
    raw = _get_raw_state(test_settings, gid)
    solution = raw["solution"]
    empties = [(r, c) for r in range(9) for c in range(9) if initial[r][c] == 0]
    assert len(empties) >= 5

    r0, c0 = empties[0]
    # 1. Modo lápis (anotar candidato e remover candidato)
    note_add = client.post(
        f"/api/v1/games/{gid}/moves",
        headers=headers_a,
        json={"move": {"action": "note", "row": r0, "col": c0, "value": 4}},
    )
    assert note_add.status_code == 200
    assert note_add.json()["state"]["notes"][f"{r0},{c0}"] == [4]

    note_toggle_off = client.post(
        f"/api/v1/games/{gid}/moves",
        headers=headers_b,
        json={"move": {"action": "note", "row": r0, "col": c0, "value": 4}},
    )
    assert note_toggle_off.status_code == 200
    assert f"{r0},{c0}" not in note_toggle_off.json()["state"]["notes"]

    # 2. Preencher célula e depois desfazer (undo)
    val0 = solution[r0][c0]
    filled = client.post(
        f"/api/v1/games/{gid}/moves",
        headers=headers_a,
        json={"move": {"action": "set", "row": r0, "col": c0, "value": val0}},
    )
    assert filled.status_code == 200
    assert filled.json()["state"]["current_board"][r0][c0] == val0
    assert filled.json()["state"]["can_undo"] is True

    undone = client.post(
        f"/api/v1/games/{gid}/moves",
        headers=headers_b,
        json={"move": {"action": "undo"}},
    )
    assert undone.status_code == 200
    assert undone.json()["state"]["current_board"][r0][c0] == 0

    # 3. Dica limitada (até 3)
    for idx in range(3):
        hr, hc = empties[idx]
        hint_resp = client.post(
            f"/api/v1/games/{gid}/moves",
            headers=headers_a if idx % 2 == 0 else headers_b,
            json={"move": {"action": "hint", "row": hr, "col": hc}},
        )
        assert hint_resp.status_code == 200
        st = hint_resp.json()["state"]
        assert "solution" not in st
        assert st["hints_used"] == idx + 1
        assert st["current_board"][hr][hc] == solution[hr][hc]

    # 4ª dica deve ser rejeitada
    hr4, hc4 = empties[3]
    no_hints = client.post(
        f"/api/v1/games/{gid}/moves",
        headers=headers_a,
        json={"move": {"action": "hint", "row": hr4, "col": hc4}},
    )
    assert no_hints.status_code == 400
    assert no_hints.json()["error"]["code"] == "NO_HINTS_LEFT"


def test_termo_hidden_secret_win_and_failure(
    client: TestClient,
    test_settings: Settings,
    headers_a: dict[str, str],
    headers_b: dict[str, str],
) -> None:
    # Partida 1: vitória cooperativa
    g1 = client.post(
        "/api/v1/games",
        headers=headers_a,
        json={"game_type": "termo", "mode": "live"},
    )
    assert g1.status_code == 201
    gid1 = g1.json()["id"]
    assert "secret_word" not in g1.json()["state"]
    assert g1.json()["state"]["revealed_word"] is None

    secret1 = _get_raw_state(test_settings, gid1)["secret_word"]
    assert len(secret1) == 5

    # Palpite inválido (tamanho != 5)
    bad = client.post(
        f"/api/v1/games/{gid1}/moves",
        headers=headers_a,
        json={"move": {"word": "SOL"}},
    )
    assert bad.status_code == 400

    # Palpite errado primeiro
    wrong_word = "CASAL" if secret1 != "CASAL" else "LIVRO"
    r1 = client.post(
        f"/api/v1/games/{gid1}/moves",
        headers=headers_a,
        json={"move": {"word": wrong_word}},
    )
    assert r1.status_code == 200
    assert r1.json()["status"] == "active"
    assert len(r1.json()["state"]["guesses"]) == 1
    assert len(r1.json()["state"]["guesses"][0]["feedback"]) == 5
    assert r1.json()["state"]["revealed_word"] is None

    # Parceiro B acerta a palavra secreta (cooperativo)
    r2 = client.post(
        f"/api/v1/games/{gid1}/moves",
        headers=headers_b,
        json={"move": {"word": secret1.lower()}},
    )
    assert r2.status_code == 200
    assert r2.json()["status"] == "finished"
    assert r2.json()["termination_reason"] == "termo_solved"
    assert r2.json()["state"]["revealed_word"] == secret1

    # Partida 2: 6 erros -> termo_failed e revela palavra
    g2 = client.post(
        "/api/v1/games",
        headers=headers_a,
        json={"game_type": "termo", "mode": "async"},
    )
    gid2 = g2.json()["id"]
    secret2 = _get_raw_state(test_settings, gid2)["secret_word"]
    miss_word = "PEDRA" if secret2 != "PEDRA" else "CHUVA"
    last = None
    for i in range(6):
        last = client.post(
            f"/api/v1/games/{gid2}/moves",
            headers=headers_a if i % 2 == 0 else headers_b,
            json={"move": {"word": miss_word}},
        )
        assert last.status_code == 200
    assert last is not None
    assert last.json()["status"] == "finished"
    assert last.json()["termination_reason"] == "termo_failed"
    assert last.json()["state"]["revealed_word"] == secret2


def test_battleship_setup_hidden_ships_turns_and_sinking(
    client: TestClient,
    headers_a: dict[str, str],
    headers_b: dict[str, str],
) -> None:
    created = client.post(
        "/api/v1/games",
        headers=headers_a,
        json={"game_type": "battleship", "mode": "live"},
    )
    assert created.status_code == 201
    gid = created.json()["id"]
    p1_id = created.json()["players"]["p1"]
    assert created.json()["state"]["phase"] == "setup"

    # Frota manual válida para ambos (4, 3, 2, 2 em linhas 0..3 e 4..7)
    fleet_a = [
        {"cells": [[0, 0], [0, 1], [0, 2], [0, 3]]},
        {"cells": [[1, 0], [1, 1], [1, 2]]},
        {"cells": [[2, 0], [2, 1]]},
        {"cells": [[3, 0], [3, 1]]},
    ]
    fleet_b = [
        {"cells": [[4, 0], [4, 1], [4, 2], [4, 3]]},
        {"cells": [[5, 0], [5, 1], [5, 2]]},
        {"cells": [[6, 0], [6, 1]]},
        {"cells": [[7, 0], [7, 1]]},
    ]

    # A posiciona frota manual
    pa = client.post(
        f"/api/v1/games/{gid}/moves",
        headers=headers_a,
        json={"move": {"action": "place_fleet", "ships": fleet_a}},
    )
    assert pa.status_code == 200
    assert pa.json()["state"]["phase"] == "setup"
    assert pa.json()["state"]["my_ready"] is True
    assert len(pa.json()["state"]["my_ships"]) == 4

    # B consulta o jogo antes de posicionar: NÃO pode ver os navios de A
    detail_b = client.get(f"/api/v1/games/{gid}", headers=headers_b)
    assert detail_b.status_code == 200
    assert detail_b.json()["state"]["my_ships"] == []
    assert detail_b.json()["state"]["opponent_sunk_ships"] == []
    assert detail_b.json()["state"]["opponent_ready"] is True

    # B posiciona frota manual -> jogo muda para fase "playing" e turno do p1 (A)
    pb = client.post(
        f"/api/v1/games/{gid}/moves",
        headers=headers_b,
        json={"move": {"action": "place_fleet", "ships": fleet_b}},
    )
    assert pb.status_code == 200
    assert pb.json()["state"]["phase"] == "playing"
    assert pb.json()["turn_user_id"] == p1_id

    # B tenta atirar fora do turno -> 403 NOT_YOUR_TURN
    out_of_turn = client.post(
        f"/api/v1/games/{gid}/moves",
        headers=headers_b,
        json={"move": {"action": "fire", "row": 0, "col": 0}},
    )
    assert out_of_turn.status_code == 403
    assert out_of_turn.json()["error"]["code"] == "NOT_YOUR_TURN"

    # A afunda toda a frota de B (11 células), enquanto B erra tiros na linha 7 de A
    targets_b = [
        (4, 0),
        (4, 1),
        (4, 2),
        (4, 3),
        (5, 0),
        (5, 1),
        (5, 2),
        (6, 0),
        (6, 1),
        (7, 0),
        (7, 1),
    ]
    misses_for_b = [(7, c) for c in range(8)] + [(6, c) for c in range(4)]

    last = None
    for idx, (tr, tc) in enumerate(targets_b):
        shot_a = client.post(
            f"/api/v1/games/{gid}/moves",
            headers=headers_a,
            json={"move": {"action": "fire", "row": tr, "col": tc}},
        )
        assert shot_a.status_code == 200
        last = shot_a.json()
        if idx < len(targets_b) - 1:
            assert last["status"] == "active"
            mr, mc = misses_for_b[idx]
            shot_b = client.post(
                f"/api/v1/games/{gid}/moves",
                headers=headers_b,
                json={"move": {"action": "fire", "row": mr, "col": mc}},
            )
            assert shot_b.status_code == 200

    assert last is not None
    assert last["status"] == "finished"
    assert last["termination_reason"] == "fleet_sunk"
    assert last["winner_user_id"] == p1_id
    assert len(last["state"]["opponent_sunk_ships"]) == 4


def test_battleship_random_fleet_setup(
    client: TestClient,
    headers_a: dict[str, str],
    headers_b: dict[str, str],
) -> None:
    created = client.post(
        "/api/v1/games",
        headers=headers_a,
        json={"game_type": "battleship", "mode": "async"},
    )
    gid = created.json()["id"]

    r_a = client.post(
        f"/api/v1/games/{gid}/moves",
        headers=headers_a,
        json={"move": {"action": "place_fleet", "random": True}},
    )
    assert r_a.status_code == 200
    assert len(r_a.json()["state"]["my_ships"]) == 4

    r_b = client.post(
        f"/api/v1/games/{gid}/moves",
        headers=headers_b,
        json={"move": {"action": "place_fleet", "random": True}},
    )
    assert r_b.status_code == 200
    assert r_b.json()["state"]["phase"] == "playing"
