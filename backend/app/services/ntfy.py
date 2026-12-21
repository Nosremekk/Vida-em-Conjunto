from __future__ import annotations

import asyncio
import logging
import urllib.error
import urllib.request
from collections.abc import Callable

from app.config import Settings

logger = logging.getLogger(__name__)

HttpSender = Callable[[str, bytes, dict[str, str]], None]


def _default_http_post(url: str, body: bytes, headers: dict[str, str]) -> None:
    req = urllib.request.Request(url, data=body, headers=headers, method="POST")
    with urllib.request.urlopen(req, timeout=4):
        return


class NtfyService:
    """Adapter opcional para notificações discretas via ntfy (self-hosted na Tailscale)."""

    def __init__(self, settings: Settings, sender: HttpSender | None = None) -> None:
        self._settings = settings
        self._sender = sender or _default_http_post

    @property
    def _effective_base_url(self) -> str:
        return (self._settings.ntfy_url or self._settings.ntfy_base_url).strip()

    @property
    def enabled(self) -> bool:
        has_url = bool(self._effective_base_url)
        has_topic = bool(self._settings.ntfy_topic.strip())
        explicit_url = bool(self._settings.ntfy_url.strip())
        return bool((self._settings.ntfy_enabled or explicit_url) and has_url and has_topic)

    async def notify(self, *, title: str, message: str, tags: str | None = None) -> bool:
        if not self.enabled:
            return False

        base = self._effective_base_url.rstrip("/")
        topic = self._settings.ntfy_topic.strip().lstrip("/")
        url = f"{base}/{topic}"
        headers: dict[str, str] = {
            "Title": title,
            "Content-Type": "text/plain; charset=utf-8",
        }
        if tags:
            headers["Tags"] = tags
        if self._settings.ntfy_token.strip():
            headers["Authorization"] = f"Bearer {self._settings.ntfy_token.strip()}"

        try:
            await asyncio.to_thread(self._sender, url, message.encode("utf-8"), headers)
            return True
        except (urllib.error.URLError, OSError) as exc:
            logger.warning("Falha ao enviar notificação ntfy: %s", exc)
            return False
