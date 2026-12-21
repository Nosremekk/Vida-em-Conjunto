from __future__ import annotations

import json
from datetime import date, timedelta

from fastapi.testclient import TestClient

from app.config import Settings
from app.db import get_db_connection
from app.games.crossword_engine import (
    compute_crossword_streak,
    crossword_today_sp,
    daily_puzzle_for_date,
)


def _get_raw_state(settings: Settings, game_id: str) -> dict:
    with get_db_connection(settings.db_path) as conn:
        row = conn.execute("SELECT state_json FROM games WHERE id = ?", (game_id,)).fetchone()
        assert row is not None
        return json.loads(row[0])


def test_status_note_update_and_clear(
    client: TestClient,
    headers_a: dict[str, str],
    headers_b: dict[str, str],
) -> None:
    updated = client.patch(
        "/api/v1/users/me",
        headers=headers_a,
        json={"status_note": "no trabalho"},
    )
    assert updated.status_code == 200
    assert updated.json()["status_note"] == "no trabalho"
    assert updated.json()["status_updated_at"] is not None

    # Parceiro B vê o status de A em /auth/me e /couple
    me_b = client.get("/api/v1/auth/me", headers=headers_b).json()
    assert me_b["partner"]["status_note"] == "no trabalho"

    # Limpar status
    cleared = client.patch("/api/v1/me", headers=headers_a, json={"status_note": ""})
    assert cleared.status_code == 200
    assert cleared.json()["status_note"] is None
    assert cleared.json()["status_updated_at"] is None


def test_hangman_setup_hidden_word_win_and_six_wrong_loss(
    client: TestClient,
    headers_a: dict[str, str],
    headers_b: dict[str, str],
) -> None:
    # Partida 1: vitória do adivinhador (B)
    g1 = client.post(
        "/api/v1/games",
        headers=headers_a,
        json={"game_type": "hangman", "mode": "live"},
    )
    assert g1.status_code == 201
    gid1 = g1.json()["id"]
    guesser_id = g1.json()["players"]["guesser"]

    # A define palavra e dica
    set_resp = client.post(
        f"/api/v1/games/{gid1}/moves",
        headers=headers_a,
        json={"move": {"action": "set_word", "word": "Café", "hint": "Bebida da manhã"}},
    )
    assert set_resp.status_code == 200
    assert set_resp.json()["state"]["phase"] == "playing"
    assert set_resp.json()["state"]["revealed_word"] == "CAFE"

    # B consulta o jogo: NÃO vê revealed_word enquanto ativo
    detail_b = client.get(f"/api/v1/games/{gid1}", headers=headers_b).json()
    assert detail_b["state"]["revealed_word"] is None
    assert detail_b["state"]["hint"] == "Bebida da manhã"
    assert detail_b["state"]["masked_word"] == [None, None, None, None]

    # B acerta as letras C, A, F, E
    last = None
    for ch in ("C", "A", "F", "E"):
        r = client.post(
            f"/api/v1/games/{gid1}/moves",
            headers=headers_b,
            json={"move": {"action": "guess_letter", "letter": ch}},
        )
        assert r.status_code == 200
        last = r.json()
    assert last is not None
    assert last["status"] == "finished"
    assert last["termination_reason"] == "hangman_solved"
    assert last["winner_user_id"] == guesser_id
    assert last["state"]["revealed_word"] == "CAFE"

    # Partida 2: derrota em 6 erros
    g2 = client.post(
        "/api/v1/games",
        headers=headers_a,
        json={"game_type": "hangman", "mode": "async"},
    ).json()
    gid2 = g2["id"]
    setter_id = g2["players"]["setter"]
    client.post(
        f"/api/v1/games/{gid2}/moves",
        headers=headers_a,
        json={"move": {"action": "set_word", "word": "SOL"}},
    )
    last2 = None
    for ch in ("A", "B", "C", "D", "E", "F"):
        r = client.post(
            f"/api/v1/games/{gid2}/moves",
            headers=headers_b,
            json={"move": {"action": "guess_letter", "letter": ch}},
        )
        assert r.status_code == 200
        last2 = r.json()
    assert last2 is not None
    assert last2["status"] == "finished"
    assert last2["termination_reason"] == "hangman_failed"
    assert last2["winner_user_id"] == setter_id
    assert last2["state"]["wrong_count"] == 6
    assert last2["state"]["revealed_word"] == "SOL"


