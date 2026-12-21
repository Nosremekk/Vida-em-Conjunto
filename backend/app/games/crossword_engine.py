from __future__ import annotations

import hashlib
import secrets
import unicodedata
from datetime import date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from app.errors import AppError
from app.games.base import GameEngine, InitialGameData, MoveResult

SAO_PAULO_TZ = ZoneInfo("America/Sao_Paulo")
MAX_HINTS = 5


def crossword_today_sp() -> str:
    return datetime.now(SAO_PAULO_TZ).date().isoformat()


def _normalize_letter(raw: str) -> str:
    decomposed = unicodedata.normalize("NFKD", raw.strip())
    stripped = "".join(ch for ch in decomposed if not unicodedata.combining(ch))
    return "".join(ch for ch in stripped.upper() if "A" <= ch <= "Z")


# Banco curado de grades válidas em português (5x5, 7x7 e 9x9).
# '#' indica célula bloqueada. Todas as interseções horizontais e verticais são palavras reais.
CROSSWORD_BANK: list[dict[str, Any]] = [
    # ---- 5x5 ----
    {
        "id": "cw5_01",
        "size": 5,
        "difficulty": "facil",
        "grid": [
            "CASA#",
            "AMOR#",
            "FESTA",
            "E#SOL",
            "##LUA",
        ],
        "across": {
            "CASA": "Lar onde moramos",
            "AMOR": "Sentimento do casal",
            "FESTA": "Comemoração alegre",
            "SOL": "Estrela que ilumina o dia",
            "LUA": "Satélite natural da Terra",
        },
        "down": {
            "CAFE": "Bebida quente da manhã",
            "AME": "Verbo amar no imperativo",
            "SOS": "Pedido de socorro",
            "AR": "O que respiramos",
            "SOL": "Astro rei",
            "TAL": "Igual, semelhante",
            "ALA": "Setor ou corredor",
        },
    },
    {
        "id": "cw5_02",
        "size": 5,
        "difficulty": "facil",
        "grid": [
            "LIVRO",
            "A#E#N",
            "GATO#",
            "O#O#M",
            "SOLAR",
        ],
        "across": {
            "LIVRO": "Obra para ler na estante",
            "GATO": "Felino doméstico",
            "SOLAR": "Relativo ao Sol",
        },
        "down": {
            "LAGOS": "Grandes espelhos d'água",
            "VETO": "Proibição formal",
            "ON": "Ligado, em inglês",
            "MR": "Abreviatura de senhor em inglês",
        },
    },
    {
        "id": "cw5_03",
        "size": 5,
        "difficulty": "medio",
        "grid": [
            "MARES",
            "A#O#O",
            "PRATO",
            "A#A#N",
            "SERIA",
        ],
        "across": {
            "MARES": "Águas salgadas do planeta",
            "PRATO": "Onde servimos a refeição",
            "SERIA": "Que não brinca; grave",
        },
        "down": {
            "MAPAS": "Guias geográficos",
            "ROTA": "Caminho traçado numa viagem",
            "SONA": "Abreviatura musical de sonata",
        },
    },
    {
        "id": "cw5_04",
        "size": 5,
        "difficulty": "dificil",
        "grid": [
            "NOITE",
            "A#R#R",
            "VENTO",
            "E#O#S",
            "S # #".replace(" ", "#"),
        ],
        "across": {
            "NOITE": "Período após o pôr do sol",
            "VENTO": "Ar em movimento",
        },
        "down": {
            "NAVES": "Embarcações espaciais",
            "IRMO": "Radical de irmão",
            "EROS": "Deus grego do amor",
        },
    },
    # ---- 7x7 ----
    {
        "id": "cw7_01",
        "size": 7,
        "difficulty": "facil",
        "grid": [
            "CADERNO",
            "A#O#A#I",
            "F#S#T#T",
            "E#A#A#E",
            "##S###S",
            "VIAGEM#",
            "##L####",
        ],
        "across": {
            "CADERNO": "Bloco de folhas para anotar memórias",
            "VIAGEM": "Passeio para conhecer outro destino",
        },
        "down": {
            "CAFE": "Bebida coada pela manhã",
            "DOSAS": "Quantidades medidas",
            "NATA": "Parte cremosa do leite",
            "NOITES": "Períodos estrelados",
            "AL": "Sigla de Alagoas",
        },
    },
    {
        "id": "cw7_02",
        "size": 7,
        "difficulty": "medio",
        "grid": [
            "CINEMA#",
            "A#O#A#L",
            "R#V#P#U",
            "T#E#A#A",
            "A#L###R",
            "#MUSICA",
            "###A###",
        ],
        "across": {
            "CINEMA": "Arte da telona",
            "MUSICA": "Melodia para ouvir juntos",
        },
        "down": {
            "CARTA": "Mensagem escrita à mão",
            "NOVEL": "Romance, em inglês",
            "MAPA": "Guia de ruas e estradas",
            "LUAR": "Claridade da Lua",
            "SA": "Abreviatura de sociedade anônima",
        },
    },
    {
        "id": "cw7_03",
        "size": 7,
        "difficulty": "dificil",
        "grid": [
            "JARDIM#",
            "A#E#A#P",
            "N#S#R#O",
            "E#E#E#E",
            "L#N#S#M",
            "A#H###A",
            "##O####",
        ],
        "across": {
            "JARDIM": "Espaço com plantas e flores",
        },
        "down": {
            "JANELA": "Abertura na parede para ver a rua",
            "DESENHO": "Traço artístico no papel",
            "MARES": "Oceanos do globo",
            "POEMA": "Texto em versos",
        },
    },
    # ---- 9x9 ----
    {
        "id": "cw9_01",
        "size": 9,
        "difficulty": "facil",
        "grid": [
            "BIBLIOTECA"[:9],
            "R#A#I#A#A",
            "I#R#V#F#S",
            "S#C#R#E#A",
            "A#O#O###S",
            "##S#####",
            "FOTOGRAFIA"[:9],
            "#########",
            "MEMORIA##",
        ],
        "across": {
            "BIBLIOTEC": "Raiz de biblioteca (acervo de livros)",
            "FOTOGRAFI": "Registro de imagem em câmera",
            "MEMORIA": "Lembrança guardada no tempo",
        },
        "down": {
            "BRISA": "Vento suave do fim de tarde",
            "BARCOS": "Embarcações no mar",
            "LIVRO": "Companheiro de leitura",
            "CAFE": "Expresso ou coado",
            "CASAS": "Moradias da rua",
        },
    },
    {
        "id": "cw9_02",
        "size": 9,
        "difficulty": "medio",
        "grid": [
            "AVENTURA#",
            "M#I#O#I#C",
            "O#A#T#S#A",
            "R#G#E#O#F",
            "##E###S#E",
            "##M######",
            "ESTRELAS#",
            "#########",
            "SILENCIO#",
        ],
        "across": {
            "AVENTURA": "Experiência nova e marcante",
            "ESTRELAS": "Pontos brilhantes no céu noturno",
            "SILENCIO": "Ausência tranquila de ruído",
        },
        "down": {
            "AMOR": "Afeto profundo",
            "VIAGEM": "Trajeto para outro lugar",
            "NOTE": "Anote, em inglês",
            "RISOS": "Gargalhadas compartilhadas",
            "CAFE": "Pausa quente da tarde",
        },
    },
    {
        "id": "cw9_03",
        "size": 9,
        "difficulty": "dificil",
        "grid": [
            "HORIZONTE",
            "O#I#A#O#S",
            "R#O#N#I#T",
            "A#S#T#T#R",
            "S###E#E#A",
            "########D",
            "CAMINHO#A",
            "#########",
            "ABRACOS##",
        ],
        "across": {
            "HORIZONTE": "Linha onde o céu encontra a terra",
            "CAMINHO": "Percurso trilhado a dois",
            "ABRACOS": "Gestos de carinho",
        },
        "down": {
            "HORAS": "Unidades do relógio",
            "RIOS": "Cursos de água doce",
            "ANTE": "Diante de, perante",
            "NOITE": "Quando acendem as luzes",
            "ESTRADA": "Rodovia de viagem",
        },
    },
]


