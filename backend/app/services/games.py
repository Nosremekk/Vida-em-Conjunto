from __future__ import annotations

import json
import sqlite3
from typing import Any

from app.db import utc_now_iso
from app.errors import AppError
from app.games import GAME_ENGINES, get_engine, list_engines
from app.games.crossword_engine import compute_crossword_streak, crossword_today_sp
from app.games.termo_engine import compute_daily_streak, termo_today_sp
from app.games.wordsearch_engine import compute_wordsearch_streak, wordsearch_today_sp
from app.repositories import games as games_repo
from app.repositories import users as users_repo
from app.schemas.games import (
    GameCreateRequest,
    GameDetailResponse,
    GameMoveResponse,
    GameResponse,
    GameTypeInfo,
    PaginatedGamesResponse,
)


def _to_move_response(
    row: dict[str, Any],
    *,
    engine: Any | None = None,
    players: dict[str, Any] | None = None,
    viewer_user_id: str | None = None,
) -> GameMoveResponse:
    raw_after = json.loads(row["state_after_json"] or "{}")
    if engine is not None and isinstance(raw_after, dict):
        try:
            public_after = engine.get_public_state(
                state=raw_after,
                history=[],
                players=players or {},
                viewer_user_id=viewer_user_id,
            )
        except Exception:
            public_after = {}
    else:
        public_after = raw_after

    return GameMoveResponse(
        id=row["id"],
        game_id=row["game_id"],
        move_number=row["move_number"],
        played_by=row["played_by"],
        move=json.loads(row["move_json"] or "{}"),
        state_after=public_after,
        created_at=row["created_at"],
    )


def _get_termo_streak(conn: sqlite3.Connection) -> int:
    solved_dates = games_repo.list_termo_daily_solved_dates(conn)
    return compute_daily_streak(solved_dates)


def _get_crossword_streak(conn: sqlite3.Connection) -> int:
    solved_dates = games_repo.list_crossword_daily_solved_dates(conn)
    return compute_crossword_streak(solved_dates)


def _get_wordsearch_streak(conn: sqlite3.Connection) -> int:
    solved_dates = games_repo.list_wordsearch_daily_solved_dates(conn)
    return compute_wordsearch_streak(solved_dates)


