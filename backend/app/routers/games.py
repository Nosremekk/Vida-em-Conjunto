from __future__ import annotations

import json
import urllib.parse
import urllib.request
from typing import Annotated, Any

from fastapi import APIRouter, Query, status

from app.dependencies import CurrentUserDep, DbDep, NtfyServiceDep, WsManagerDep
from app.games.geoguess_engine import RANDOM_PLACES, get_random_place
from app.schemas.games import (
    GameCreateRequest,
    GameDetailResponse,
    GameMoveRequest,
    GameMoveResponse,
    GameResponse,
    GameStatusFilter,
    GameTypeInfo,
    PaginatedGamesResponse,
)
from app.services import games as games_service

router = APIRouter(prefix="/api/v1", tags=["games"])


@router.get("/games/types", response_model=list[GameTypeInfo])
def list_game_types(_current_user: CurrentUserDep) -> list[GameTypeInfo]:
    return games_service.list_game_types()


@router.get("/games", response_model=PaginatedGamesResponse)
def list_games(
    current_user: CurrentUserDep,
    conn: DbDep,
    game_type: str | None = None,
    status_filter: Annotated[GameStatusFilter | None, Query(alias="status")] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> PaginatedGamesResponse:
    return games_service.list_games(
        conn,
        game_type=game_type,
        status_filter=status_filter,
        limit=limit,
        offset=offset,
        viewer_user_id=current_user["id"],
    )


@router.post("/games", response_model=GameResponse, status_code=status.HTTP_201_CREATED)
def create_game(
    payload: GameCreateRequest,
    current_user: CurrentUserDep,
    conn: DbDep,
) -> GameResponse:
    return games_service.create_game(
        conn,
        payload=payload,
        current_user=current_user,
    )


@router.post("/games/reset-scoreboard")
async def reset_games_scoreboard(
    _current_user: CurrentUserDep,
    conn: DbDep,
    ws_manager: WsManagerDep,
    include_active: Annotated[bool, Query()] = False,
) -> dict[str, int]:
    if include_active:
        cur = conn.execute("DELETE FROM games")
    else:
        cur = conn.execute("DELETE FROM games WHERE status <> 'active'")
    deleted = int(cur.rowcount or 0)
    conn.commit()
    await ws_manager.broadcast(
        event="game.reset",
        payload={"deleted": deleted, "include_active": include_active},
    )
    return {"deleted": deleted}


@router.get("/games/geoguess/random")
def geoguess_random_place(_current_user: CurrentUserDep) -> dict[str, Any]:
    return get_random_place()


@router.get("/games/geoguess/search")
def geoguess_search_places(
    _current_user: CurrentUserDep,
    q: Annotated[str, Query(min_length=2, max_length=120)],
) -> list[dict[str, Any]]:
    query = q.strip()
    results: list[dict[str, Any]] = []
    try:
        url = "https://nominatim.openstreetmap.org/search?" + urllib.parse.urlencode(
            {
                "q": query,
                "format": "json",
                "limit": "6",
                "accept-language": "pt-BR,pt,en",
            }
        )
        req = urllib.request.Request(
            url,
            headers={"User-Agent": "VidaEmConjunto/1.0 (self-hosted couple app)"},
        )
        with urllib.request.urlopen(req, timeout=5) as resp:
            raw = json.loads(resp.read().decode("utf-8"))
        for item in raw:
            display = str(item.get("display_name") or "").strip()
            short_name = str(item.get("name") or "").strip()
            if not short_name and display:
                short_name = display.split(",")[0].strip()
            if not short_name:
                continue
            results.append(
                {
                    "name": short_name,
                    "display_name": display or short_name,
                    "lat": round(float(item["lat"]), 5),
                    "lng": round(float(item["lon"]), 5),
                }
            )
    except Exception:
        # Fallback local se o servidor estiver sem acesso externo
        ql = query.lower()
        for loc in RANDOM_PLACES:
            if ql in loc["name"].lower():
                results.append(
                    {
                        "name": loc["name"],
                        "display_name": loc["name"],
                        "lat": loc["lat"],
                        "lng": loc["lng"],
                    }
                )
    return results[:6]


@router.get("/games/{game_id}", response_model=GameDetailResponse)
def get_game(
    game_id: str,
    current_user: CurrentUserDep,
    conn: DbDep,
) -> GameDetailResponse:
    return games_service.get_game_detail(conn, game_id, viewer_user_id=current_user["id"])


@router.get("/games/{game_id}/moves", response_model=list[GameMoveResponse])
def list_game_moves(
    game_id: str,
    current_user: CurrentUserDep,
    conn: DbDep,
) -> list[GameMoveResponse]:
    return games_service.list_game_moves(conn, game_id, viewer_user_id=current_user["id"])


@router.post("/games/{game_id}/moves", response_model=GameResponse)
async def submit_move(
    game_id: str,
    payload: GameMoveRequest,
    current_user: CurrentUserDep,
    conn: DbDep,
    ws_manager: WsManagerDep,
    ntfy_service: NtfyServiceDep,
) -> GameResponse:
    game, move = games_service.apply_move(
        conn,
        game_id=game_id,
        move_payload=payload.move,
        current_user=current_user,
    )
    ws_state = (
        games_service.get_game_detail(conn, game.id, viewer_user_id=None).state
        if game.game_type in ("battleship", "hangman", "drawguess", "geoguess")
        else game.state
    )
    await ws_manager.broadcast(
        event="game.moved",
        payload={
            "game_id": game.id,
            "game_type": game.game_type,
            "move_number": move.move_number,
            "move": move.move,
            "state": ws_state,
            "status": game.status,
            "turn_user_id": game.turn_user_id,
        },
    )
    if game.status != "active":
        await ws_manager.broadcast(
            event="game.finished",
            payload={
                "game_id": game.id,
                "game_type": game.game_type,
                "status": game.status,
                "winner_user_id": game.winner_user_id,
                "termination_reason": game.termination_reason,
            },
        )
        if game.game_type in ("sudoku", "termo", "crossword"):
            title = (
                "Sudoku concluído"
                if game.game_type == "sudoku"
                else "Palavras Cruzadas concluídas"
                if game.game_type == "crossword"
                else "Termo encerrado"
            )
            await ntfy_service.notify(
                title=title,
                message=f"{current_user['display_name']} finalizou a partida.",
            )
    else:
        await ntfy_service.notify(
            title=f"Sua vez em {game.game_type}",
            message=f"{current_user['display_name']} fez um lance.",
        )
    return game


@router.post("/games/{game_id}/resign", response_model=GameResponse)
async def resign_game(
    game_id: str,
    current_user: CurrentUserDep,
    conn: DbDep,
    ws_manager: WsManagerDep,
    ntfy_service: NtfyServiceDep,
) -> GameResponse:
    game = games_service.resign_game(conn, game_id=game_id, current_user=current_user)
    await ws_manager.broadcast(
        event="game.finished",
        payload={
            "game_id": game.id,
            "game_type": game.game_type,
            "status": game.status,
            "winner_user_id": game.winner_user_id,
            "termination_reason": game.termination_reason,
        },
    )
    return game
