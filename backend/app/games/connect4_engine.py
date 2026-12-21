from __future__ import annotations

from typing import Any

from app.errors import AppError
from app.games.base import GameEngine, InitialGameData, MoveResult

ROWS = 6
COLS = 7


class Connect4Engine(GameEngine):
    game_type = "connect4"
    display_name = "Ligar 4"
    description = "Grade 7x6 com gravidade e detecção de quatro peças em linha."

    def create_initial_state(
        self,
        *,
        creator_id: str,
        opponent_id: str,
        config: dict[str, Any],
    ) -> InitialGameData:
        board = [[None for _ in range(COLS)] for _ in range(ROWS)]
        return InitialGameData(
            players={"A": creator_id, "B": opponent_id},
            state={
                "board": board,
                "turn_piece": "A",
                "winning_cells": None,
                "last_cell": None,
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
        turn_piece = str(state["turn_piece"])
        if player_id != players[turn_piece]:
            raise AppError(
                status_code=403,
                code="NOT_YOUR_TURN",
                message="Não é a sua vez de jogar.",
            )

        col = move_payload.get("column")
        if not isinstance(col, int) or isinstance(col, bool) or not (0 <= col < COLS):
            raise AppError(
                status_code=400,
                code="ILLEGAL_MOVE",
                message="Informe 'column' entre 0 e 6.",
            )

        board = [list(row) for row in state["board"]]
        target_row: int | None = None
        for r in range(ROWS - 1, -1, -1):
            if board[r][col] is None:
                target_row = r
                break

        if target_row is None:
            raise AppError(
                status_code=400,
                code="ILLEGAL_MOVE",
                message="Esta coluna já está cheia.",
            )

        board[target_row][col] = turn_piece
        next_piece = "B" if turn_piece == "A" else "A"
        winning_cells = self._find_four(board)
        new_state: dict[str, Any] = {
            "board": board,
            "turn_piece": next_piece,
            "winning_cells": winning_cells,
            "last_cell": [target_row, col],
        }

        status, winner_id, reason = self.check_status(state=new_state, players=players)
        next_turn = players[next_piece] if status == "active" else None
        move_rec = {"piece": turn_piece, "column": col, "row": target_row}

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
    ) -> dict[str, Any]:
        return {
            "board": state["board"],
            "turn_piece": state["turn_piece"],
            "winning_cells": state.get("winning_cells"),
            "last_cell": state.get("last_cell"),
            "players": players,
        }

    def _find_four(self, board: list[list[Any]]) -> list[list[int]] | None:
        directions = ((0, 1), (1, 0), (1, 1), (1, -1))
        for r in range(ROWS):
            for c in range(COLS):
                piece = board[r][c]
                if piece is None:
                    continue
                for dr, dc in directions:
                    cells = [[r + i * dr, c + i * dc] for i in range(4)]
                    if all(
                        0 <= nr < ROWS and 0 <= nc < COLS and board[nr][nc] == piece
                        for nr, nc in cells
                    ):
                        return cells
        return None

    def check_status(
        self,
        *,
        state: dict[str, Any],
        players: dict[str, Any],
    ) -> tuple[str, str | None, str | None]:
        board = state["board"]
        cells = self._find_four(board)
        if cells is not None:
            r, c = cells[0]
            return "finished", players[board[r][c]], "four_in_a_row"
        if all(board[0][c] is not None for c in range(COLS)):
            return "draw", None, "draw"
        return "active", None, None
