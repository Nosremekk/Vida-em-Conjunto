from __future__ import annotations

import random
from typing import Any

from app.errors import AppError
from app.games.base import GameEngine, InitialGameData, MoveResult

GRID_SIZE = 8
FLEET_SIZES: tuple[int, ...] = (4, 3, 2, 2)


def _generate_random_fleet() -> list[dict[str, Any]]:
    rng = random.Random()
    occupied: set[tuple[int, int]] = set()
    ships: list[dict[str, Any]] = []

    for idx, size in enumerate(FLEET_SIZES):
        placed = False
        for _ in range(300):
            horizontal = rng.choice([True, False])
            if horizontal:
                r = rng.randrange(GRID_SIZE)
                c = rng.randrange(GRID_SIZE - size + 1)
                cells = [(r, c + i) for i in range(size)]
            else:
                r = rng.randrange(GRID_SIZE - size + 1)
                c = rng.randrange(GRID_SIZE)
                cells = [(r + i, c) for i in range(size)]
            if any(cell in occupied for cell in cells):
                continue
            occupied.update(cells)
            ships.append({"id": f"ship_{idx}", "size": size, "cells": [[x, y] for x, y in cells]})
            placed = True
            break
        if not placed:
            return _generate_random_fleet()

    return ships


def _validate_fleet(raw_ships: Any) -> list[dict[str, Any]]:
    if not isinstance(raw_ships, list) or len(raw_ships) != len(FLEET_SIZES):
        raise AppError(
            status_code=400,
            code="INVALID_FLEET",
            message=(
                f"A frota deve conter exatamente {len(FLEET_SIZES)} navios "
                f"({list(FLEET_SIZES)})."
            ),
        )

    occupied: set[tuple[int, int]] = set()
    normalized: list[dict[str, Any]] = []
    sizes_seen: list[int] = []

    for idx, raw_ship in enumerate(raw_ships):
        if not isinstance(raw_ship, dict) or not isinstance(raw_ship.get("cells"), list):
            raise AppError(
                status_code=400,
                code="INVALID_FLEET",
                message="Cada navio deve informar 'cells': [[r, c], ...].",
            )
        coords: list[tuple[int, int]] = []
        for pair in raw_ship["cells"]:
            if (
                not isinstance(pair, list)
                or len(pair) != 2
                or not all(isinstance(v, int) and not isinstance(v, bool) for v in pair)
            ):
                raise AppError(
                    status_code=400,
                    code="INVALID_FLEET",
                    message="Coordenadas inválidas no navio.",
                )
            r, c = pair
            if not (0 <= r < GRID_SIZE and 0 <= c < GRID_SIZE):
                raise AppError(
                    status_code=400,
                    code="INVALID_FLEET",
                    message="Navio fora do tabuleiro 8x8.",
                )
            if (r, c) in occupied:
                raise AppError(
                    status_code=400,
                    code="INVALID_FLEET",
                    message="Navios não podem se sobrepor.",
                )
            coords.append((r, c))

        if len(coords) < 2:
            raise AppError(
                status_code=400,
                code="INVALID_FLEET",
                message="Tamanho de navio inválido.",
            )

        rows = sorted({r for r, _ in coords})
        cols = sorted({c for _, c in coords})
        is_horiz = len(rows) == 1 and cols == list(range(cols[0], cols[0] + len(coords)))
        is_vert = len(cols) == 1 and rows == list(range(rows[0], rows[0] + len(coords)))
        if not (is_horiz or is_vert):
            raise AppError(
                status_code=400,
                code="INVALID_FLEET",
                message="Os navios devem ser retos e contíguos (horizontal ou vertical).",
            )

        occupied.update(coords)
        sizes_seen.append(len(coords))
        normalized.append(
            {
                "id": f"ship_{idx}",
                "size": len(coords),
                "cells": [[r, c] for r, c in sorted(coords)],
            }
        )

    if sorted(sizes_seen) != sorted(FLEET_SIZES):
        raise AppError(
            status_code=400,
            code="INVALID_FLEET",
            message=f"Tamanhos de navios devem ser {list(FLEET_SIZES)}.",
        )
    return normalized


def _all_ship_cells(ships: list[dict[str, Any]]) -> set[tuple[int, int]]:
    return {(int(c[0]), int(c[1])) for s in ships for c in s["cells"]}


