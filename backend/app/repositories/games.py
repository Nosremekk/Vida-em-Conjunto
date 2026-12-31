from __future__ import annotations

import json
import sqlite3
import uuid
from typing import Any


def get_by_id(conn: sqlite3.Connection, game_id: str) -> dict[str, Any] | None:
    row = conn.execute(
        """
        SELECT id, game_type, mode, status, players_json, state_json, history_json,
               turn_user_id, winner_user_id, termination_reason, last_move_at,
               created_at, updated_at
        FROM games
        WHERE id = ?
        """,
        (game_id,),
    ).fetchone()
    return dict(row) if row else None


def list_games(
    conn: sqlite3.Connection,
    *,
    game_type: str | None = None,
    status_filter: str | None = None,
    limit: int = 20,
    offset: int = 0,
) -> tuple[list[dict[str, Any]], int]:
    clauses: list[str] = []
    params: list[Any] = []

    if game_type is not None:
        clauses.append("game_type = ?")
        params.append(game_type)

    if status_filter == "active":
        clauses.append("status = 'active'")
    elif status_filter == "finished":
        clauses.append("status <> 'active'")

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""

    total_row = conn.execute(
        f"SELECT COUNT(*) AS total FROM games {where_sql}",
        params,
    ).fetchone()
    total = int(total_row["total"]) if total_row else 0

    rows = conn.execute(
        f"""
        SELECT id, game_type, mode, status, players_json, state_json, history_json,
               turn_user_id, winner_user_id, termination_reason, last_move_at,
               created_at, updated_at
        FROM games
        {where_sql}
        ORDER BY updated_at DESC, created_at DESC
        LIMIT ? OFFSET ?
        """,
        [*params, limit, offset],
    ).fetchall()
    return [dict(r) for r in rows], total


def create_game(
    conn: sqlite3.Connection,
    *,
    game_type: str,
    mode: str,
    players: dict[str, Any],
    state: dict[str, Any],
    history: list[Any],
    turn_user_id: str | None,
) -> dict[str, Any]:
    game_id = str(uuid.uuid4())
    conn.execute(
        """
        INSERT INTO games (
            id, game_type, mode, status, players_json, state_json, history_json, turn_user_id
        )
        VALUES (?, ?, ?, 'active', ?, ?, ?, ?)
        """,
        (
            game_id,
            game_type,
            mode,
            json.dumps(players, ensure_ascii=False),
            json.dumps(state, ensure_ascii=False),
            json.dumps(history, ensure_ascii=False),
            turn_user_id,
        ),
    )
    conn.commit()
    created = get_by_id(conn, game_id)
    assert created is not None
    return created


def list_moves(conn: sqlite3.Connection, game_id: str) -> list[dict[str, Any]]:
    rows = conn.execute(
        """
        SELECT id, game_id, move_number, played_by, move_json, state_after_json, created_at
        FROM game_moves
        WHERE game_id = ?
        ORDER BY move_number ASC
        """,
        (game_id,),
    ).fetchall()
    return [dict(r) for r in rows]


def apply_move_atomic(
    conn: sqlite3.Connection,
    *,
    game_id: str,
    played_by: str,
    move_record: dict[str, Any],
    new_state: dict[str, Any],
    new_history: list[Any],
    status: str,
    turn_user_id: str | None,
    winner_user_id: str | None,
    termination_reason: str | None,
    now_iso: str,
) -> tuple[dict[str, Any], dict[str, Any]]:
    last_row = conn.execute(
        "SELECT COALESCE(MAX(move_number), 0) AS max_num FROM game_moves WHERE game_id = ?",
        (game_id,),
    ).fetchone()
    next_move_number = int(last_row["max_num"]) + 1 if last_row else 1

    state_str = json.dumps(new_state, ensure_ascii=False)
    history_str = json.dumps(new_history, ensure_ascii=False)
    move_str = json.dumps(move_record, ensure_ascii=False)

    cursor = conn.execute(
        """
        INSERT INTO game_moves (game_id, move_number, played_by, move_json, state_after_json)
        VALUES (?, ?, ?, ?, ?)
        """,
        (game_id, next_move_number, played_by, move_str, state_str),
    )
    move_id = cursor.lastrowid

    conn.execute(
        """
        UPDATE games
        SET state_json = ?,
            history_json = ?,
            status = ?,
            turn_user_id = ?,
            winner_user_id = ?,
            termination_reason = ?,
            last_move_at = ?
        WHERE id = ?
        """,
        (
            state_str,
            history_str,
            status,
            turn_user_id,
            winner_user_id,
            termination_reason,
            now_iso,
            game_id,
        ),
    )
    conn.commit()

    updated_game = get_by_id(conn, game_id)
    move_row = conn.execute(
        """
        SELECT id, game_id, move_number, played_by, move_json, state_after_json, created_at
        FROM game_moves
        WHERE id = ?
        """,
        (move_id,),
    ).fetchone()
    assert updated_game is not None and move_row is not None
    return updated_game, dict(move_row)


