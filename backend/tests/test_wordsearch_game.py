from __future__ import annotations

import json
import sqlite3

from fastapi.testclient import TestClient

from app.games.wordsearch_engine import compute_wordsearch_streak


def test_wordsearch_daily_dedup_hint_cooperative_and_completion(
    client: TestClient,
    headers_a: dict[str, str],
    headers_b: dict[str, str],
    test_settings,
) -> None:
    # Verifica registro em /games/types
    types_res = client.get("/api/v1/games/types", headers=headers_a)
    assert types_res.status_code == 200
    assert any(t["game_type"] == "wordsearch" for t in types_res.json())

    # Cria partida diária e confirma deduplicação
    g1 = client.post(
        "/api/v1/games",
        headers=headers_a,
        json={
            "game_type": "wordsearch",
            "mode": "live",
            "config": {"mode": "daily", "daily_date": "2026-12-31"},
        },
    )
    assert g1.status_code == 201
    game_id = g1.json()["id"]
    state = g1.json()["state"]
    assert state["mode"] == "daily"
    assert state["daily_date"] == "2026-12-31"
    assert state["size"] == 10
    assert len(state["grid"]) == 10
    assert state["total_words"] >= 6
    assert "placements" not in state  # coordenadas não vazam no estado público

    g1_dup = client.post(
        "/api/v1/games",
        headers=headers_b,
        json={
            "game_type": "wordsearch",
            "mode": "live",
            "config": {"mode": "daily", "daily_date": "2026-12-31"},
        },
    )
    assert g1_dup.status_code == 201
    assert g1_dup.json()["id"] == game_id

    # Pede uma dica
    hint_res = client.post(
        f"/api/v1/games/{game_id}/moves",
        headers=headers_a,
        json={"move": {"action": "hint"}},
    )
    assert hint_res.status_code == 200
    assert hint_res.json()["state"]["hints_used"] == 1
    assert len(hint_res.json()["state"]["hint_cells"]) == 1

    # Seleção errada retorna 400
    bad_sel = client.post(
        f"/api/v1/games/{game_id}/moves",
        headers=headers_a,
        json={"move": {"action": "select", "start": [0, 0], "end": [0, 0]}},
    )
    assert bad_sel.status_code == 400

    # Lê placements diretamente do banco para simular ambos encontrando todas as palavras
    conn = sqlite3.connect(test_settings.db_path)
    try:
        raw = conn.execute("SELECT state_json FROM games WHERE id = ?", (game_id,)).fetchone()
        placements = json.loads(raw[0])["placements"]
    finally:
        conn.close()

    last_resp = None
    for idx, p in enumerate(placements):
        hdr = headers_a if idx % 2 == 0 else headers_b
        # Testa tanto start->end quanto end->start
        s, e = (p["start"], p["end"]) if idx % 2 == 0 else (p["end"], p["start"])
        resp = client.post(
            f"/api/v1/games/{game_id}/moves",
            headers=hdr,
            json={"move": {"action": "select", "start": s, "end": e}},
        )
        assert resp.status_code == 200
        last_resp = resp.json()

    assert last_resp is not None
    assert last_resp["status"] == "finished"
    assert last_resp["termination_reason"] == "wordsearch_solved"
    assert last_resp["state"]["found_count"] == len(placements)

    # Modo livre com tamanho 8x8
    free_res = client.post(
        "/api/v1/games",
        headers=headers_a,
        json={"game_type": "wordsearch", "mode": "live", "config": {"mode": "free", "size": 8}},
    )
    assert free_res.status_code == 201
    assert free_res.json()["state"]["mode"] == "free"
    assert free_res.json()["state"]["size"] == 8

    # Streak
    assert (
        compute_wordsearch_streak(
            {"2026-12-30", "2026-12-31"}, reference_date="2026-12-31"
        )
        == 2
    )
