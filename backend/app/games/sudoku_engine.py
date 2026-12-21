from __future__ import annotations

import random
from typing import Any

from app.errors import AppError
from app.games.base import GameEngine, InitialGameData, MoveResult

_BASE_GRID: tuple[tuple[int, ...], ...] = (
    (1, 2, 3, 4, 5, 6, 7, 8, 9),
    (4, 5, 6, 7, 8, 9, 1, 2, 3),
    (7, 8, 9, 1, 2, 3, 4, 5, 6),
    (2, 3, 1, 5, 6, 4, 8, 9, 7),
    (5, 6, 4, 8, 9, 7, 2, 3, 1),
    (8, 9, 7, 2, 3, 1, 5, 6, 4),
    (3, 1, 2, 6, 4, 5, 9, 7, 8),
    (6, 4, 5, 9, 7, 8, 3, 1, 2),
    (9, 7, 8, 3, 1, 2, 6, 4, 5),
)


def _generate_solved_board(rng: random.Random) -> list[list[int]]:
    digits = list(range(1, 10))
    rng.shuffle(digits)

    row_bands = [0, 1, 2]
    rng.shuffle(row_bands)
    rows: list[int] = []
    for band in row_bands:
        band_rows = [band * 3 + i for i in range(3)]
        rng.shuffle(band_rows)
        rows.extend(band_rows)

    col_stacks = [0, 1, 2]
    rng.shuffle(col_stacks)
    cols: list[int] = []
    for stack in col_stacks:
        stack_cols = [stack * 3 + i for i in range(3)]
        rng.shuffle(stack_cols)
        cols.extend(stack_cols)

    return [[digits[_BASE_GRID[r][c] - 1] for c in cols] for r in rows]