def finish_game(
    conn: sqlite3.Connection,
    *,
    game_id: str,
    status: str,
    winner_user_id: str | None,
    termination_reason: str,
) -> dict[str, Any]:
    conn.execute(
        """
        UPDATE games
        SET status = ?,
            turn_user_id = NULL,
            winner_user_id = ?,
            termination_reason = ?
        WHERE id = ?
        """,
        (status, winner_user_id, termination_reason, game_id),
    )
    conn.commit()
    updated = get_by_id(conn, game_id)
    assert updated is not None
    return updated


def find_termo_daily_by_date(
    conn: sqlite3.Connection,
    daily_date: str,
) -> dict[str, Any] | None:
    row = conn.execute(
        """
        SELECT id, game_type, mode, status, players_json, state_json, history_json,
               turn_user_id, winner_user_id, termination_reason, last_move_at,
               created_at, updated_at
        FROM games
        WHERE game_type = 'termo'
          AND json_extract(state_json, '$.mode') = 'daily'
          AND json_extract(state_json, '$.daily_date') = ?
        ORDER BY created_at ASC
        LIMIT 1
        """,
        (daily_date,),
    ).fetchone()
    return dict(row) if row else None


def list_termo_daily_solved_dates(conn: sqlite3.Connection) -> set[str]:
    rows = conn.execute(
        """
        SELECT DISTINCT json_extract(state_json, '$.daily_date') AS daily_date
        FROM games
        WHERE game_type = 'termo'
          AND termination_reason = 'termo_solved'
          AND json_extract(state_json, '$.mode') = 'daily'
          AND json_extract(state_json, '$.daily_date') IS NOT NULL
        """,
    ).fetchall()
    return {str(r["daily_date"]) for r in rows if r["daily_date"]}


def find_crossword_daily_by_date(
    conn: sqlite3.Connection,
    daily_date: str,
) -> dict[str, Any] | None:
    row = conn.execute(
        """
        SELECT id, game_type, mode, status, players_json, state_json, history_json,
               turn_user_id, winner_user_id, termination_reason, last_move_at,
               created_at, updated_at
        FROM games
        WHERE game_type = 'crossword'
          AND json_extract(state_json, '$.mode') = 'daily'
          AND json_extract(state_json, '$.daily_date') = ?
        ORDER BY created_at ASC
        LIMIT 1
        """,
        (daily_date,),
    ).fetchone()
    return dict(row) if row else None


def list_crossword_daily_solved_dates(conn: sqlite3.Connection) -> set[str]:
    rows = conn.execute(
        """
        SELECT DISTINCT json_extract(state_json, '$.daily_date') AS daily_date
        FROM games
        WHERE game_type = 'crossword'
          AND termination_reason = 'crossword_solved'
          AND json_extract(state_json, '$.mode') = 'daily'
          AND json_extract(state_json, '$.daily_date') IS NOT NULL
        """,
    ).fetchall()
    return {str(r["daily_date"]) for r in rows if r["daily_date"]}


def find_wordsearch_daily_by_date(
    conn: sqlite3.Connection,
    daily_date: str,
) -> dict[str, Any] | None:
    row = conn.execute(
        """
        SELECT id, game_type, mode, status, players_json, state_json, history_json,
               turn_user_id, winner_user_id, termination_reason, last_move_at,
               created_at, updated_at
        FROM games
        WHERE game_type = 'wordsearch'
          AND json_extract(state_json, '$.mode') = 'daily'
          AND json_extract(state_json, '$.daily_date') = ?
        ORDER BY created_at ASC
        LIMIT 1
        """,
        (daily_date,),
    ).fetchone()
    return dict(row) if row else None


def list_wordsearch_daily_solved_dates(conn: sqlite3.Connection) -> set[str]:
    rows = conn.execute(
        """
        SELECT DISTINCT json_extract(state_json, '$.daily_date') AS daily_date
        FROM games
        WHERE game_type = 'wordsearch'
          AND termination_reason = 'wordsearch_solved'
          AND json_extract(state_json, '$.mode') = 'daily'
          AND json_extract(state_json, '$.daily_date') IS NOT NULL
        """,
    ).fetchall()
    return {str(r["daily_date"]) for r in rows if r["daily_date"]}
