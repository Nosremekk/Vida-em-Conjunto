from __future__ import annotations

from app.errors import AppError
from app.games.base import GameEngine
from app.games.chess_engine import ChessEngine

GAME_ENGINES: dict[str, GameEngine] = {}


def register_engine(engine: GameEngine) -> None:
    GAME_ENGINES[engine.game_type] = engine


def get_engine(game_type: str) -> GameEngine:
    engine = GAME_ENGINES.get(game_type)
    if engine is None:
        raise AppError(
            status_code=400,
            code="UNKNOWN_GAME_TYPE",
            message=f"Tipo de jogo '{game_type}' não está registrado.",
            details={"available_types": sorted(GAME_ENGINES.keys())},
        )
    return engine


def list_engines() -> list[GameEngine]:
    return [GAME_ENGINES[k] for k in sorted(GAME_ENGINES.keys())]


# Registra o 1º motor oficial
register_engine(ChessEngine())
