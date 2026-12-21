from __future__ import annotations

from typing import Any

from fastapi.testclient import TestClient

from app.games.base import GameEngine, InitialGameData, MoveResult
from app.games.registry import GAME_ENGINES, register_engine


def test_game_types_and_unknown_type_rejected(
    client: TestClient,
    headers_a: dict[str, str],
) -> None:
    types_resp = client.get("/api/v1/games/types", headers=headers_a)
    assert types_resp.status_code == 200
    types = types_resp.json()
    assert any(t["game_type"] == "chess" for t in types)

    bad = client.post(
        "/api/v1/games",
        headers=headers_a,
        json={"game_type": "jogo_inexistente", "mode": "async"},
    )
    assert bad.status_code == 400
    assert bad.json()["error"]["code"] == "UNKNOWN_GAME_TYPE"


def test_chess_turns_illegal_move_scholars_mate_and_ws(
    client: TestClient,
    headers_a: dict[str, str],
    headers_b: dict[str, str],
) -> None:
    # Alice cria partida de brancas
    created = client.post(
        "/api/v1/games",
        headers=headers_a,
        json={"game_type": "chess", "mode": "live", "config": {"color_preference": "white"}},
    )
    assert created.status_code == 201
    game = created.json()
    game_id = game["id"]
    alice_id = game["players"]["white"]
    assert game["turn_user_id"] == alice_id

    # Bruno tenta jogar fora de turno -> 403 NOT_YOUR_TURN
    out_of_turn = client.post(
        f"/api/v1/games/{game_id}/moves",
        headers=headers_b,
        json={"move": {"uci": "e7e5"}},
    )
    assert out_of_turn.status_code == 403
    assert out_of_turn.json()["error"]["code"] == "NOT_YOUR_TURN"

    # Alice tenta lance ilegal -> 400 ILLEGAL_MOVE
    illegal = client.post(
        f"/api/v1/games/{game_id}/moves",
        headers=headers_a,
        json={"move": {"uci": "e2e5"}},
    )
    assert illegal.status_code == 400
    assert illegal.json()["error"]["code"] == "ILLEGAL_MOVE"

    # Mate do Pastor (Scholar's Mate) com WebSocket conectado ouvindo em tempo real
    token_b = headers_b["Authorization"].split(" ", 1)[1]
    with client.websocket_connect(f"/ws/v1?token={token_b}") as ws_b:
        ws_b.send_json({"event": "game.subscribe", "payload": {"game_id": game_id}})
        sub_ack = ws_b.receive_json()
        assert sub_ack["event"] == "game.subscribed"

        sequence = [
            (headers_a, {"uci": "e2e4"}),   # 1. e4
            (headers_b, {"san": "e5"}),     # 1... e5
            (headers_a, {"san": "Qh5"}),    # 2. Qh5
            (headers_b, {"san": "Nc6"}),    # 2... Nc6
            (headers_a, {"san": "Bc4"}),    # 3. Bc4
            (headers_b, {"san": "Nf6"}),    # 3... Nf6
        ]
        for idx, (hdrs, move_payload) in enumerate(sequence, start=1):
            resp = client.post(
                f"/api/v1/games/{game_id}/moves",
                headers=hdrs,
                json={"move": move_payload},
            )
            assert resp.status_code == 200
            ev = ws_b.receive_json()
            assert ev["event"] == "game.moved"
            assert ev["payload"]["move_number"] == idx
            assert ev["payload"]["status"] == "active"

        # 4. Qxf7# (Xeque-mate!)
        mate_resp = client.post(
            f"/api/v1/games/{game_id}/moves",
            headers=headers_a,
            json={"move": {"san": "Qxf7#"}},
        )
        assert mate_resp.status_code == 200
        mate_game = mate_resp.json()
        assert mate_game["status"] == "finished"
        assert mate_game["winner_user_id"] == alice_id
        assert mate_game["termination_reason"] == "checkmate"
        assert mate_game["turn_user_id"] is None

        ev_moved = ws_b.receive_json()
        ev_finished = ws_b.receive_json()
        assert ev_moved["event"] == "game.moved"
        assert ev_moved["payload"]["move"]["san"] == "Qxf7#"
        assert ev_finished["event"] == "game.finished"
        assert ev_finished["payload"]["winner_user_id"] == alice_id
        assert ev_finished["payload"]["termination_reason"] == "checkmate"

    # Histórico de lances completo
    detail = client.get(f"/api/v1/games/{game_id}", headers=headers_a).json()
    assert len(detail["moves"]) == 7
    assert detail["moves"][-1]["move"]["san"] == "Qxf7#"

    # Lance após fim da partida -> 409
    after_end = client.post(
        f"/api/v1/games/{game_id}/moves",
        headers=headers_b,
        json={"move": {"uci": "a7a6"}},
    )
    assert after_end.status_code == 409
    assert after_end.json()["error"]["code"] == "GAME_ALREADY_FINISHED"


