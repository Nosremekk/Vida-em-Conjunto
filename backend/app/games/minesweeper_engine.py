from __future__ import annotations

import copy
import random
from collections import deque
from typing import Any

from app.errors import AppError
from app.games.base import GameEngine, InitialGameData, MoveResult

DIFFICULTY_PRESETS: dict[str, tuple[int, int, int]] = {
    "facil": (9, 9, 10),
    "medio": (12, 12, 22),
    "dificil": (14, 14, 35),
}


def _neighbors(r: int, c: int, rows: int, cols: int) -> list[tuple[int, int]]:
    out: list[tuple[int, int]] = []
    for dr in (-1, 0, 1):
        for dc in (-1, 0, 1):
            if dr == 0 and dc == 0:
                continue
            nr, nc = r + dr, c + dc
            if 0 <= nr < rows and 0 <= nc < cols:
                out.append((nr, nc))
    return out


def _place_mines(
    rows: int,
    cols: int,
    mine_count: int,
    safe_r: int,
    safe_c: int,
) -> list[list[int]]:
    forbidden = {(safe_r, safe_c), *_neighbors(safe_r, safe_c, rows, cols)}
    candidates = [(r, c) for r in range(rows) for c in range(cols) if (r, c) not in forbidden]
    if len(candidates) < mine_count:
        # Fallback se o tabuleiro for muito pequeno
        candidates = [
            (r, c) for r in range(rows) for c in range(cols) if (r, c) != (safe_r, safe_c)
        ]
    chosen = random.sample(candidates, min(mine_count, len(candidates)))
    chosen.sort()
    return [[r, c] for r, c in chosen]


def _compute_numbers(rows: int, cols: int, mines_set: set[tuple[int, int]]) -> list[list[int]]:
    nums = [[0 for _ in range(cols)] for _ in range(rows)]
    for r, c in mines_set:
        for nr, nc in _neighbors(r, c, rows, cols):
            if (nr, nc) not in mines_set:
                nums[nr][nc] += 1
    return nums


def _flood_reveal(
    r: int,
    c: int,
    rows: int,
    cols: int,
    mines_set: set[tuple[int, int]],
    numbers: list[list[int]],
    revealed: dict[str, int],
    flagged: set[tuple[int, int]],
) -> None:
    queue: deque[tuple[int, int]] = deque([(r, c)])
    while queue:
        cr, cc = queue.popleft()
        key = f"{cr},{cc}"
        if key in revealed or (cr, cc) in mines_set or (cr, cc) in flagged:
            continue
        val = numbers[cr][cc]
        revealed[key] = val
        if val == 0:
            for nr, nc in _neighbors(cr, cc, rows, cols):
                nkey = f"{nr},{nc}"
                if nkey not in revealed and (nr, nc) not in mines_set and (nr, nc) not in flagged:
                    queue.append((nr, nc))


