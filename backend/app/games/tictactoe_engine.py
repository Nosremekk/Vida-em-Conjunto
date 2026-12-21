from __future__ import annotations

from typing import Any

from app.errors import AppError
from app.games.base import GameEngine, InitialGameData, MoveResult

WIN_LINES: tuple[tuple[int, int, int], ...] = (
    (0, 1, 2),
    (3, 4, 5),
    (6, 7, 8),
    (0, 3, 6),
    (1, 4, 7),
    (2, 5, 8),
    (0, 4, 8),
    (2, 4, 6),
)


class TicTacToeEngine(GameEngine):
    game_type = "tictactoe"
    display_name = "Jogo da Velha"
    description = "Tabuleiro 3x3 clássico com turnos alternados e detecção automática de vitória."

    def create_initial_state(
        self,
        *,
        creator_id: str,
        opponent_id: str,
        config: dict[str, Any],
    ) -> InitialGameData:
        return InitialGameData(
            players={"X": creator_id, "O": opponent_id},
            state={
                "board": [None] * 9,
                "turn_symbol": "X",
                "winning_line": None,
                "last_index": None,
            },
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
        turn_symbol = str(state["turn_symbol"])
        expected_player = players[turn_symbol]
        if player_id != expected_player:
            raise AppError(
                status_code=403,
                code="NOT_YOUR_TURN",
                message="Não é a sua vez de jogar.",
            )

        if "index" in move_payload and isinstance(move_payload["index"], int):
            idx = move_payload["index"]
        elif (
            "row" in move_payload
            and "col" in move_payload
            and isinstance(move_payload["row"], int)
            and isinstance(move_payload["col"], int)
        ):
            r, c = move_payload["row"], move_payload["col"]
            if not (0 <= r <= 2 and 0 <= c <= 2):
                raise AppError(status_code=400, code="ILLEGAL_MOVE", message="Casa inválida.")
            idx = r * 3 + c
        else:
            raise AppError(
                status_code=400,
                code="INVALID_MOVE_PAYLOAD",
                message="Informe 'index' (0 a 8) ou 'row'/'col' (0 a 2).",
            )

        board = list(state["board"])
        if not (0 <= idx <= 8) or board[idx] is not None:
            raise AppError(
                status_code=400,
                code="ILLEGAL_MOVE",
                message="Casa já ocupada ou fora do tabuleiro.",
            )

        board[idx] = turn_symbol
        next_symbol = "O" if turn_symbol == "X" else "X"
        winning_line = self._find_winning_line(board)
        new_state: dict[str, Any] = {
            "board": board,
            "turn_symbol": next_symbol,
            "winning_line": list(winning_line) if winning_line else None,
            "last_index": idx,
        }
        status, winner_id, reason = self.check_status(state=new_state, players=players)
        next_turn = players[next_symbol] if status == "active" else None
        move_rec = {"symbol": turn_symbol, "index": idx}

        return MoveResult(
            move_record=move_rec,
            state=new_state,
            history=[*history, move_rec],
            status=status,
            turn_user_id=next_turn,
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
        return {
            "board": state["board"],
            "turn_symbol": state["turn_symbol"],
            "winning_line": state.get("winning_line"),
            "last_index": state.get("last_index"),
            "players": players,
        }

    def _find_winning_line(self, board: list[Any]) -> tuple[int, int, int] | None:
        for a, b, c in WIN_LINES:
            if board[a] is not None and board[a] == board[b] == board[c]:
                return (a, b, c)
        return None

    def check_status(
        self,
        *,
        state: dict[str, Any],
        players: dict[str, Any],
    ) -> tuple[str, str | None, str | None]:
        board = state["board"]
        line = self._find_winning_line(board)
        if line is not None:
            winner_symbol = board[line[0]]
            return "finished", players[winner_symbol], "three_in_a_row"
        if all(cell is not None for cell in board):
            return "draw", None, "draw"
        return "active", None, None
