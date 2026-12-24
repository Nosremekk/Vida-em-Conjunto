from __future__ import annotations

import unicodedata

from fastapi.testclient import TestClient

from app.games.drawguess_engine import DRAWGUESS_WORDS, DrawGuessEngine


def _strip_accents_upper(word: str) -> str:
    decomposed = unicodedata.normalize("NFD", word.strip())
    return "".join(ch for ch in decomposed if unicodedata.category(ch) != "Mn").upper()


def test_word_list_quality() -> None:
    assert len(DRAWGUESS_WORDS) >= 80
    norms = [_strip_accents_upper(w).lower() for w in DRAWGUESS_WORDS]
    assert len(norms) == len(set(norms))


def test_drawguess_full_sync_flow_and_secret_masking(
    client: TestClient,
    headers_a: dict[str, str],
    headers_b: dict[str, str],
) -> None:
    me_a = client.get("/api/v1/auth/me", headers=headers_a).json()["user"]
    me_b = client.get("/api/v1/auth/me", headers=headers_b).json()["user"]

    # Verifica registro em /games/types
    types_res = client.get("/api/v1/games/types", headers=headers_a)
    assert types_res.status_code == 200
    assert any(t["game_type"] == "drawguess" for t in types_res.json())

    # Cria partida de 2 rodadas
    create_res = client.post(
        "/api/v1/games",
        headers=headers_a,
        json={
            "game_type": "drawguess",
            "mode": "live",
            "config": {"rounds_total": 2, "round_seconds": 90},
        },
    )
    assert create_res.status_code == 201
    game_id = create_res.json()["id"]
    assert create_res.json()["state"]["phase"] == "lobby"
    assert create_res.json()["state"]["rounds_total"] == 2

    # Lobby: ambos ficam prontos -> choosing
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
        json={"move": {"action": "ready"}},
    )
    assert r2.status_code == 200
    assert r2.json()["state"]["phase"] == "choosing"
    # B é o adivinhador na rodada 1: word_choices DEVE estar vazio
    assert r2.json()["state"]["word_choices"] == []

    # REST GET para A (desenhista) mostra 3 opções; para B (adivinhador) mostra []
    detail_a = client.get(f"/api/v1/games/{game_id}", headers=headers_a).json()
    detail_b = client.get(f"/api/v1/games/{game_id}", headers=headers_b).json()
    assert detail_a["state"]["drawer_id"] == me_a["id"]
    assert detail_a["state"]["guesser_id"] == me_b["id"]
    assert len(detail_a["state"]["word_choices"]) == 3
    assert detail_b["state"]["word_choices"] == []

    # B não pode escolher palavra
    bad_choose = client.post(
        f"/api/v1/games/{game_id}/moves",
        headers=headers_b,
        json={"move": {"action": "choose_word", "index": 0}},
    )
    assert bad_choose.status_code == 403

    # A escolhe a primeira palavra -> drawing
    chosen_word = detail_a["state"]["word_choices"][0]
    choose_res = client.post(
        f"/api/v1/games/{game_id}/moves",
        headers=headers_a,
        json={"move": {"action": "choose_word", "index": 0}},
    )
    assert choose_res.status_code == 200
    assert choose_res.json()["state"]["phase"] == "drawing"
    assert choose_res.json()["state"]["secret_word"] == chosen_word
    assert choose_res.json()["state"]["word_length"] == len(chosen_word)

    # REST GET para B não vaza secret_word, apenas word_length
    draw_b = client.get(f"/api/v1/games/{game_id}", headers=headers_b).json()
    assert draw_b["state"]["secret_word"] is None
    assert draw_b["state"]["word_length"] == len(chosen_word)
    assert draw_b["state"]["word_choices"] == []

    # Histórico de moves não vaza secret_word
    moves_res = client.get(f"/api/v1/games/{game_id}/moves", headers=headers_b).json()
    for m in moves_res:
        assert "secret_word" not in m["move"]
        assert "word" not in m["move"]

    # B não pode desenhar
    bad_draw = client.post(
        f"/api/v1/games/{game_id}/moves",
        headers=headers_b,
        json={"move": {"action": "update_canvas", "strokes": []}},
    )
    assert bad_draw.status_code == 403

    # A envia traços (com ponto fora de 0..1000 para validar clamping)
    canvas_res = client.post(
        f"/api/v1/games/{game_id}/moves",
        headers=headers_a,
        json={
            "move": {
                "action": "update_canvas",
                "strokes": [
                    {
                        "color": "#b85d43",
                        "points": [[-10, 50], [500, 1200]],
                    }
                ],
            }
        },
    )
    assert canvas_res.status_code == 200
    strokes = canvas_res.json()["state"]["strokes"]
    assert len(strokes) == 1
    assert strokes[0]["color"] == "#B85D43"
    assert strokes[0]["points"] == [[0.0, 50.0], [500.0, 1000.0]]

    # B vê os traços em tempo real
    draw_b_after = client.get(f"/api/v1/games/{game_id}", headers=headers_b).json()
    assert len(draw_b_after["state"]["strokes"]) == 1

    # A não pode enviar palpite
    bad_guess = client.post(
        f"/api/v1/games/{game_id}/moves",
        headers=headers_a,
        json={"move": {"action": "guess", "text": "teste"}},
    )
    assert bad_guess.status_code == 403

    # B erra um palpite -> registrado para ambos
    wrong_guess = client.post(
        f"/api/v1/games/{game_id}/moves",
        headers=headers_b,
        json={"move": {"action": "guess", "text": "PalpiteErradoXYZ"}},
    )
    assert wrong_guess.status_code == 200
    assert wrong_guess.json()["state"]["phase"] == "drawing"
    assert len(wrong_guess.json()["state"]["guesses"]) == 1
    assert wrong_guess.json()["state"]["guesses"][0]["correct"] is False
    assert wrong_guess.json()["state"]["secret_word"] is None

    # B acerta com acento removido e caixa alta -> round_end
    normalized_guess = _strip_accents_upper(chosen_word)
    right_guess = client.post(
        f"/api/v1/games/{game_id}/moves",
        headers=headers_b,
        json={"move": {"action": "guess", "text": normalized_guess}},
    )
    assert right_guess.status_code == 200
    st1 = right_guess.json()["state"]
    assert st1["phase"] == "round_end"
    assert st1["round_winner_id"] == me_b["id"]
    assert st1["secret_word"] == chosen_word
    assert st1["round_points"][me_a["id"]] == 10
    assert 10 <= st1["round_points"][me_b["id"]] <= 15

    # Avança para rodada 2 -> inverte desenhista e adivinhador
    next_res = client.post(
        f"/api/v1/games/{game_id}/moves",
        headers=headers_a,
        json={"move": {"action": "next_round"}},
    )
    assert next_res.status_code == 200
    st2 = next_res.json()["state"]
    assert st2["phase"] == "choosing"
    assert st2["current_round"] == 2
    assert st2["drawer_id"] == me_b["id"]
    assert st2["guesser_id"] == me_a["id"]
    # Agora A é adivinhador -> não vê word_choices
    assert st2["word_choices"] == []

    # B (agora desenhista) vê suas 3 opções e escolhe a primeira
    detail_b2 = client.get(f"/api/v1/games/{game_id}", headers=headers_b).json()
    assert len(detail_b2["state"]["word_choices"]) == 3
    word2 = detail_b2["state"]["word_choices"][0]

    choose2 = client.post(
        f"/api/v1/games/{game_id}/moves",
        headers=headers_b,
        json={"move": {"action": "choose_word", "word": word2}},
    )
    assert choose2.status_code == 200
    assert choose2.json()["state"]["phase"] == "drawing"

    # A (adivinhador) não vê secret_word
    check_a2 = client.get(f"/api/v1/games/{game_id}", headers=headers_a).json()
    assert check_a2["state"]["secret_word"] is None

    # B pula a rodada (give_up_round) -> round_end revelando palavra, 0 pts
    skip_res = client.post(
        f"/api/v1/games/{game_id}/moves",
        headers=headers_b,
        json={"move": {"action": "give_up_round"}},
    )
    assert skip_res.status_code == 200
    assert skip_res.json()["state"]["phase"] == "round_end"
    assert skip_res.json()["state"]["secret_word"] == word2
    assert skip_res.json()["state"]["round_end_reason"] == "gave_up"
    assert skip_res.json()["state"]["round_winner_id"] is None

    # Encerra partida (rodada 2 de 2)
    finish_res = client.post(
        f"/api/v1/games/{game_id}/moves",
        headers=headers_b,
        json={"move": {"action": "next_round"}},
    )
    assert finish_res.status_code == 200
    final = finish_res.json()
    assert final["status"] == "finished"
    assert final["winner_user_id"] == me_b["id"]
    assert final["termination_reason"] == "drawguess_completed"