def _to_game_response(
    row: dict[str, Any],
    viewer_user_id: str | None = None,
    termo_streak: int | None = None,
    crossword_streak: int | None = None,
    wordsearch_streak: int | None = None,
) -> GameResponse:
    engine = get_engine(row["game_type"])
    players = json.loads(row["players_json"] or "{}")
    raw_state = json.loads(row["state_json"] or "{}")
    history = json.loads(row["history_json"] or "[]")
    public_state = engine.get_public_state(
        state=raw_state,
        history=history,
        players=players,
        viewer_user_id=viewer_user_id,
    )
    if row["game_type"] == "termo" and termo_streak is not None:
        public_state["streak"] = termo_streak
    if row["game_type"] == "crossword" and crossword_streak is not None:
        public_state["streak"] = crossword_streak
    if row["game_type"] == "wordsearch" and wordsearch_streak is not None:
        public_state["streak"] = wordsearch_streak

    return GameResponse(
        id=row["id"],
        game_type=row["game_type"],
        mode=row["mode"],
        status=row["status"],
        players=players,
        state=public_state,
        history=history,
        turn_user_id=row["turn_user_id"],
        winner_user_id=row["winner_user_id"],
        termination_reason=row["termination_reason"],
        last_move_at=row["last_move_at"],
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


def list_game_types() -> list[GameTypeInfo]:
    return [
        GameTypeInfo(
            game_type=engine.game_type,
            display_name=engine.display_name,
            description=engine.description,
        )
        for engine in list_engines()
    ]


def list_games(
    conn: sqlite3.Connection,
    *,
    game_type: str | None,
    status_filter: str | None,
    limit: int,
    offset: int,
    viewer_user_id: str | None = None,
) -> PaginatedGamesResponse:
    rows, total = games_repo.list_games(
        conn,
        game_type=game_type,
        status_filter=status_filter,
        limit=limit,
        offset=offset,
    )
    visible_rows = [r for r in rows if r["game_type"] in GAME_ENGINES]
    termo_streak = (
        _get_termo_streak(conn)
        if any(r["game_type"] == "termo" for r in visible_rows)
        else None
    )
    crossword_streak = (
        _get_crossword_streak(conn)
        if any(r["game_type"] == "crossword" for r in visible_rows)
        else None
    )
    wordsearch_streak = (
        _get_wordsearch_streak(conn)
        if any(r["game_type"] == "wordsearch" for r in visible_rows)
        else None
    )
    return PaginatedGamesResponse(
        items=[
            _to_game_response(
                r,
                viewer_user_id=viewer_user_id,
                termo_streak=termo_streak,
                crossword_streak=crossword_streak,
                wordsearch_streak=wordsearch_streak,
            )
            for r in visible_rows
        ],
        total=len(visible_rows) if len(visible_rows) != len(rows) else total,
        limit=limit,
        offset=offset,
    )


def create_game(
    conn: sqlite3.Connection,
    *,
    payload: GameCreateRequest,
    current_user: dict[str, Any],
) -> GameResponse:
    engine = get_engine(payload.game_type)
    partner_role = "partner_b" if current_user["role"] == "partner_a" else "partner_a"
    partner = users_repo.get_by_role(conn, partner_role)
    if partner is None:
        raise AppError(
            status_code=409,
            code="PARTNER_NOT_FOUND",
            message="Os dois parceiros precisam existir para iniciar uma partida.",
        )

    if engine.game_type == "termo":
        termo_mode = str(payload.config.get("mode", "daily")).lower()
        if termo_mode != "free":
            raw_date = payload.config.get("daily_date")
            daily_date = (
                str(raw_date).strip()
                if isinstance(raw_date, str) and raw_date.strip()
                else termo_today_sp()
            )
            existing = games_repo.find_termo_daily_by_date(conn, daily_date)
            if existing is not None:
                return _to_game_response(
                    existing,
                    viewer_user_id=current_user["id"],
                    termo_streak=_get_termo_streak(conn),
                )

    if engine.game_type == "crossword":
        cw_mode = str(payload.config.get("mode", "daily")).lower()
        if cw_mode != "free":
            raw_date = payload.config.get("daily_date")
            daily_date = (
                str(raw_date).strip()
                if isinstance(raw_date, str) and raw_date.strip()
                else crossword_today_sp()
            )
            existing = games_repo.find_crossword_daily_by_date(conn, daily_date)
            if existing is not None:
                return _to_game_response(
                    existing,
                    viewer_user_id=current_user["id"],
                    crossword_streak=_get_crossword_streak(conn),
                )

    if engine.game_type == "wordsearch":
        ws_mode = str(payload.config.get("mode", "daily")).lower()
        if ws_mode != "free":
            raw_date = payload.config.get("daily_date")
            daily_date = (
                str(raw_date).strip()
                if isinstance(raw_date, str) and raw_date.strip()
                else wordsearch_today_sp()
            )
            existing = games_repo.find_wordsearch_daily_by_date(conn, daily_date)
            if existing is not None:
                return _to_game_response(
                    existing,
                    viewer_user_id=current_user["id"],
                    wordsearch_streak=_get_wordsearch_streak(conn),
                )

    initial = engine.create_initial_state(
        creator_id=current_user["id"],
        opponent_id=partner["id"],
        config=payload.config,
    )
    row = games_repo.create_game(
        conn,
        game_type=engine.game_type,
        mode=payload.mode,
        players=initial.players,
        state=initial.state,
        history=initial.history,
        turn_user_id=initial.turn_user_id,
    )
    termo_streak = _get_termo_streak(conn) if engine.game_type == "termo" else None
    cw_streak = _get_crossword_streak(conn) if engine.game_type == "crossword" else None
    ws_streak = _get_wordsearch_streak(conn) if engine.game_type == "wordsearch" else None
    return _to_game_response(
        row,
        viewer_user_id=current_user["id"],
        termo_streak=termo_streak,
        crossword_streak=cw_streak,
        wordsearch_streak=ws_streak,
    )


def get_game_detail(
    conn: sqlite3.Connection,
    game_id: str,
    viewer_user_id: str | None = None,
) -> GameDetailResponse:
    row = games_repo.get_by_id(conn, game_id)
    if row is None:
        raise AppError(status_code=404, code="GAME_NOT_FOUND", message="Partida não encontrada.")
    moves = games_repo.list_moves(conn, game_id)
    termo_streak = _get_termo_streak(conn) if row["game_type"] == "termo" else None
    cw_streak = _get_crossword_streak(conn) if row["game_type"] == "crossword" else None
    ws_streak = _get_wordsearch_streak(conn) if row["game_type"] == "wordsearch" else None
    base = _to_game_response(
        row,
        viewer_user_id=viewer_user_id,
        termo_streak=termo_streak,
        crossword_streak=cw_streak,
        wordsearch_streak=ws_streak,
    )
    engine = get_engine(row["game_type"])
    players = json.loads(row["players_json"] or "{}")
    return GameDetailResponse(
        **base.model_dump(),
        moves=[
            _to_move_response(
                m,
                engine=engine,
                players=players,
                viewer_user_id=viewer_user_id,
            )
            for m in moves
        ],
    )


def list_game_moves(
    conn: sqlite3.Connection,
    game_id: str,
    *,
    viewer_user_id: str | None = None,
) -> list[GameMoveResponse]:
    row = games_repo.get_by_id(conn, game_id)
    if row is None:
        raise AppError(status_code=404, code="GAME_NOT_FOUND", message="Partida não encontrada.")
    engine = get_engine(row["game_type"])
    players = json.loads(row["players_json"] or "{}")
    return [
        _to_move_response(
            m,
            engine=engine,
            players=players,
            viewer_user_id=viewer_user_id,
        )
        for m in games_repo.list_moves(conn, game_id)
    ]


def apply_move(
    conn: sqlite3.Connection,
    *,
    game_id: str,
    move_payload: dict[str, Any],
    current_user: dict[str, Any],
) -> tuple[GameResponse, GameMoveResponse]:
    row = games_repo.get_by_id(conn, game_id)
    if row is None:
        raise AppError(status_code=404, code="GAME_NOT_FOUND", message="Partida não encontrada.")

    if row["status"] != "active":
        raise AppError(
            status_code=409,
            code="GAME_ALREADY_FINISHED",
            message="Esta partida já foi encerrada.",
        )

    engine = get_engine(row["game_type"])
    players = json.loads(row["players_json"] or "{}")
    state = json.loads(row["state_json"] or "{}")
    history = json.loads(row["history_json"] or "[]")

    result = engine.validate_and_apply_move(
        state=state,
        history=history,
        players=players,
        player_id=current_user["id"],
        move_payload=move_payload,
    )

    updated_game, move_row = games_repo.apply_move_atomic(
        conn,
        game_id=game_id,
        played_by=current_user["id"],
        move_record=result.move_record,
        new_state=result.state,
        new_history=result.history,
        status=result.status,
        turn_user_id=result.turn_user_id,
        winner_user_id=result.winner_user_id,
        termination_reason=result.termination_reason,
        now_iso=utc_now_iso(),
    )
    termo_streak = _get_termo_streak(conn) if updated_game["game_type"] == "termo" else None
    cw_streak = _get_crossword_streak(conn) if updated_game["game_type"] == "crossword" else None
    return (
        _to_game_response(
            updated_game,
            viewer_user_id=current_user["id"],
            termo_streak=termo_streak,
            crossword_streak=cw_streak,
        ),
        _to_move_response(move_row),
    )


def resign_game(
    conn: sqlite3.Connection,
    *,
    game_id: str,
    current_user: dict[str, Any],
) -> GameResponse:
    row = games_repo.get_by_id(conn, game_id)
    if row is None:
        raise AppError(status_code=404, code="GAME_NOT_FOUND", message="Partida não encontrada.")

    if row["status"] != "active":
        raise AppError(
            status_code=409,
            code="GAME_ALREADY_FINISHED",
            message="Esta partida já foi encerrada.",
        )

    engine = get_engine(row["game_type"])
    players = json.loads(row["players_json"] or "{}")
    if current_user["id"] not in players.values():
        raise AppError(
            status_code=403,
            code="NOT_A_PLAYER",
            message="Você não participa desta partida.",
        )

    winner_id = engine.get_opponent_id(players=players, player_id=current_user["id"])
    updated = games_repo.finish_game(
        conn,
        game_id=game_id,
        status="resigned",
        winner_user_id=winner_id,
        termination_reason="resignation",
    )
    termo_streak = _get_termo_streak(conn) if updated["game_type"] == "termo" else None
    cw_streak = _get_crossword_streak(conn) if updated["game_type"] == "crossword" else None
    return _to_game_response(
        updated,
        viewer_user_id=current_user["id"],
        termo_streak=termo_streak,
        crossword_streak=cw_streak,
    )
