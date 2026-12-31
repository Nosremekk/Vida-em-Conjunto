from __future__ import annotations

from app.errors import AppError
from app.games.base import GameEngine
from app.games.battleship_engine import BattleshipEngine
from app.games.checkers_engine import CheckersEngine
from app.games.chess_engine import ChessEngine
from app.games.crossword_engine import CrosswordEngine
from app.games.drawguess_engine import DrawGuessEngine
from app.games.geoguess_engine import GeoGuessEngine
from app.games.hangman_engine import HangmanEngine
from app.games.minesweeper_engine import MinesweeperEngine
from app.games.quiz_engine import QuizEngine
from app.games.stop_engine import StopEngine
from app.games.sudoku_engine import SudokuEngine
from app.games.termo_engine import TermoEngine
from app.games.tictactoe_engine import TicTacToeEngine
from app.games.wordsearch_engine import WordSearchEngine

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


# Motores oficiais registrados
register_engine(ChessEngine())
register_engine(TicTacToeEngine())
register_engine(CheckersEngine())
register_engine(QuizEngine())
register_engine(SudokuEngine())
register_engine(TermoEngine())
register_engine(BattleshipEngine())
register_engine(HangmanEngine())
register_engine(CrosswordEngine())
register_engine(StopEngine())
register_engine(DrawGuessEngine())
register_engine(WordSearchEngine())
register_engine(MinesweeperEngine())
register_engine(GeoGuessEngine())
