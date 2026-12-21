from __future__ import annotations

from fastapi.testclient import TestClient

from app.config import Settings
from app.db import get_db_connection
from app.repositories import users as users_repo
from app.security import verify_password
from app.services.auth import bootstrap_couple_users


def test_bootstrap_creates_couple_and_never_overwrites_passwords(
    client: TestClient,
    test_settings: Settings,
) -> None:
    with get_db_connection(test_settings.db_path) as conn:
        all_users = users_repo.list_all(conn)
        assert len(all_users) == 2
        alice = users_repo.get_by_role(conn, "partner_a")
        assert alice is not None
        original_hash = alice["password_hash"]
        assert verify_password("senha-forte-alice", original_hash)

        # Simula reinicialização com outra senha no .env: NÃO deve sobrescrever
        changed_settings = test_settings.model_copy(
            update={"partner_a_password": "outra-senha-que-nao-deve-sobrescrever"}
        )
        created_again = bootstrap_couple_users(conn, changed_settings)
        assert created_again == []

        alice_after = users_repo.get_by_role(conn, "partner_a")
        assert alice_after is not None
        assert alice_after["password_hash"] == original_hash


def test_login_valid_and_invalid(client: TestClient) -> None:
    ok_resp = client.post(
        "/api/v1/auth/login",
        json={
            "username": "alice",
            "password": "senha-forte-alice",
            "device_name": "Pixel 8",
        },
    )
    assert ok_resp.status_code == 200
    body = ok_resp.json()
    assert body["token_type"] == "bearer"
    assert body["expires_in"] == 1800
    assert body["access_token"]
    assert body["refresh_token"]
    assert body["user"]["role"] == "partner_a"
    assert body["user"]["username"] == "alice"

    bad_pw = client.post(
        "/api/v1/auth/login",
        json={"username": "alice", "password": "wrong-password"},
    )
    assert bad_pw.status_code == 401
    assert bad_pw.json()["error"]["code"] == "INVALID_CREDENTIALS"

    unknown = client.post(
        "/api/v1/auth/login",
        json={"username": "desconhecido", "password": "senha-forte-alice"},
    )
    assert unknown.status_code == 401
    assert unknown.json()["error"]["code"] == "INVALID_CREDENTIALS"


def test_refresh_token_rotation_and_logout(client: TestClient) -> None:
    login_resp = client.post(
        "/api/v1/auth/login",
        json={"username": "bruno", "password": "senha-forte-bruno"},
    )
    assert login_resp.status_code == 200
    tokens = login_resp.json()
    first_refresh = tokens["refresh_token"]

    # Rotaciona o refresh token
    refresh_resp = client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": first_refresh},
    )
    assert refresh_resp.status_code == 200
    rotated = refresh_resp.json()
    assert rotated["refresh_token"] != first_refresh
    assert rotated["user"]["role"] == "partner_b"

    # Reuso do refresh token antigo deve ser rejeitado
    reuse_resp = client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": first_refresh},
    )
    assert reuse_resp.status_code == 401
    assert reuse_resp.json()["error"]["code"] == "INVALID_REFRESH_TOKEN"

    # Logout revoga o refresh token ativo
    logout_resp = client.post(
        "/api/v1/auth/logout",
        headers={"Authorization": f"Bearer {rotated['access_token']}"},
        json={"refresh_token": rotated["refresh_token"]},
    )
    assert logout_resp.status_code == 204

    after_logout = client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": rotated["refresh_token"]},
    )
    assert after_logout.status_code == 401


def test_auth_me_and_couple_endpoints(client: TestClient) -> None:
    # Sem token -> 401
    unauth = client.get("/api/v1/auth/me")
    assert unauth.status_code == 401
    assert unauth.json()["error"]["code"] == "NOT_AUTHENTICATED"

    # Token inválido -> 401
    bad_token = client.get(
        "/api/v1/auth/me",
        headers={"Authorization": "Bearer token-invalido"},
    )
    assert bad_token.status_code == 401
    assert bad_token.json()["error"]["code"] == "INVALID_TOKEN"

    # Login válido -> acessa /auth/me, /me, PATCH /me e /couple
    login_resp = client.post(
        "/api/v1/auth/login",
        json={"username": "alice", "password": "senha-forte-alice"},
    )
    access_token = login_resp.json()["access_token"]
    headers = {"Authorization": f"Bearer {access_token}"}

    me_resp = client.get("/api/v1/auth/me", headers=headers)
    assert me_resp.status_code == 200
    me_data = me_resp.json()
    assert me_data["user"]["username"] == "alice"
    assert me_data["partner"]["username"] == "bruno"

    me_alias_resp = client.get("/api/v1/me", headers=headers)
    assert me_alias_resp.status_code == 200
    assert me_alias_resp.json() == me_data

    patch_resp = client.patch(
        "/api/v1/me",
        headers=headers,
        json={"display_name": "Alice M.", "accent_color": "#4A6B82"},
    )
    assert patch_resp.status_code == 200
    assert patch_resp.json()["display_name"] == "Alice M."

    couple_resp = client.get("/api/v1/couple", headers=headers)
    assert couple_resp.status_code == 200
    assert couple_resp.json()["partner_a"]["display_name"] == "Alice M."
    assert couple_resp.json()["partner_b"]["username"] == "bruno"