def test_crossword_daily_dedup_streak_sizes_and_completion(
    client: TestClient,
    test_settings: Settings,
    headers_a: dict[str, str],
    headers_b: dict[str, str],
) -> None:
    today_str = crossword_today_sp()
    yesterday_str = (date.fromisoformat(today_str) - timedelta(days=1)).isoformat()

    # Determinístico para a mesma data
    assert daily_puzzle_for_date(today_str)["id"] == daily_puzzle_for_date(today_str)["id"]

    # Verifica criação nos 3 tamanhos livres (5x5, 7x7, 9x9) e ocultação da solução
    for sz in (5, 7, 9):
        free_g = client.post(
            "/api/v1/games",
            headers=headers_a,
            json={
                "game_type": "crossword",
                "mode": "live",
                "config": {"mode": "free", "size": sz, "difficulty": "medio"},
            },
        )
        assert free_g.status_code == 201
        st = free_g.json()["state"]
        assert st["size"] == sz
        assert st["mode"] == "free"
        assert "solution_grid" not in st
        assert len(st["across_clues"]) >= 1

    # Cria Cruzadas do Dia de ontem e resolve cooperativamente
    y_resp = client.post(
        "/api/v1/games",
        headers=headers_a,
        json={
            "game_type": "crossword",
            "mode": "live",
            "config": {"mode": "daily", "daily_date": yesterday_str},
        },
    )
    assert y_resp.status_code == 201
    y_id = y_resp.json()["id"]
    y_sol = _get_raw_state(test_settings, y_id)["solution_grid"]
    last_y = None
    for r_idx, row in enumerate(y_sol):
        for c_idx, ch in enumerate(row):
            if ch is None:
                continue
            hdrs = headers_a if (r_idx + c_idx) % 2 == 0 else headers_b
            res = client.post(
                f"/api/v1/games/{y_id}/moves",
                headers=hdrs,
                json={"move": {"action": "set", "row": r_idx, "col": c_idx, "letter": ch}},
            )
            assert res.status_code == 200
            last_y = res.json()
    assert last_y is not None
    assert last_y["status"] == "finished"
    assert last_y["termination_reason"] == "crossword_solved"
    assert last_y["state"]["streak"] == 1

    # Cruzadas do Dia de hoje: deduplicação retorna o mesmo ID
    t1 = client.post(
        "/api/v1/games",
        headers=headers_a,
        json={"game_type": "crossword", "mode": "live"},
    )
    t2 = client.post(
        "/api/v1/games",
        headers=headers_b,
        json={"game_type": "crossword", "mode": "live", "config": {"mode": "daily"}},
    )
    assert t1.status_code == 201 and t2.status_code == 201
    assert t1.json()["id"] == t2.json()["id"]
    assert t1.json()["state"]["daily_date"] == today_str
    assert compute_crossword_streak({yesterday_str, today_str}, reference_date=today_str) == 2


def test_crossword_bank_high_density_and_real_intersections() -> None:
    from app.games.crossword_engine import CROSSWORD_BANK, _extract_structure

    for puzzle in CROSSWORD_BANK:
        struct = _extract_structure(puzzle)
        sz = struct["size"]
        density = struct["total_cells"] / (sz * sz)
        assert density >= 0.65, f"{puzzle['id']} densidade baixa: {density:.2f}"
        assert len(struct["across_clues"]) >= 3
        assert len(struct["down_clues"]) >= 3

        across_cells = {
            (r, c) for cl in struct["across_clues"] for r, c in cl["cells"]
        }
        down_cells = {
            (r, c) for cl in struct["down_clues"] for r, c in cl["cells"]
        }
        # Todas as palavras horizontais devem cruzar com pelo menos uma vertical
        for cl in struct["across_clues"]:
            assert any((r, c) in down_cells for r, c in cl["cells"]), puzzle["id"]
        for cl in struct["down_clues"]:
            assert any((r, c) in across_cells for r, c in cl["cells"]), puzzle["id"]
