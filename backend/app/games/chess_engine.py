from __future__ import annotations

import secrets
from typing import Any

import chess

from app.errors import AppError
from app.games.base import GameEngine, InitialGameData, MoveResult


def _build_pgn(san_moves: list[str]) -> str:
    parts: list[str] = []
    for idx, san in enumerate(san_moves):
        if idx % 2 == 0:
            parts.append(f"{(idx // 2) + 1}. {san}")
        else:
            parts.append(san)
    return " ".join(parts)


class ChessEngine(GameEngine):
    game_type = "chess"
    display_name = "Xadrez"
    description = (
        "Partida clássica de xadrez com validação completa (FEN/PGN), ao vivo ou por turno."
    )

    def create_initial_state(
        self,
        *,
        creator_id: str,
        opponent_id: str,
        config: dict[str, Any],
    ) -> InitialGameData:
        pref = str(config.get("color_preference", "white")).lower()
        if pref == "black":
            white_id, black_id = opponent_id, creator_id
        elif pref == "random":
            if secrets.choice([True, False]):
                white_id, black_id = creator_id, opponent_id
            else:
                white_id, black_id = opponent_id, creator_id
        elif pref == "white":
            white_id, black_id = creator_id, opponent_id
        else:
            raise AppError(
                status_code=422,
                code="INVALID_GAME_CONFIG",
                message="color_preference deve ser 'white', 'black' ou 'random'.",
            )

        state: dict[str, Any] = {
            "fen": chess.STARTING_FEN,
            "pgn": "",
            "is_check": False,
            "last_move_uci": None,
            "last_move_san": None,
        }
        return InitialGameData(
            players={"white": white_id, "black": black_id},
            state=state,
            history=[],
            turn_user_id=white_id,
        )

    def _parse_move(self, board: chess.Board, move_payload: dict[str, Any]) -> chess.Move:
        raw_uci = move_payload.get("uci")
        raw_san = move_payload.get("san")

        if isinstance(raw_uci, str) and raw_uci.strip():
            try:
                move = chess.Move.from_uci(raw_uci.strip())
            except ValueError as exc:
                raise AppError(
                    status_code=400,
                    code="ILLEGAL_MOVE",
                    message=f"Lance UCI inválido: '{raw_uci}'.",
                ) from exc
            if move not in board.legal_moves:
                raise AppError(
                    status_code=400,
                    code="ILLEGAL_MOVE",
                    message=f"Lance ilegal na posição atual: '{raw_uci}'.",
                )
            return move

        if isinstance(raw_san, str) and raw_san.strip():
            try:
                return board.parse_san(raw_san.strip())
            except ValueError as exc:
                raise AppError(
                    status_code=400,
                    code="ILLEGAL_MOVE",
                    message=f"Lance SAN ilegal ou inválido: '{raw_san}'.",
                ) from exc

        raise AppError(
            status_code=400,
            code="INVALID_MOVE_PAYLOAD",
            message="Informe 'uci' (ex.: 'e2e4') ou 'san' (ex.: 'e4') no lance.",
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
        board = chess.Board(state["fen"])
        expected_player = players["white"] if board.turn == chess.WHITE else players["black"]
        if player_id != expected_player:
            raise AppError(
                status_code=403,
                code="NOT_YOUR_TURN",
                message="Não é a sua vez de jogar.",
            )

        move = self._parse_move(board, move_payload)
        san = board.san(move)
        uci = move.uci()
        board.push(move)

        new_history = [*history, san]
        new_state: dict[str, Any] = {
            "fen": board.fen(),
            "pgn": _build_pgn(new_history),
            "is_check": board.is_check(),
            "last_move_uci": uci,
            "last_move_san": san,
        }

        status, winner_user_id, termination_reason = self.check_status(
            state=new_state,
            players=players,
        )
        next_turn = (
            (players["white"] if board.turn == chess.WHITE else players["black"])
            if status == "active"
            else None
        )

        return MoveResult(
            move_record={"uci": uci, "san": san},
            state=new_state,
            history=new_history,
            status=status,
            turn_user_id=next_turn,
            winner_user_id=winner_user_id,
            termination_reason=termination_reason,
        )

    def get_public_state(
        self,
        *,
        state: dict[str, Any],
        history: list[Any],
        players: dict[str, Any],
        viewer_user_id: str | None = None,
    ) -> dict[str, Any]:
        board = chess.Board(state["fen"])
        return {
            "fen": state["fen"],
            "pgn": state.get("pgn") or _build_pgn([str(m) for m in history]),
            "is_check": bool(state.get("is_check", board.is_check())),
            "last_move_uci": state.get("last_move_uci"),
            "last_move_san": state.get("last_move_san"),
            "turn_color": "white" if board.turn == chess.WHITE else "black",
            "players": players,
        }

    def check_status(
        self,
        *,
        state: dict[str, Any],
        players: dict[str, Any],
    ) -> tuple[str, str | None, str | None]:
        board = chess.Board(state["fen"])
        if board.is_checkmate():
            # Quem está com o turno agora sofreu xeque-mate; o outro venceu
            winner_id = players["black"] if board.turn == chess.WHITE else players["white"]
            return "finished", winner_id, "checkmate"
        if board.is_stalemate():
            return "draw", None, "stalemate"
        if board.is_insufficient_material():
            return "draw", None, "insufficient_material"
        if board.is_fivefold_repetition() or board.is_repetition(3):
            return "draw", None, "repetition"
        if board.is_seventyfive_moves() or board.is_fifty_moves():
            return "draw", None, "fifty_moves"
        return "active", None, None