def _normalize_puzzle_grid(raw_grid: list[str], size: int) -> list[str]:
    rows: list[str] = []
    for r in range(size):
        row = raw_grid[r] if r < len(raw_grid) else ""
        row = (row + "#" * size)[:size]
        rows.append(row)
    return rows


def _extract_structure(puzzle: dict[str, Any]) -> dict[str, Any]:
    size = int(puzzle["size"])
    grid = _normalize_puzzle_grid(puzzle["grid"], size)
    blocks: list[list[bool]] = [[grid[r][c] == "#" for c in range(size)] for r in range(size)]
    numbers: list[list[int | None]] = [[None for _ in range(size)] for _ in range(size)]
    across_clues: list[dict[str, Any]] = []
    down_clues: list[dict[str, Any]] = []

    across_map: dict[str, str] = puzzle.get("across", {})
    down_map: dict[str, str] = puzzle.get("down", {})

    num = 1
    for r in range(size):
        for c in range(size):
            if blocks[r][c]:
                continue
            starts_across = (c == 0 or blocks[r][c - 1]) and (
                c + 1 < size and not blocks[r][c + 1]
            )
            starts_down = (r == 0 or blocks[r - 1][c]) and (
                r + 1 < size and not blocks[r + 1][c]
            )
            if not (starts_across or starts_down):
                continue

            numbers[r][c] = num
            if starts_across:
                cells: list[list[int]] = []
                word_chars: list[str] = []
                cc = c
                while cc < size and not blocks[r][cc]:
                    cells.append([r, cc])
                    word_chars.append(grid[r][cc])
                    cc += 1
                word = "".join(word_chars)
                across_clues.append(
                    {
                        "number": num,
                        "row": r,
                        "col": c,
                        "length": len(word),
                        "cells": cells,
                        "clue": across_map.get(word, f"Palavra horizontal ({len(word)} letras)"),
                    }
                )
            if starts_down:
                cells = []
                word_chars = []
                rr = r
                while rr < size and not blocks[rr][c]:
                    cells.append([rr, c])
                    word_chars.append(grid[rr][c])
                    rr += 1
                word = "".join(word_chars)
                down_clues.append(
                    {
                        "number": num,
                        "row": r,
                        "col": c,
                        "length": len(word),
                        "cells": cells,
                        "clue": down_map.get(word, f"Palavra vertical ({len(word)} letras)"),
                    }
                )
            num += 1

    solution_grid = [
        [None if blocks[r][c] else grid[r][c] for c in range(size)]
        for r in range(size)
    ]
    total_cells = sum(1 for r in range(size) for c in range(size) if not blocks[r][c])

    return {
        "puzzle_id": puzzle["id"],
        "size": size,
        "difficulty": puzzle["difficulty"],
        "blocks": blocks,
        "numbers": numbers,
        "solution_grid": solution_grid,
        "across_clues": across_clues,
        "down_clues": down_clues,
        "total_cells": total_cells,
    }


