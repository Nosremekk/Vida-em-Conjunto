from __future__ import annotations

import logging
import sqlite3
from dataclasses import dataclass

from app.config import Settings
from app.repositories import push_tokens as push_tokens_repo
from app.repositories import users as users_repo

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class WidgetPushPayload:
    slot: str
    post_id: str
    updated_at: str


class PushNotificationService:
    """Serviço isolado para notificações push opcionais (desativado por padrão na VPN)."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings

    @property
    def enabled(self) -> bool:
        return self._settings.expo_push_enabled

    async def notify_partner_widget_update(
        self,
        conn: sqlite3.Connection,
        *,
        author_role: str,
        payload: WidgetPushPayload,
    ) -> int:
        """Envia sinal data-only ao parceiro se EXPO_PUSH_ENABLED=true.

        Por privacidade, nunca inclui texto ou foto no payload de push.
        Retorna a quantidade de tokens enfileirados (0 quando desativado).
        """
        if not self.enabled:
            return 0

        partner_role = "partner_b" if author_role == "partner_a" else "partner_a"
        partner = users_repo.get_by_role(conn, partner_role)
        if partner is None:
            return 0

        tokens = push_tokens_repo.list_active_for_user(conn, partner["id"])
        if not tokens:
            return 0

        # Stub seguro: pronto para integrar cliente HTTP do Expo Push Service na Fase 7
        # sem acoplar chamadas externas na camada de domínio.
        logger.info(
            "Expo push habilitado: %d token(s) elegíveis para slot=%s post_id=%s",
            len(tokens),
            payload.slot,
            payload.post_id,
        )
        return len(tokens)