class MinesweeperEngine(GameEngine):
    game_type = "minesweeper"
    display_name = "Campo Minado"
    description = "Campo minado clássico cooperativo com primeiro clique seguro e bandeiras."

    def create_initial_state(
        self,
        *,
        creator_id: str,
        opponent_id: str,
        config: dict[str, Any],
    ) -> InitialGameData:
        difficulty = str(config.get("difficulty", "facil")).lower()
        if difficulty not in DIFFICULTY_PRESETS:
            difficulty = "facil"
        rows, cols, mine_count = DIFFICULTY_PRESETS[difficulty]

        # Permite injetar minas fixas apenas para testes determinísticos
        fixed_mines = config.get("mines")
        mines_initialized = False
        mines: list[list[int]] = []
        if isinstance(fixed_mines, list) and len(fixed_mines) > 0:
            mines = [[int(m[0]), int(m[1])] for m in fixed_mines]
            mine_count = len(mines)
            mines_initialized = True

        players = {"a": creator_id, "b": opponent_id}
        state: dict[str, Any] = {
            "difficulty": difficulty,
            "rows": rows,
            "cols": cols,
            "mine_count": mine_count,
            "mines_initialized": mines_initialized,
            "mines": mines,
            "revealed": {},  # "r,c" -> número de minas vizinhas (0..8)
            "flagged": [],  # [[r, c], ...]
            "exploded_cell": None,
            "exploded_by": None,
        }
        return InitialGameData(
            players=players,
            state=state,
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

        st = copy.deepcopy(state)
        hist = list(history)
        rows = int(st["rows"])
        cols = int(st["cols"])
        action = str(move_payload.get("action", "reveal")).strip().lower()

        try:
            r = int(move_payload["row"])
            c = int(move_payload["col"])
        except (KeyError, TypeError, ValueError) as exc:
            raise AppError(
                status_code=422,
                code="INVALID_COORDS",
                message="Informe linha e coluna válidas.",
            ) from exc

        if not (0 <= r < rows and 0 <= c < cols):
            raise AppError(
                status_code=422,
                code="OUT_OF_BOUNDS",
                message="Coordenada fora do tabuleiro.",
            )

        revealed: dict[str, int] = st.get("revealed", {})
        flagged_set: set[tuple[int, int]] = {(int(f[0]), int(f[1])) for f in st.get("flagged", [])}
        key = f"{r},{c}"

        if action == "flag":
            if key in revealed:
                raise AppError(
                    status_code=400,
                    code="ALREADY_REVEALED",
                    message="Não é possível marcar bandeira em casa já aberta.",
                )
            if (r, c) in flagged_set:
                flagged_set.remove((r, c))
            else:
                flagged_set.add((r, c))
            st["flagged"] = [[fr, fc] for fr, fc in sorted(flagged_set)]
            move_record = {"action": "flag", "by": player_id, "row": r, "col": c}

        elif action == "reveal":
            if (r, c) in flagged_set:
                raise AppError(
                    status_code=400,
                    code="CELL_FLAGGED",
                    message="Remova a bandeira antes de abrir esta casa.",
                )
            if key in revealed:
                # Se clicar em um número já aberto, tenta chord automático
                action = "chord"
            else:
                if not st.get("mines_initialized"):
                    st["mines"] = _place_mines(rows, cols, int(st["mine_count"]), r, c)
                    st["mines_initialized"] = True
                mines_set = {(int(m[0]), int(m[1])) for m in st["mines"]}
                if (r, c) in mines_set:
                    st["exploded_cell"] = [r, c]
                    st["exploded_by"] = player_id
                else:
                    numbers = _compute_numbers(rows, cols, mines_set)
                    _flood_reveal(r, c, rows, cols, mines_set, numbers, revealed, flagged_set)
                    st["revealed"] = revealed
                move_record = {"action": "reveal", "by": player_id, "row": r, "col": c}

        if action == "chord":
            if key not in revealed:
                raise AppError(
                    status_code=400,
                    code="NOT_REVEALED",
                    message="Apenas casas já abertas permitem abertura rápida.",
                )
            val = revealed[key]
            neighs = _neighbors(r, c, rows, cols)
            flag_neighbors = sum(1 for n in neighs if n in flagged_set)
            if val <= 0 or flag_neighbors != val:
                raise AppError(
                    status_code=400,
                    code="CHORD_NOT_READY",
                    message="Marque o número exato de bandeiras ao redor primeiro.",
                )
            mines_set = {(int(m[0]), int(m[1])) for m in st["mines"]}
            numbers = _compute_numbers(rows, cols, mines_set)
            for nr, nc in neighs:
                nkey = f"{nr},{nc}"
                if (nr, nc) in flagged_set or nkey in revealed:
                    continue
                if (nr, nc) in mines_set:
                    st["exploded_cell"] = [nr, nc]
                    st["exploded_by"] = player_id
                    break
                _flood_reveal(nr, nc, rows, cols, mines_set, numbers, revealed, flagged_set)
            st["revealed"] = revealed
            move_record = {"action": "chord", "by": player_id, "row": r, "col": c}

        elif action not in ("flag", "reveal"):
            raise AppError(
                status_code=422,
                code="INVALID_ACTION",
                message=f"Ação '{action}' inválida para Campo Minado.",
            )

        hist.append(move_record)
        status, winner_id, reason = self.check_status(state=st, players=players)
        return MoveResult(
            move_record=move_record,
            state=st,
            history=hist,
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
        status, _, _ = self.check_status(state=state, players=players)
        revealed = state.get("revealed", {})
        flagged = state.get("flagged", [])
        rows = int(state.get("rows", 9))
        cols = int(state.get("cols", 9))
        mine_count = int(state.get("mine_count", 10))
        safe_total = rows * cols - mine_count

        public: dict[str, Any] = {
            "difficulty": state.get("difficulty", "facil"),
            "rows": rows,
            "cols": cols,
            "mine_count": mine_count,
            "mines_remaining": mine_count - len(flagged),
            "revealed": revealed,
            "revealed_count": len(revealed),
            "safe_total": safe_total,
            "flagged": flagged,
            "exploded_cell": state.get("exploded_cell"),
            "exploded_by": state.get("exploded_by"),
        }
        # Só revela as posições das minas quando a partida encerra
        if status != "active":
            public["mines"] = state.get("mines", [])
        return public

    def check_status(
        self,
        *,
        state: dict[str, Any],
        players: dict[str, Any],
    ) -> tuple[str, str | None, str | None]:
        if state.get("exploded_cell") is not None:
            return ("finished", None, "minesweeper_exploded")
        rows = int(state.get("rows", 9))
        cols = int(state.get("cols", 9))
        mine_count = int(state.get("mine_count", 10))
        revealed = state.get("revealed", {})
        if state.get("mines_initialized") and len(revealed) >= (rows * cols - mine_count):
            return ("finished", None, "minesweeper_cleared")
        return ("active", None, None)