def test_engine_public_state_masks_for_ws_broadcast_none_viewer() -> None:
    engine = DrawGuessEngine()
    init = engine.create_initial_state(creator_id="u1", opponent_id="u2", config={})
    r1 = engine.validate_and_apply_move(
        state=init.state,
        history=init.history,
        players=init.players,
        player_id="u1",
        move_payload={"action": "ready"},
    )
    r2 = engine.validate_and_apply_move(
        state=r1.state,
        history=r1.history,
        players=init.players,
        player_id="u2",
        move_payload={"action": "ready"},
    )
    # Broadcast (viewer_user_id=None) durante choosing não expõe word_choices
    pub_choosing = engine.get_public_state(
        state=r2.state,
        history=r2.history,
        players=init.players,
        viewer_user_id=None,
    )
    assert pub_choosing["word_choices"] == []
    assert pub_choosing["secret_word"] is None

    # Escolhe palavra e verifica broadcast durante drawing
    r3 = engine.validate_and_apply_move(
        state=r2.state,
        history=r2.history,
        players=init.players,
        player_id="u1",
        move_payload={"action": "choose_word", "index": 0},
    )
    pub_drawing_none = engine.get_public_state(
        state=r3.state,
        history=r3.history,
        players=init.players,
        viewer_user_id=None,
    )
    pub_drawing_guesser = engine.get_public_state(
        state=r3.state,
        history=r3.history,
        players=init.players,
        viewer_user_id="u2",
    )
    pub_drawing_drawer = engine.get_public_state(
        state=r3.state,
        history=r3.history,
        players=init.players,
        viewer_user_id="u1",
    )
    assert pub_drawing_none["secret_word"] is None
    assert pub_drawing_guesser["secret_word"] is None
    assert pub_drawing_drawer["secret_word"] == r3.state["secret_word"]
    assert pub_drawing_none["word_length"] == len(r3.state["secret_word"])

    # Testa timeout revelando palavra
    r4 = engine.validate_and_apply_move(
        state=r3.state,
        history=r3.history,
        players=init.players,
        player_id="u2",
        move_payload={"action": "timeout"},
    )
    pub_end = engine.get_public_state(
        state=r4.state,
        history=r4.history,
        players=init.players,
        viewer_user_id="u2",
    )
    assert pub_end["phase"] == "round_end"
    assert pub_end["round_end_reason"] == "timeout"
    assert pub_end["secret_word"] == r3.state["secret_word"]
