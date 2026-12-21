from __future__ import annotations

import random
from typing import Any

from app.errors import AppError
from app.games.base import GameEngine, InitialGameData, MoveResult

MAX_HINTS = 3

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


def _parse_coords(move_payload: dict[str, Any]) -> tuple[int, int]:
    r = move_payload.get("row")
    c = move_payload.get("col")
    if (
        not isinstance(r, int)
        or isinstance(r, bool)
        or not isinstance(c, int)
        or isinstance(c, bool)
        or not (0 <= r <= 8 and 0 <= c <= 8)
    ):
        raise AppError(
            status_code=400,
            code="INVALID_MOVE_PAYLOAD",
            message="Informe 'row' (0..8) e 'col' (0..8).",
        )
    return r, c


class SudokuEngine(GameEngine):
    game_type = "sudoku"
    display_name = "Sudoku"
    description = "Tabuleiro 9x9 cooperativo com solução única, modo lápis, desfazer e dicas."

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
                "notes": {},
                "undo_stack": [],
                "conflicts": [],
                "mistakes": 0,
                "hints_used": 0,
                "max_hints": MAX_HINTS,
            },
            history=[],
            turn_user_id=None,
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

        action = str(move_payload.get("action", "set")).lower()
        initial_board = state["initial_board"]
        current_board = [list(row) for row in state["current_board"]]
        solution = state["solution"]
        cell_authors = dict(state.get("cell_authors", {}))
        notes: dict[str, list[int]] = {
            k: list(v) for k, v in dict(state.get("notes", {})).items()
        }
        undo_stack = list(state.get("undo_stack", []))
        mistakes = int(state.get("mistakes", 0))
        hints_used = int(state.get("hints_used", 0))
        max_hints = int(state.get("max_hints", MAX_HINTS))

        if action == "undo":
            if not undo_stack:
                raise AppError(
                    status_code=400,
                    code="NOTHING_TO_UNDO",
                    message="Não há jogadas para desfazer.",
                )
            prev = undo_stack.pop()
            r, c = int(prev["row"]), int(prev["col"])
            key = f"{r},{c}"
            current_board[r][c] = int(prev["prev_value"])
            if prev.get("prev_author") is None:
                cell_authors.pop(key, None)
            else:
                cell_authors[key] = prev["prev_author"]
            prev_notes = prev.get("prev_notes")
            if prev_notes:
                notes[key] = list(prev_notes)
            else:
                notes.pop(key, None)
            move_rec: dict[str, Any] = {"action": "undo", "row": r, "col": c, "by": player_id}

        elif action == "note":
            r, c = _parse_coords(move_payload)
            if initial_board[r][c] != 0 or current_board[r][c] != 0:
                raise AppError(
                    status_code=400,
                    code="ILLEGAL_MOVE",
                    message="Notas de lápis só podem ser feitas em células vazias.",
                )
            val = move_payload.get("value")
            if not isinstance(val, int) or isinstance(val, bool) or not (1 <= val <= 9):
                raise AppError(
                    status_code=400,
                    code="INVALID_MOVE_PAYLOAD",
                    message="Informe 'value' entre 1 e 9 para o modo lápis.",
                )
            key = f"{r},{c}"
            prev_notes = list(notes.get(key, []))
            undo_stack.append(
                {
                    "row": r,
                    "col": c,
                    "prev_value": 0,
                    "prev_author": cell_authors.get(key),
                    "prev_notes": prev_notes,
                }
            )
            updated_notes = set(prev_notes)
            if val in updated_notes:
                updated_notes.remove(val)
            else:
                updated_notes.add(val)
            if updated_notes:
                notes[key] = sorted(updated_notes)
            else:
                notes.pop(key, None)
            move_rec = {"action": "note", "row": r, "col": c, "value": val, "by": player_id}

        elif action == "hint":
            if hints_used >= max_hints:
                raise AppError(
                    status_code=400,
                    code="NO_HINTS_LEFT",
                    message="Limite de dicas atingido nesta partida.",
                )
            if "row" in move_payload and "col" in move_payload:
                r, c = _parse_coords(move_payload)
                if initial_board[r][c] != 0:
                    raise AppError(
                        status_code=400,
                        code="ILLEGAL_MOVE",
                        message="Esta célula já faz parte do tabuleiro inicial.",
                    )
            else:
                target = next(
                    (
                        (rr, cc)
                        for rr in range(9)
                        for cc in range(9)
                        if current_board[rr][cc] != solution[rr][cc]
                    ),
                    None,
                )
                if target is None:
                    raise AppError(
                        status_code=400,
                        code="ILLEGAL_MOVE",
                        message="Todas as células já estão corretas.",
                    )
                r, c = target

            key = f"{r},{c}"
            correct_val = int(solution[r][c])
            current_board[r][c] = correct_val
            cell_authors[key] = player_id
            notes.pop(key, None)
            hints_used += 1
            move_rec = {
                "action": "hint",
                "row": r,
                "col": c,
                "value": correct_val,
                "by": player_id,
            }

        else:
            r, c = _parse_coords(move_payload)
            raw_val = move_payload.get("value", 0)
            val = 0 if raw_val is None else raw_val
            if not isinstance(val, int) or isinstance(val, bool) or not (0 <= val <= 9):
                raise AppError(
                    status_code=400,
                    code="INVALID_MOVE_PAYLOAD",
                    message="Informe 'value' entre 0 e 9.",
                )
            if initial_board[r][c] != 0:
                raise AppError(
                    status_code=400,
                    code="ILLEGAL_MOVE",
                    message="Esta célula faz parte do tabuleiro inicial e não pode ser alterada.",
                )
            key = f"{r},{c}"
            undo_stack.append(
                {
                    "row": r,
                    "col": c,
                    "prev_value": current_board[r][c],
                    "prev_author": cell_authors.get(key),
                    "prev_notes": list(notes.get(key, [])),
                }
            )
            current_board[r][c] = val
            if val == 0:
                cell_authors.pop(key, None)
            else:
                cell_authors[key] = player_id
                notes.pop(key, None)
                if val != solution[r][c]:
                    mistakes += 1
            move_rec = {"action": "set", "row": r, "col": c, "value": val, "by": player_id}

        conflicts = _find_conflicts(current_board)
        new_state: dict[str, Any] = {
            **state,
            "current_board": current_board,
            "cell_authors": cell_authors,
            "notes": notes,
            "undo_stack": undo_stack[-100:],
            "conflicts": conflicts,
            "mistakes": mistakes,
            "hints_used": hints_used,
            "max_hints": max_hints,
        }

        status, winner_id, reason = self.check_status(state=new_state, players=players)
        if status == "finished" and winner_id is None:
            winner_id = player_id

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
        viewer_user_id: str | None = None,
    ) -> dict[str, Any]:
        board = state["current_board"]
        filled_count = sum(1 for row in board for cell in row if cell != 0)
        return {
            "difficulty": state.get("difficulty", "medio"),
            "initial_board": state["initial_board"],
            "current_board": board,
            "cell_authors": state.get("cell_authors", {}),
            "notes": state.get("notes", {}),
            "can_undo": len(state.get("undo_stack", [])) > 0,
            "conflicts": state.get("conflicts", []),
            "mistakes": int(state.get("mistakes", 0)),
            "hints_used": int(state.get("hints_used", 0)),
            "max_hints": int(state.get("max_hints", MAX_HINTS)),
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