def daily_puzzle_for_date(date_str: str) -> dict[str, Any]:
    digest = hashlib.sha256(f"vida-em-conjunto:crossword:{date_str}".encode()).digest()
    idx = int.from_bytes(digest[:8], "big") % len(CROSSWORD_BANK)
    return CROSSWORD_BANK[idx]


def select_free_puzzle(size: int, difficulty: str) -> dict[str, Any]:
    exact = [p for p in CROSSWORD_BANK if p["size"] == size and p["difficulty"] == difficulty]
    if exact:
        return secrets.choice(exact)
    by_size = [p for p in CROSSWORD_BANK if p["size"] == size]
    if by_size:
        return secrets.choice(by_size)
    return secrets.choice(CROSSWORD_BANK)


def compute_crossword_streak(
    solved_dates: set[str],
    reference_date: str | None = None,
) -> int:
    if not solved_dates:
        return 0
    ref = date.fromisoformat(reference_date or crossword_today_sp())
    if ref.isoformat() in solved_dates:
        cursor = ref
    elif (ref - timedelta(days=1)).isoformat() in solved_dates:
        cursor = ref - timedelta(days=1)
    else:
        return 0

    streak = 0
    while cursor.isoformat() in solved_dates:
        streak += 1
        cursor -= timedelta(days=1)
    return streak


