from __future__ import annotations

import copy
import hashlib
import random
from datetime import date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from app.errors import AppError
from app.games.base import GameEngine, InitialGameData, MoveResult

SAO_PAULO_TZ = ZoneInfo("America/Sao_Paulo")
MAX_HINTS = 3

# 12 temas em português (palavras 4 a 9 letras, sem acento para encaixe limpo na grade)
WORDSEARCH_THEMES: list[tuple[str, list[str]]] = [
    (
        "Cozinha",
        [
            "PANELA", "CANELA", "RISOTO", "TEMPERO", "FORNO", "PRATO", "MASSA",
            "QUEIJO", "ALHO", "CEBOLA", "CALDO", "BOLO", "CAFE", "LIMAO",
        ],
    ),
    (
        "Natureza",
        [
            "TRILHA", "MORRO", "RIO", "VENTO", "CHUVA", "FOLHA", "FLORES",
            "NUVEM", "PEDRA", "SOL", "CASCATA", "BOSQUE", "BRISA", "SERRA",
        ],
    ),
    (
        "Viagem",
        [
            "MALA", "MAPA", "AVIAO", "TREM", "HOTEL", "PRAIA", "ILHA",
            "ROTEIRO", "PASSAPORTE", "ESTACAO", "PONTE", "FAROL", "CARRO", "VISTA",
        ],
    ),
    (
        "Cinema",
        [
            "FILME", "ROTEIRO", "CENA", "ATOR", "TRILHA", "PIPOCA", "SALA",
            "CAMERA", "DIRETOR", "DRAMA", "COMEDIA", "TELA", "ELENCO", "OSCAR",
        ],
    ),
    (
        "Casa",
        [
            "SOFA", "JANELA", "TAPETE", "LIVRO", "MESA", "CAMA", "VARANDA",
            "PLANTA", "QUADRINHO", "ABAJUR", "CHAVE", "PORTA", "REDE", "ALMOFADA",
        ],
    ),
    (
        "Musica",
        [
            "VIOLAO", "PIANO", "DISCO", "RITMO", "LETRA", "CANCAO", "CORAL",
            "NOTA", "VINIL", "BANDA", "SHOW", "MELODIA", "VOZ", "ACORDE",
        ],
    ),
    (
        "Animais",
        [
            "GATO", "CORUJA", "RAPOSA", "ARARA", "TUCANO", "BALEIA", "LONTRA",
            "CERVO", "PANDA", "COELHO", "TIGRE", "PATO", "LOBO", "AGUIA",
        ],
    ),
    (
        "Leitura",
        [
            "POEMA", "CONTO", "PAGINA", "CAPA", "AUTOR", "ROMANCE", "TEXTO",
            "CAPITULO", "VERSO", "ENREDO", "PAPEL", "TINTA", "ESTANTE", "CARTA",
        ],
    ),
    (
        "Cafe da Manha",
        [
            "TORRADA", "MEL", "MANTEIGA", "SUCO", "FRUTA", "BOLO", "GELEIA",
            "LEITE", "XICARA", "PAO", "QUEIJO", "AVEIA", "CANECA", "CACAU",
        ],
    ),
    (
        "Cidade",
        [
            "PRACA", "MUSEU", "FEIRA", "PARQUE", "TEATRO", "BAIRRO", "RUA",
            "PADARIA", "LIVRARIA", "METRO", "PONTE", "TORRE", "CAFE", "JARDIM",
        ],
    ),
    (
        "Praia",
        [
            "AREIA", "ONDA", "CONCHA", "MAR", "BRISA", "CORAL", "BARCO",
            "SOL", "REDE", "COCO", "FAROL", "PEIXE", "ENSEADA", "ORLA",
        ],
    ),
    (
        "Noite",
        [
            "LUA", "ESTRELA", "SONHO", "SILENCIO", "VELA", "CHA", "COBERTA",
            "CEU", "BRILHO", "CALMA", "COMETA", "ABRACO", "NOITE", "SERENO",
        ],
    ),
]

# Letras mais frequentes em português para preenchimento natural
_FILL_ALPHABET = "AAAAEEEEIIIIOOOUUURRSSSSTTTLLLNNNDMMCBPFGVHJQZ"

