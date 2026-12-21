from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
class InitialGameData:
    players: dict[str, Any]
    state: dict[str, Any]
    history: list[Any]
    turn_user_id: str | None


@dataclass(frozen=True)
class MoveResult:
    move_record: dict[str, Any]
    state: dict[str, Any]
    history: list[Any]
    status: str
    turn_user_id: str | None
    winner_user_id: str | None
    termination_reason: str | None


class GameEngine(ABC):
    """Interface base para motores plugáveis de jogos do casal."""

    game_type: str
    display_name: str
    description: str

    @abstractmethod
    def create_initial_state(
        self,
        *,
        creator_id: str,
        opponent_id: str,
        config: dict[str, Any],
    ) -> InitialGameData:
        """Gera jogadores, estado inicial, histórico vazio e quem joga primeiro."""

    @abstractmethod
    def validate_and_apply_move(
        self,
        *,
        state: dict[str, Any],
        history: list[Any],
        players: dict[str, Any],
        player_id: str,
        move_payload: dict[str, Any],
    ) -> MoveResult:
        """Valida turno/regras e retorna o novo estado e status da partida."""

    @abstractmethod
    def get_public_state(
        self,
        *,
        state: dict[str, Any],
        history: list[Any],
        players: dict[str, Any],
        viewer_user_id: str | None = None,
    ) -> dict[str, Any]:
        """Retorna a projeção pública do estado do jogo para a API/UI."""

    @abstractmethod
    def check_status(
        self,
        *,
        state: dict[str, Any],
        players: dict[str, Any],
    ) -> tuple[str, str | None, str | None]:
        """Avalia status atual: (status, winner_user_id, termination_reason)."""

    def get_opponent_id(self, *, players: dict[str, Any], player_id: str) -> str | None:
        """Retorna o ID do adversário para uso em desistência (resign)."""
        for uid in players.values():
            if isinstance(uid, str) and uid != player_id:
                return uid
        return None
