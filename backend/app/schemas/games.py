from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

GameMode = Literal["live", "async"]
GameStatus = Literal["active", "finished", "draw", "resigned", "aborted"]
GameStatusFilter = Literal["active", "finished"]


class GameTypeInfo(BaseModel):
    game_type: str
    display_name: str
    description: str


class GameCreateRequest(BaseModel):
    game_type: str = Field(default="chess", min_length=1, max_length=64)
    mode: GameMode = "async"
    config: dict[str, Any] = Field(default_factory=dict)


class GameMoveRequest(BaseModel):
    move: dict[str, Any]


class GameMoveResponse(BaseModel):
    id: int
    game_id: str
    move_number: int
    played_by: str
    move: dict[str, Any]
    state_after: dict[str, Any]
    created_at: str


class GameResponse(BaseModel):
    id: str
    game_type: str
    mode: GameMode
    status: GameStatus
    players: dict[str, Any]
    state: dict[str, Any]
    history: list[Any]
    turn_user_id: str | None = None
    winner_user_id: str | None = None
    termination_reason: str | None = None
    last_move_at: str | None = None
    created_at: str
    updated_at: str


class GameDetailResponse(GameResponse):
    moves: list[GameMoveResponse] = Field(default_factory=list)


class PaginatedGamesResponse(BaseModel):
    items: list[GameResponse]
    total: int
    limit: int
    offset: int