# 4 direções principais (horizontal, vertical, diagonal ↘ e diagonal ↗) — limpo e legível
_DIRECTIONS: list[tuple[int, int]] = [
    (0, 1),   # direita
    (1, 0),   # baixo
    (1, 1),   # diagonal baixo-direita
    (-1, 1),  # diagonal cima-direita
]


def wordsearch_today_sp() -> str:
    return datetime.now(SAO_PAULO_TZ).date().isoformat()


def compute_wordsearch_streak(
    solved_dates: set[str],
    reference_date: str | None = None,
) -> int:
    if not solved_dates:
        return 0
    ref = date.fromisoformat(reference_date) if reference_date else date.fromisoformat(
        wordsearch_today_sp()
    )
    cursor = ref if ref.isoformat() in solved_dates else ref - timedelta(days=1)
    streak = 0
    while cursor.isoformat() in solved_dates:
        streak += 1
        cursor -= timedelta(days=1)
    return streak


def _generate_puzzle(
    *,
    size: int,
    rng: random.Random,
    theme_index: int | None = None,
) -> tuple[str, list[list[str]], list[dict[str, Any]]]:
    idx = theme_index if theme_index is not None else rng.randrange(len(WORDSEARCH_THEMES))
    theme_name, raw_words = WORDSEARCH_THEMES[idx % len(WORDSEARCH_THEMES)]

    # Filtra palavras que cabem na grade e seleciona quantidade adequada ao tamanho
    target_count = 6 if size <= 8 else (8 if size <= 10 else 10)
    eligible = [w.upper() for w in raw_words if 3 <= len(w) <= size]
    rng.shuffle(eligible)
    # Ordenar mais longas primeiro facilita encaixe
    candidates = sorted(eligible, key=len, reverse=True)

    grid: list[list[str | None]] = [[None for _ in range(size)] for _ in range(size)]
    placements: list[dict[str, Any]] = []

    for word in candidates:
        if len(placements) >= target_count:
            break
        placed = False
        directions = list(_DIRECTIONS)
        rng.shuffle(directions)
        attempts = 60
        for _ in range(attempts):
            dr, dc = rng.choice(directions)
            r0 = rng.randrange(size)
            c0 = rng.randrange(size)
            r_end = r0 + dr * (len(word) - 1)
            c_end = c0 + dc * (len(word) - 1)
            if not (0 <= r_end < size and 0 <= c_end < size):
                continue
            cells: list[list[int]] = []
            ok = True
            for i, ch in enumerate(word):
                rr = r0 + dr * i
                cc = c0 + dc * i
                cur = grid[rr][cc]
                if cur is not None and cur != ch:
                    ok = False
                    break
                cells.append([rr, cc])
            if ok:
                for i, ch in enumerate(word):
                    rr, cc = cells[i]
                    grid[rr][cc] = ch
                placements.append(
                    {
                        "word": word,
                        "start": cells[0],
                        "end": cells[-1],
                        "cells": cells,
                    }
                )
                placed = True
                break
        if not placed:
            continue

    final_grid: list[list[str]] = [
        [
            cell if cell is not None else rng.choice(_FILL_ALPHABET)
            for cell in row
        ]
        for row in grid
    ]
    placements.sort(key=lambda p: p["word"])
    return theme_name, final_grid, placements