def test_chess_resign_and_ws_move(
    client: TestClient,
    headers_a: dict[str, str],
    headers_b: dict[str, str],
) -> None:
    created = client.post(
        "/api/v1/games",
        headers=headers_a,
        json={"game_type": "chess", "mode": "async", "config": {"color_preference": "white"}},
    ).json()
    game_id = created["id"]
    bruno_id = created["players"]["black"]

    # Envia lance via WebSocket (game.move)
    token_a = headers_a["Authorization"].split(" ", 1)[1]
    with client.websocket_connect(f"/ws/v1?token={token_a}") as ws_a:
        ws_a.send_json(
            {
                "event": "game.move",
                "payload": {"game_id": game_id, "move": {"uci": "d2d4"}},
            }
        )
        moved = ws_a.receive_json()
        assert moved["event"] == "game.moved"
        assert moved["payload"]["move"]["san"] == "d4"

    # Alice desiste -> Bruno vence
    resign_resp = client.post(f"/api/v1/games/{game_id}/resign", headers=headers_a)
    assert resign_resp.status_code == 200
    resigned = resign_resp.json()
    assert resigned["status"] == "resigned"
    assert resigned["winner_user_id"] == bruno_id
    assert resigned["termination_reason"] == "resignation"


class _MockTargetEngine(GameEngine):
    """Motor mock mínimo para provar extensibilidade plugável sem alterar rotas/banco."""

    game_type = "mock_target"
    display_name = "Mock Target"
    description = "Vence quem somar 2 pontos."

    def create_initial_state(
        self,
        *,
        creator_id: str,
        opponent_id: str,
        config: dict[str, Any],
    ) -> InitialGameData:
        return InitialGameData(
            players={"p1": creator_id, "p2": opponent_id},
            state={"scores": {creator_id: 0, opponent_id: 0}, "turn": creator_id},
            history=[],
            turn_user_id=creator_id,
        )

    def validate_and_apply_move(
        self,
        *,
        state: dict[str, Any],
        history: list[Any],
        players: dict[str, Any],
        player_id: str,
        move_payload: dict[str, Any],
    ) -> MoveResult:
        scores = dict(state["scores"])
        points = int(move_payload.get("add", 1))
        scores[player_id] = scores.get(player_id, 0) + points
        opponent = players["p2"] if player_id == players["p1"] else players["p1"]
        new_state = {"scores": scores, "turn": opponent}
        status, winner_id, reason = self.check_status(state=new_state, players=players)
        return MoveResult(
            move_record={"add": points},
            state=new_state,
            history=[*history, {"by": player_id, "add": points}],
            status=status,
            turn_user_id=opponent if status == "active" else None,
            winner_user_id=winner_id,
            termination_reason=reason,
        )

    def get_public_state(
        self,
        *,
        state: dict[str, Any],
        history: list[Any],
        players: dict[str, Any],
        viewer_user_id: str | None = None,
    ) -> dict[str, Any]:
        return {"scores": state["scores"]}

    def check_status(
        self,
        *,
        state: dict[str, Any],
        players: dict[str, Any],
    ) -> tuple[str, str | None, str | None]:
        for uid, score in state["scores"].items():
            if score >= 2:
                return "finished", uid, "target_reached"
        return "active", None, None


def test_pluggable_mock_game_engine_without_route_or_schema_changes(
    client: TestClient,
    headers_a: dict[str, str],
) -> None:
    register_engine(_MockTargetEngine())
    try:
        types_data = client.get("/api/v1/games/types", headers=headers_a).json()
        types = [t["game_type"] for t in types_data]
        assert "mock_target" in types

        created = client.post(
            "/api/v1/games",
            headers=headers_a,
            json={"game_type": "mock_target", "mode": "async"},
        )
        assert created.status_code == 201
        game_id = created.json()["id"]
        p1 = created.json()["players"]["p1"]

        moved = client.post(
            f"/api/v1/games/{game_id}/moves",
            headers=headers_a,
            json={"move": {"add": 2}},
        )
        assert moved.status_code == 200
        data = moved.json()
        assert data["status"] == "finished"
        assert data["winner_user_id"] == p1
        assert data["termination_reason"] == "target_reached"
    finally:
        GAME_ENGINES.pop("mock_target", None)
