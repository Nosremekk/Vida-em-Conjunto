from __future__ import annotations

from collections import defaultdict
from typing import Any

from fastapi import WebSocket

from app.db import utc_now_iso


class ConnectionManager:
    """Gerenciador de conexões WebSocket em memória (processo único, 2 usuários)."""

    def __init__(self) -> None:
        self._connections: dict[str, set[WebSocket]] = defaultdict(set)
        self._game_subscriptions: dict[str, set[WebSocket]] = defaultdict(set)

    async def connect(self, user_id: str, websocket: WebSocket) -> None:
        self._connections[user_id].add(websocket)

    def disconnect(self, user_id: str, websocket: WebSocket) -> None:
        sockets = self._connections.get(user_id)
        if sockets is not None:
            sockets.discard(websocket)
            if not sockets:
                self._connections.pop(user_id, None)

        empty_games: list[str] = []
        for game_id, subscribers in self._game_subscriptions.items():
            subscribers.discard(websocket)
            if not subscribers:
                empty_games.append(game_id)
        for game_id in empty_games:
            self._game_subscriptions.pop(game_id, None)

    def subscribe_game(self, game_id: str, websocket: WebSocket) -> None:
        self._game_subscriptions[game_id].add(websocket)

    def build_envelope(self, event: str, payload: dict[str, Any]) -> dict[str, Any]:
        return {
            "event": event,
            "ts": utc_now_iso(),
            "payload": payload,
        }

    async def send_personal(
        self,
        websocket: WebSocket,
        *,
        event: str,
        payload: dict[str, Any],
    ) -> None:
        await websocket.send_json(self.build_envelope(event, payload))

    async def broadcast(
        self,
        *,
        event: str,
        payload: dict[str, Any],
        exclude_user_id: str | None = None,
    ) -> None:
        envelope = self.build_envelope(event, payload)
        stale: list[tuple[str, WebSocket]] = []

        for user_id, sockets in list(self._connections.items()):
            if exclude_user_id is not None and user_id == exclude_user_id:
                continue
            for ws in list(sockets):
                try:
                    await ws.send_json(envelope)
                except Exception:
                    stale.append((user_id, ws))

        for user_id, ws in stale:
            self.disconnect(user_id, ws)

    async def send_to_user(
        self,
        user_id: str,
        *,
        event: str,
        payload: dict[str, Any],
    ) -> None:
        envelope = self.build_envelope(event, payload)
        stale: list[WebSocket] = []
        for ws in list(self._connections.get(user_id, set())):
            try:
                await ws.send_json(envelope)
            except Exception:
                stale.append(ws)
        for ws in stale:
            self.disconnect(user_id, ws)
