from __future__ import annotations

from typing import Any

from app.errors import AppError
from app.games.base import GameEngine, InitialGameData, MoveResult

BOARD_SIZE = 8


def _initial_checkers_board() -> list[list[str | None]]:
    board: list[list[str | None]] = [[None for _ in range(BOARD_SIZE)] for _ in range(BOARD_SIZE)]
    for r in range(3):
        for c in range(BOARD_SIZE):
            if (r + c) % 2 == 1:
                board[r][c] = "b"
    for r in range(5, 8):
        for c in range(BOARD_SIZE):
            if (r + c) % 2 == 1:
                board[r][c] = "r"
    return board


def _piece_owner(piece: str | None) -> str | None:
    if piece is None:
        return None
    return "red" if piece.lower() == "r" else "black"


def _allowed_dirs(piece: str) -> list[tuple[int, int]]:
    if piece == "r":
        return [(-1, -1), (-1, 1)]
    if piece == "b":
        return [(1, -1), (1, 1)]
    return [(-1, -1), (-1, 1), (1, -1), (1, 1)]


def _legal_moves_for_side(
    board: list[list[str | None]],
    side: str,
) -> tuple[list[tuple[int, int, int, int]], list[tuple[int, int, int, int]]]:
    simple: list[tuple[int, int, int, int]] = []
    captures: list[tuple[int, int, int, int]] = []

    for r in range(BOARD_SIZE):
        for c in range(BOARD_SIZE):
            piece = board[r][c]
            if _piece_owner(piece) != side or piece is None:
                continue
            for dr, dc in _allowed_dirs(piece):
                nr, nc = r + dr, c + dc
                if 0 <= nr < BOARD_SIZE and 0 <= nc < BOARD_SIZE and board[nr][nc] is None:
                    simple.append((r, c, nr, nc))
                jr, jc = r + 2 * dr, c + 2 * dc
                if (
                    0 <= jr < BOARD_SIZE
                    and 0 <= jc < BOARD_SIZE
                    and board[jr][jc] is None
                    and 0 <= nr < BOARD_SIZE
                    and 0 <= nc < BOARD_SIZE
                    and board[nr][nc] is not None
                    and _piece_owner(board[nr][nc]) != side
                ):
                    captures.append((r, c, jr, jc))

    return captures, simple


class CheckersEngine(GameEngine):
    game_type = "checkers"
    display_name = "Dama"
    description = "Tabuleiro 8x8 com captura obrigatória e promoção para dama."

    def create_initial_state(
        self,
        *,
        creator_id: str,
        opponent_id: str,
        config: dict[str, Any],
    ) -> InitialGameData:
        return InitialGameData(
            players={"red": creator_id, "black": opponent_id},
            state={
                "board": _initial_checkers_board(),
                "turn_side": "red",
                "last_move": None,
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
        turn_side = str(state["turn_side"])
        if player_id != players[turn_side]:
            raise AppError(
                status_code=403,
                code="NOT_YOUR_TURN",
                message="Não é a sua vez de jogar.",
            )

        src = move_payload.get("from")
        dst = move_payload.get("to")
        if (
            not isinstance(src, list)
            or not isinstance(dst, list)
            or len(src) != 2
            or len(dst) != 2
            or not all(isinstance(v, int) and not isinstance(v, bool) for v in (*src, *dst))
        ):
            raise AppError(
                status_code=400,
                code="INVALID_MOVE_PAYLOAD",
                message="Informe 'from': [linha, coluna] e 'to': [linha, coluna].",
            )

        r1, c1 = src
        r2, c2 = dst
        board = [list(row) for row in state["board"]]
        captures, simple = _legal_moves_for_side(board, turn_side)

        move_tuple = (r1, c1, r2, c2)
        if captures:
            if move_tuple not in captures:
                raise AppError(
                    status_code=400,
                    code="ILLEGAL_MOVE",
                    message="Há uma captura obrigatória disponível.",
                )
            is_capture = True
        else:
            if move_tuple not in simple:
                raise AppError(
                    status_code=400,
                    code="ILLEGAL_MOVE",
                    message="Lance ilegal na posição atual.",
                )
            is_capture = False

        piece = board[r1][c1]
        assert piece is not None
        board[r1][c1] = None
        if is_capture:
            board[(r1 + r2) // 2][(c1 + c2) // 2] = None

        # Promoção para dama
        if piece == "r" and r2 == 0:
            piece = "R"
        elif piece == "b" and r2 == BOARD_SIZE - 1:
            piece = "B"
        board[r2][c2] = piece

        next_side = "black" if turn_side == "red" else "red"
        move_rec = {
            "side": turn_side,
            "from": [r1, c1],
            "to": [r2, c2],
            "captured": is_capture,
        }
        new_state: dict[str, Any] = {
            "board": board,
            "turn_side": next_side,
            "last_move": move_rec,
        }
        status, winner_id, reason = self.check_status(state=new_state, players=players)
        next_turn = players[next_side] if status == "active" else None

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
            "turn_side": state["turn_side"],
            "last_move": state.get("last_move"),
            "players": players,
        }

    def check_status(
        self,
        *,
        state: dict[str, Any],
        players: dict[str, Any],
    ) -> tuple[str, str | None, str | None]:
        board = state["board"]
        turn_side = str(state["turn_side"])
        other_side = "black" if turn_side == "red" else "red"

        captures, simple = _legal_moves_for_side(board, turn_side)
        if not captures and not simple:
            return "finished", players[other_side], "no_legal_moves"
        return "active", None, None