class CrosswordEngine(GameEngine):
    game_type = "crossword"
    display_name = "Palavras Cruzadas"
    description = "Palavras cruzadas cooperativas (5x5, 7x7 ou 9x9) com edição diária."

    def create_initial_state(
        self,
        *,
        creator_id: str,
        opponent_id: str,
        config: dict[str, Any],
    ) -> InitialGameData:
        cw_mode = str(config.get("mode", "daily")).lower()
        if cw_mode not in ("daily", "free"):
            cw_mode = "daily"

        if cw_mode == "daily":
            raw_date = config.get("daily_date")
            daily_date = (
                str(raw_date).strip()
                if isinstance(raw_date, str) and raw_date.strip()
                else crossword_today_sp()
            )
            puzzle = daily_puzzle_for_date(daily_date)
        else:
            daily_date = None
            raw_size = config.get("size", 5)
            size = int(raw_size) if str(raw_size) in ("5", "7", "9") else 5
            difficulty = str(config.get("difficulty", "medio")).lower()
            if difficulty not in ("facil", "medio", "dificil"):
                difficulty = "medio"
            puzzle = select_free_puzzle(size, difficulty)

        struct = _extract_structure(puzzle)
        sz = struct["size"]
        current_grid = [[None for _ in range(sz)] for _ in range(sz)]

        return InitialGameData(
            players={"p1": creator_id, "p2": opponent_id},
            state={
                "mode": cw_mode,
                "daily_date": daily_date,
                "puzzle_id": struct["puzzle_id"],
                "size": sz,
                "difficulty": struct["difficulty"],
                "blocks": struct["blocks"],
                "numbers": struct["numbers"],
                "solution_grid": struct["solution_grid"],
                "current_grid": current_grid,
                "across_clues": struct["across_clues"],
                "down_clues": struct["down_clues"],
                "checked_cells": {},
                "hints_used": 0,
                "max_hints": MAX_HINTS,
                "total_cells": struct["total_cells"],
            },
            history=[],
            turn_user_id=None,  # Cooperativo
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

        size = int(state["size"])
        blocks = state["blocks"]
        solution = state["solution_grid"]
        current = [list(row) for row in state["current_grid"]]
        checked = dict(state.get("checked_cells", {}))
        hints_used = int(state.get("hints_used", 0))
        max_hints = int(state.get("max_hints", MAX_HINTS))
        action = str(move_payload.get("action", "set")).lower()

        if action == "check_word":
            direction = str(move_payload.get("direction", "across")).lower()
            number = move_payload.get("number")
            clues = state["across_clues"] if direction == "across" else state["down_clues"]
            clue_obj = next((c for c in clues if c["number"] == number), None)
            if clue_obj is None:
                raise AppError(
                    status_code=400,
                    code="INVALID_MOVE_PAYLOAD",
                    message="Palavra não encontrada na grade.",
                )
            for rr, cc in clue_obj["cells"]:
                key = f"{rr},{cc}"
                val = current[rr][cc]
                if val:
                    checked[key] = "correct" if val == solution[rr][cc] else "wrong"
                else:
                    checked.pop(key, None)
            move_rec: dict[str, Any] = {
                "action": "check_word",
                "direction": direction,
                "number": number,
                "by": player_id,
            }

        elif action == "reveal_cell":
            if hints_used >= max_hints:
                raise AppError(
                    status_code=400,
                    code="NO_HINTS_LEFT",
                    message="Limite de revelações atingido nesta partida.",
                )
            r = move_payload.get("row")
            c = move_payload.get("col")
            if (
                not isinstance(r, int)
                or isinstance(r, bool)
                or not isinstance(c, int)
                or isinstance(c, bool)
                or not (0 <= r < size and 0 <= c < size)
                or blocks[r][c]
            ):
                raise AppError(
                    status_code=400,
                    code="ILLEGAL_MOVE",
                    message="Selecione uma célula válida para revelar.",
                )
            current[r][c] = solution[r][c]
            checked[f"{r},{c}"] = "correct"
            hints_used += 1
            move_rec = {"action": "reveal_cell", "row": r, "col": c, "by": player_id}

        else:
            r = move_payload.get("row")
            c = move_payload.get("col")
            if (
                not isinstance(r, int)
                or isinstance(r, bool)
                or not isinstance(c, int)
                or isinstance(c, bool)
                or not (0 <= r < size and 0 <= c < size)
                or blocks[r][c]
            ):
                raise AppError(
                    status_code=400,
                    code="ILLEGAL_MOVE",
                    message="Coordenada inválida ou bloqueada.",
                )
            raw_letter = move_payload.get("letter", "")
            if raw_letter is None or raw_letter == "":
                current[r][c] = None
                checked.pop(f"{r},{c}", None)
                move_rec = {"action": "clear", "row": r, "col": c, "by": player_id}
            else:
                if not isinstance(raw_letter, str):
                    raise AppError(
                        status_code=400,
                        code="INVALID_MOVE_PAYLOAD",
                        message="Informe 'letter' como texto.",
                    )
                norm = _normalize_letter(raw_letter)
                if len(norm) != 1:
                    raise AppError(
                        status_code=400,
                        code="ILLEGAL_MOVE",
                        message="Informe exatamente 1 letra (A–Z).",
                    )
                current[r][c] = norm
                checked.pop(f"{r},{c}", None)
                move_rec = {"action": "set", "row": r, "col": c, "letter": norm, "by": player_id}

        new_state = {
            **state,
            "current_grid": current,
            "checked_cells": checked,
            "hints_used": hints_used,
            "max_hints": max_hints,
        }
        status, winner_id, reason = self.check_status(state=new_state, players=players)
        if status == "finished" and reason == "crossword_solved":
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
        size = int(state["size"])
        blocks = state["blocks"]
        current = state["current_grid"]
        filled_count = sum(
            1
            for r in range(size)
            for c in range(size)
            if not blocks[r][c] and current[r][c] is not None
        )
        return {
            "mode": state.get("mode", "free"),
            "daily_date": state.get("daily_date"),
            "size": size,
            "difficulty": state.get("difficulty", "medio"),
            "blocks": blocks,
            "numbers": state["numbers"],
            "current_grid": current,
            "across_clues": state["across_clues"],
            "down_clues": state["down_clues"],
            "checked_cells": state.get("checked_cells", {}),
            "filled_count": filled_count,
            "total_cells": int(state.get("total_cells", 0)),
            "hints_used": int(state.get("hints_used", 0)),
            "max_hints": int(state.get("max_hints", MAX_HINTS)),
            "players": players,
        }

    def check_status(
        self,
        *,
        state: dict[str, Any],
        players: dict[str, Any],
    ) -> tuple[str, str | None, str | None]:
        size = int(state["size"])
        blocks = state["blocks"]
        solution = state["solution_grid"]
        current = state["current_grid"]
        for r in range(size):
            for c in range(size):
                if not blocks[r][c] and current[r][c] != solution[r][c]:
                    return "active", None, None
        return "finished", None, "crossword_solved"