def _sunk_ships(
    ships: list[dict[str, Any]],
    shots: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    hit_set = {(int(s["row"]), int(s["col"])) for s in shots if s.get("result") in ("hit", "sunk")}
    return [
        ship
        for ship in ships
        if all((int(cell[0]), int(cell[1])) in hit_set for cell in ship["cells"])
    ]


class BattleshipEngine(GameEngine):
    game_type = "battleship"
    display_name = "Batalha Naval"
    description = "Tabuleiro 8x8 com frota oculta (4, 3, 2, 2) e disparos por turno."

    def create_initial_state(
        self,
        *,
        creator_id: str,
        opponent_id: str,
        config: dict[str, Any],
    ) -> InitialGameData:
        return InitialGameData(
            players={"p1": creator_id, "p2": opponent_id},
            state={
                "phase": "setup",
                "grid_size": GRID_SIZE,
                "fleet_sizes": list(FLEET_SIZES),
                "fleets": {creator_id: [], opponent_id: []},
                "ready": {creator_id: False, opponent_id: False},
                "shots": {creator_id: [], opponent_id: []},
                "turn_user_id": None,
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

        p1, p2 = players["p1"], players["p2"]
        opponent_id = p2 if player_id == p1 else p1
        phase = str(state["phase"])
        action = str(move_payload.get("action", "place_fleet" if phase == "setup" else "fire"))

        if phase == "setup":
            if action != "place_fleet":
                raise AppError(
                    status_code=400,
                    code="ILLEGAL_MOVE",
                    message="Posicione sua frota primeiro ('action': 'place_fleet').",
                )
            if move_payload.get("random"):
                fleet = _generate_random_fleet()
            else:
                fleet = _validate_fleet(move_payload.get("ships"))

            fleets = {k: list(v) for k, v in state["fleets"].items()}
            ready = dict(state["ready"])
            fleets[player_id] = fleet
            ready[player_id] = True

            both_ready = bool(ready.get(p1) and ready.get(p2))
            next_phase = "playing" if both_ready else "setup"
            next_turn = p1 if both_ready else None

            new_state = {
                **state,
                "phase": next_phase,
                "fleets": fleets,
                "ready": ready,
                "turn_user_id": next_turn,
            }
            move_rec: dict[str, Any] = {"action": "place_fleet", "by": player_id, "ready": True}
            return MoveResult(
                move_record=move_rec,
                state=new_state,
                history=[*history, move_rec],
                status="active",
                turn_user_id=next_turn,
                winner_user_id=None,
                termination_reason=None,
            )

        # phase == "playing"
        if action != "fire":
            raise AppError(
                status_code=400,
                code="ILLEGAL_MOVE",
                message="A partida está em andamento; envie 'action': 'fire' com 'row' e 'col'.",
            )
        if state["turn_user_id"] != player_id:
            raise AppError(
                status_code=403,
                code="NOT_YOUR_TURN",
                message="Não é a sua vez de disparar.",
            )

        r = move_payload.get("row")
        c = move_payload.get("col")
        if (
            not isinstance(r, int)
            or isinstance(r, bool)
            or not isinstance(c, int)
            or isinstance(c, bool)
            or not (0 <= r < GRID_SIZE and 0 <= c < GRID_SIZE)
        ):
            raise AppError(
                status_code=400,
                code="INVALID_MOVE_PAYLOAD",
                message="Informe 'row' e 'col' entre 0 e 7.",
            )

        shots = {k: list(v) for k, v in state["shots"].items()}
        my_shots = shots[player_id]
        if any(int(s["row"]) == r and int(s["col"]) == c for s in my_shots):
            raise AppError(
                status_code=400,
                code="ILLEGAL_MOVE",
                message="Você já disparou nesta coordenada.",
            )

        opp_fleet = state["fleets"][opponent_id]
        opp_cells = _all_ship_cells(opp_fleet)
        is_hit = (r, c) in opp_cells
        shot_result = "hit" if is_hit else "miss"
        shot_entry = {"row": r, "col": c, "result": shot_result}
        my_shots.append(shot_entry)

        if is_hit:
            # Verifica se o disparo acabou de afundar um navio
            for ship in opp_fleet:
                if [r, c] in ship["cells"]:
                    hit_set = {
                        (int(s["row"]), int(s["col"]))
                        for s in my_shots
                        if s["result"] in ("hit", "sunk")
                    }
                    if all((int(cc[0]), int(cc[1])) in hit_set for cc in ship["cells"]):
                        shot_entry["result"] = "sunk"
                    break

        shots[player_id] = my_shots
        new_state = {
            **state,
            "shots": shots,
            "turn_user_id": opponent_id,
        }
        status, winner_id, reason = self.check_status(state=new_state, players=players)
        next_turn = opponent_id if status == "active" else None
        if status != "active":
            new_state["turn_user_id"] = None

        move_rec = {
            "action": "fire",
            "by": player_id,
            "row": r,
            "col": c,
            "result": shot_entry["result"],
        }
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
        p1, p2 = players["p1"], players["p2"]
        ready = state.get("ready", {})
        status, _, _ = self.check_status(state=state, players=players)

        if viewer_user_id not in (p1, p2):
            # Projeção neutra (ex.: broadcast WS) — NUNCA expõe navios não afundados
            return {
                "phase": state["phase"],
                "grid_size": GRID_SIZE,
                "fleet_sizes": list(FLEET_SIZES),
                "my_ready": False,
                "opponent_ready": False,
                "my_ships": [],
                "my_shots": [],
                "incoming_shots": [],
                "opponent_sunk_ships": [],
                "players": players,
            }

        opponent_id = p2 if viewer_user_id == p1 else p1
        my_ships = state["fleets"].get(viewer_user_id, [])
        opp_ships = state["fleets"].get(opponent_id, [])
        my_shots = state["shots"].get(viewer_user_id, [])
        incoming_shots = state["shots"].get(opponent_id, [])
        opp_sunk = opp_ships if status != "active" else _sunk_ships(opp_ships, my_shots)

        return {
            "phase": state["phase"],
            "grid_size": GRID_SIZE,
            "fleet_sizes": list(FLEET_SIZES),
            "my_ready": bool(ready.get(viewer_user_id, False)),
            "opponent_ready": bool(ready.get(opponent_id, False)),
            "my_ships": my_ships,
            "my_shots": my_shots,
            "incoming_shots": incoming_shots,
            "opponent_sunk_ships": opp_sunk,
            "players": players,
        }

    def check_status(
        self,
        *,
        state: dict[str, Any],
        players: dict[str, Any],
    ) -> tuple[str, str | None, str | None]:
        if state.get("phase") != "playing":
            return "active", None, None

        p1, p2 = players["p1"], players["p2"]
        for shooter, target in ((p1, p2), (p2, p1)):
            target_cells = _all_ship_cells(state["fleets"].get(target, []))
            if not target_cells:
                continue
            hits = {
                (int(s["row"]), int(s["col"]))
                for s in state["shots"].get(shooter, [])
                if s.get("result") in ("hit", "sunk")
            }
            if target_cells.issubset(hits):
                return "finished", shooter, "fleet_sunk"

        return "active", None, None
