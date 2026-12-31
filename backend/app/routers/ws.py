from __future__ import annotations

import asyncio
from typing import Any

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from app.config import Settings
from app.db import get_db_connection
from app.errors import AppError
from app.repositories import users as users_repo
from app.security import decode_access_token
from app.services import games as games_service
from app.ws_manager import ConnectionManager

router = APIRouter(tags=["websocket"])


def _authenticate_token(token: str, settings: Settings) -> dict[str, Any] | None:
    try:
        payload = decode_access_token(token, settings)
    except AppError:
        return None
    with get_db_connection(settings.db_path) as conn:
        return users_repo.get_by_id(conn, str(payload["sub"]))


@router.websocket("/ws/v1")
async def websocket_endpoint(websocket: WebSocket) -> None:
    settings: Settings = websocket.app.state.settings
    ws_manager: ConnectionManager = websocket.app.state.ws_manager

    token = websocket.query_params.get("token")
    await websocket.accept()

    if not token:
        try:
            first_frame = await asyncio.wait_for(websocket.receive_json(), timeout=5.0)
        except (TimeoutError, WebSocketDisconnect, ValueError):
            await websocket.close(code=4401, reason="Autenticação obrigatória.")
            return
        if isinstance(first_frame, dict) and first_frame.get("type") == "auth":
            raw_token = first_frame.get("token")
            token = raw_token if isinstance(raw_token, str) else None

    if not token:
        await websocket.close(code=4401, reason="Token ausente.")
        return

    user = _authenticate_token(token, settings)
    if user is None:
        await websocket.close(code=4401, reason="Token inválido ou expirado.")
        return

    user_id = user["id"]
    await ws_manager.connect(user_id, websocket)
    try:
        while True:
            message = await websocket.receive_json()
            if not isinstance(message, dict):
                await ws_manager.send_personal(
                    websocket,
                    event="error",
                    payload={"code": "INVALID_FRAME", "message": "Formato de mensagem inválido."},
                )
                continue

            event_name = message.get("event") or message.get("type")
            payload = message.get("payload") if isinstance(message.get("payload"), dict) else {}

            if event_name == "ping":
                await ws_manager.send_personal(websocket, event="pong", payload={})
            elif event_name == "game.subscribe":
                game_id = payload.get("game_id")
                if not isinstance(game_id, str) or not game_id:
                    await ws_manager.send_personal(
                        websocket,
                        event="error",
                        payload={"code": "INVALID_PAYLOAD", "message": "Informe game_id."},
                    )
                    continue
                ws_manager.subscribe_game(game_id, websocket)
                await ws_manager.send_personal(
                    websocket,
                    event="game.subscribed",
                    payload={"game_id": game_id},
                )
            elif event_name == "game.move":
                game_id = payload.get("game_id")
                move_data = payload.get("move")
                if not isinstance(game_id, str) or not isinstance(move_data, dict):
                    await ws_manager.send_personal(
                        websocket,
                        event="error",
                        payload={
                            "code": "INVALID_PAYLOAD",
                            "message": "Informe game_id e move (objeto).",
                        },
                    )
                    continue
                try:
                    with get_db_connection(settings.db_path) as conn:
                        game, move = games_service.apply_move(
                            conn,
                            game_id=game_id,
                            move_payload=move_data,
                            current_user=user,
                        )
                        ws_state = (
                            games_service.get_game_detail(conn, game.id, viewer_user_id=None).state
                            if game.game_type in ("battleship", "hangman", "drawguess", "geoguess")
                            else game.state
                        )
                except AppError as exc:
                    await ws_manager.send_personal(
                        websocket,
                        event="error",
                        payload={"code": exc.code, "message": exc.message},
                    )
                    continue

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
            else:
                await ws_manager.send_personal(
                    websocket,
                    event="error",
                    payload={
                        "code": "UNKNOWN_EVENT",
                        "message": f"Evento '{event_name}' não suportado.",
                    },
                )
    except WebSocketDisconnect:
        pass
    finally:
        ws_manager.disconnect(user_id, websocket)