class WordSearchEngine(GameEngine):
    game_type = "wordsearch"
    display_name = "Caça-Palavras"
    description = "Caça-palavras cooperativo diário ou livre com temas em português."

    def create_initial_state(
        self,
        *,
        creator_id: str,
        opponent_id: str,
        config: dict[str, Any],
    ) -> InitialGameData:
        mode = str(config.get("mode", "daily")).lower()
        if mode not in ("daily", "free"):
            mode = "daily"

        raw_size = config.get("size", 10)
        try:
            size = int(raw_size)
        except (TypeError, ValueError):
            size = 10
        if size not in (8, 10, 12):
            size = 10

        daily_date: str | None = None
        if mode == "daily":
            raw_date = config.get("daily_date")
            daily_date = (
                str(raw_date).strip()
                if isinstance(raw_date, str) and raw_date.strip()
                else wordsearch_today_sp()
            )
            size = 10
            seed_bytes = hashlib.sha256(f"wordsearch:{daily_date}".encode()).digest()
            seed_int = int.from_bytes(seed_bytes[:8], "big")
            rng = random.Random(seed_int)
            theme_idx = seed_int % len(WORDSEARCH_THEMES)
            theme, grid, placements = _generate_puzzle(size=size, rng=rng, theme_index=theme_idx)
        else:
            rng = random.Random()
            theme, grid, placements = _generate_puzzle(size=size, rng=rng)

        players = {"a": creator_id, "b": opponent_id}
        state: dict[str, Any] = {
            "mode": mode,
            "daily_date": daily_date,
            "size": size,
            "theme": theme,
            "grid": grid,
            "placements": placements,
            "found": {},  # word -> { by: user_id, cells: [[r, c], ...] }
            "hint_cells": [],  # [[r, c], ...] reveladas como dica
            "hints_used": 0,
            "max_hints": MAX_HINTS,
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
        action = str(move_payload.get("action", "select")).strip().lower()
        placements: list[dict[str, Any]] = st.get("placements", [])
        found: dict[str, Any] = st.get("found", {})

        if action == "hint":
            hints_used = int(st.get("hints_used", 0))
            max_hints = int(st.get("max_hints", MAX_HINTS))
            if hints_used >= max_hints:
                raise AppError(
                    status_code=400,
                    code="NO_HINTS_LEFT",
                    message="Todas as dicas desta partida já foram usadas.",
                )
            remaining = [p for p in placements if p["word"] not in found]
            if not remaining:
                raise AppError(
                    status_code=400,
                    code="ALREADY_SOLVED",
                    message="Todas as palavras já foram encontradas.",
                )
            existing_hints = {tuple(c) for c in st.get("hint_cells", [])}
            chosen = next(
                (p for p in remaining if tuple(p["start"]) not in existing_hints),
                remaining[0],
            )
            st.setdefault("hint_cells", []).append(chosen["start"])
            st["hints_used"] = hints_used + 1
            move_record = {"action": "hint", "by": player_id, "cell": chosen["start"]}

        elif action == "select":
            start = move_payload.get("start")
            end = move_payload.get("end")
            if (
                not isinstance(start, list)
                or not isinstance(end, list)
                or len(start) != 2
                or len(end) != 2
            ):
                raise AppError(
                    status_code=422,
                    code="INVALID_SELECTION",
                    message="Selecione a primeira e a última letra da palavra.",
                )
            r1, c1 = int(start[0]), int(start[1])
            r2, c2 = int(end[0]), int(end[1])

            matched: dict[str, Any] | None = None
            for p in placements:
                if p["word"] in found:
                    continue
                ps = p["start"]
                pe = p["end"]
                if (ps == [r1, c1] and pe == [r2, c2]) or (ps == [r2, c2] and pe == [r1, c1]):
                    matched = p
                    break

            if matched is None:
                raise AppError(
                    status_code=400,
                    code="WORD_NOT_FOUND",
                    message="Seleção não corresponde a nenhuma palavra pendente.",
                )

            found[matched["word"]] = {
                "by": player_id,
                "cells": matched["cells"],
            }
            st["found"] = found
            move_record = {
                "action": "select",
                "by": player_id,
                "word": matched["word"],
            }
        else:
            raise AppError(
                status_code=422,
                code="INVALID_ACTION",
                message=f"Ação '{action}' inválida para Caça-Palavras.",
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
        placements: list[dict[str, Any]] = state.get("placements", [])
        found: dict[str, Any] = state.get("found", {})
        return {
            "mode": state.get("mode", "daily"),
            "daily_date": state.get("daily_date"),
            "size": state.get("size", 10),
            "theme": state.get("theme", ""),
            "grid": state.get("grid", []),
            "words": [p["word"] for p in placements],
            "found": found,
            "found_count": len(found),
            "total_words": len(placements),
            "hint_cells": state.get("hint_cells", []),
            "hints_used": int(state.get("hints_used", 0)),
            "max_hints": int(state.get("max_hints", MAX_HINTS)),
        }

    def check_status(
        self,
        *,
        state: dict[str, Any],
        players: dict[str, Any],
    ) -> tuple[str, str | None, str | None]:
        placements = state.get("placements", [])
        found = state.get("found", {})
        if placements and len(found) >= len(placements):
            return ("finished", None, "wordsearch_solved")
        return ("active", None, None)
