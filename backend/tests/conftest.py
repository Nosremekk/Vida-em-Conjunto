from __future__ import annotations

from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app


@pytest.fixture()
def test_settings(tmp_path: Path) -> Settings:
    return Settings(
        _env_file=None,
        data_dir=tmp_path / "data",
        jwt_secret_key="test-secret-key-with-sufficient-length-123456",
        jwt_access_minutes=30,
        jwt_refresh_days=30,
        partner_a_username="alice",
        partner_a_display_name="Alice",
        partner_a_password="senha-forte-alice",
        partner_a_accent_color="#4A6B82",
        partner_b_username="bruno",
        partner_b_display_name="Bruno",
        partner_b_password="senha-forte-bruno",
        partner_b_accent_color="#C28E36",
    )


@pytest.fixture()
def client(test_settings: Settings) -> Iterator[TestClient]:
    app = create_app(test_settings)
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture()
def headers_a(client: TestClient) -> dict[str, str]:
    resp = client.post(
        "/api/v1/auth/login",
        json={"username": "alice", "password": "senha-forte-alice"},
    )
    assert resp.status_code == 200
    return {"Authorization": f"Bearer {resp.json()['access_token']}"}


@pytest.fixture()
def headers_b(client: TestClient) -> dict[str, str]:
    resp = client.post(
        "/api/v1/auth/login",
        json={"username": "bruno", "password": "senha-forte-bruno"},
    )
    assert resp.status_code == 200
    return {"Authorization": f"Bearer {resp.json()['access_token']}"}