def _count_solutions(board: list[list[int]], limit: int = 2) -> int:
    # Escolhe a célula vazia com menos candidatos (MRV) para verificação rápida
    best_cell: tuple[int, int] | None = None
    best_candidates: list[int] = []

    for r in range(9):
        for c in range(9):
            if board[r][c] != 0:
                continue
            used = set(board[r]) | {board[i][c] for i in range(9)}
            br, bc = (r // 3) * 3, (c // 3) * 3
            for dr in range(3):
                for dc in range(3):
                    used.add(board[br + dr][bc + dc])
            cands = [d for d in range(1, 10) if d not in used]
            if not cands:
                return 0
            if best_cell is None or len(cands) < len(best_candidates):
                best_cell = (r, c)
                best_candidates = cands
                if len(cands) == 1:
                    break
        if best_cell is not None and len(best_candidates) == 1:
            break

    if best_cell is None:
        return 1

    r, c = best_cell
    total = 0
    for d in best_candidates:
        board[r][c] = d
        total += _count_solutions(board, limit - total)
        board[r][c] = 0
        if total >= limit:
            break
    return total


def _generate_puzzle(difficulty: str) -> tuple[list[list[int]], list[list[int]]]:
    rng = random.Random()
    solution = _generate_solved_board(rng)
    puzzle = [list(row) for row in solution]

    target_removals = 34 if difficulty == "facil" else 42
    positions = [(r, c) for r in range(9) for c in range(9)]
    rng.shuffle(positions)

    removed = 0
    for r, c in positions:
        if removed >= target_removals:
            break
        backup = puzzle[r][c]
        puzzle[r][c] = 0
        probe = [list(row) for row in puzzle]
        if _count_solutions(probe, limit=2) == 1:
            removed += 1
        else:
            puzzle[r][c] = backup

    return puzzle, solution


def _find_conflicts(board: list[list[int]]) -> list[list[int]]:
    conflicts: set[tuple[int, int]] = set()
    # Linhas e colunas
    for i in range(9):
        row_seen: dict[int, list[tuple[int, int]]] = {}
        col_seen: dict[int, list[tuple[int, int]]] = {}
        for j in range(9):
            rv = board[i][j]
            if rv != 0:
                row_seen.setdefault(rv, []).append((i, j))
            cv = board[j][i]
            if cv != 0:
                col_seen.setdefault(cv, []).append((j, i))
        for coords in (*row_seen.values(), *col_seen.values()):
            if len(coords) > 1:
                conflicts.update(coords)

    # Blocos 3x3
    for br in range(0, 9, 3):
        for bc in range(0, 9, 3):
            box_seen: dict[int, list[tuple[int, int]]] = {}
            for dr in range(3):
                for dc in range(3):
                    val = board[br + dr][bc + dc]
                    if val != 0:
                        box_seen.setdefault(val, []).append((br + dr, bc + dc))
            for coords in box_seen.values():
                if len(coords) > 1:
                    conflicts.update(coords)

    return [[r, c] for r, c in sorted(conflicts)]


class SudokuEngine(GameEngine):
    game_type = "sudoku"
    display_name = "Sudoku"
    description = "Tabuleiro 9x9 cooperativo com solução única e validação de conflitos."

    def create_initial_state(
        self,
        *,
        creator_id: str,
        opponent_id: str,
        config: dict[str, Any],
    ) -> InitialGameData:
        difficulty = str(config.get("difficulty", "medio")).lower()
        if difficulty not in ("facil", "medio"):
            difficulty = "medio"

        puzzle, solution = _generate_puzzle(difficulty)
        return InitialGameData(
            players={"p1": creator_id, "p2": opponent_id},
            state={
                "difficulty": difficulty,
                "initial_board": puzzle,
                "current_board": [list(row) for row in puzzle],
                "solution": solution,
                "cell_authors": {},
                "conflicts": [],
                "mistakes": 0,
            },
            history=[],
            turn_user_id=None,  # Cooperativo: ambos podem preencher livremente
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
        if player_id not in players.values():
            raise AppError(
                status_code=403,
                code="NOT_A_PLAYER",
                message="Você não participa desta partida.",
            )

        r = move_payload.get("row")
        c = move_payload.get("col")
        raw_val = move_payload.get("value", 0)
        val = 0 if raw_val is None else raw_val

        if (
            not isinstance(r, int)
            or isinstance(r, bool)
            or not isinstance(c, int)
            or isinstance(c, bool)
            or not isinstance(val, int)
            or isinstance(val, bool)
            or not (0 <= r <= 8 and 0 <= c <= 8 and 0 <= val <= 9)
        ):
            raise AppError(
                status_code=400,
                code="INVALID_MOVE_PAYLOAD",
                message="Informe 'row' (0..8), 'col' (0..8) e 'value' (0..9).",
            )

        initial_board = state["initial_board"]
        if initial_board[r][c] != 0:
            raise AppError(
                status_code=400,
                code="ILLEGAL_MOVE",
                message="Esta célula faz parte do tabuleiro inicial e não pode ser alterada.",
            )

        current_board = [list(row) for row in state["current_board"]]
        solution = state["solution"]
        cell_authors = dict(state.get("cell_authors", {}))
        mistakes = int(state.get("mistakes", 0))

        current_board[r][c] = val
        key = f"{r},{c}"
        if val == 0:
            cell_authors.pop(key, None)
        else:
            cell_authors[key] = player_id
            if val != solution[r][c]:
                mistakes += 1

        conflicts = _find_conflicts(current_board)
        new_state: dict[str, Any] = {
            **state,
            "current_board": current_board,
            "cell_authors": cell_authors,
            "conflicts": conflicts,
            "mistakes": mistakes,
        }

        status, winner_id, reason = self.check_status(state=new_state, players=players)
        if status == "finished" and winner_id is None:
            winner_id = player_id

        move_rec = {"row": r, "col": c, "value": val, "by": player_id}
        return MoveResult(
            move_record=move_rec,
            state=new_state,
            history=[*history, move_rec],
            status=status,
            turn_user_id=None,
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
        board = state["current_board"]
        filled_count = sum(1 for row in board for cell in row if cell != 0)
        return {
            "difficulty": state.get("difficulty", "medio"),
            "initial_board": state["initial_board"],
            "current_board": board,
            "cell_authors": state.get("cell_authors", {}),
            "conflicts": state.get("conflicts", []),
            "mistakes": int(state.get("mistakes", 0)),
            "filled_count": filled_count,
            "players": players,
        }

    def check_status(
        self,
        *,
        state: dict[str, Any],
        players: dict[str, Any],
    ) -> tuple[str, str | None, str | None]:
        if state["current_board"] == state["solution"]:
            return "finished", None, "sudoku_solved"
        return "active", None, None
