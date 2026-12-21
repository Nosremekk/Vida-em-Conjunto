from __future__ import annotations

from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_domain: str = ":80"
    app_env: str = "development"
    timezone: str = "UTC"

    data_dir: Path = Path("/data")
    max_upload_mb: int = Field(default=10, ge=1, le=50)
    cors_origins: str = "http://localhost:8081,http://localhost:19006,http://localhost"

    jwt_secret_key: str = Field(default="dev-insecure-change-me-at-least-32-chars", min_length=16)
    jwt_access_minutes: int = Field(default=30, ge=1, le=1440)
    jwt_refresh_days: int = Field(default=30, ge=1, le=365)

    partner_a_username: str = "parceiro_a"
    partner_a_display_name: str = "Parceiro A"
    partner_a_password: str = "troque-esta-senha-a"
    partner_a_accent_color: str = "#4A6B82"

    partner_b_username: str = "parceiro_b"
    partner_b_display_name: str = "Parceiro B"
    partner_b_password: str = "troque-esta-senha-b"
    partner_b_accent_color: str = "#C28E36"

    expo_push_enabled: bool = False
    ntfy_enabled: bool = False
    ntfy_url: str = ""
    ntfy_base_url: str = ""
    ntfy_topic: str = "diario-casal"
    ntfy_token: str = ""
    backup_retention_days: int = Field(default=30, ge=1)

    @property
    def db_path(self) -> Path:
        return self.data_dir / "app.db"

    @property
    def uploads_dir(self) -> Path:
        return self.data_dir / "uploads"

    @property
    def cors_origins_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]
