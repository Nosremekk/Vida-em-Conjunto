from __future__ import annotations

import asyncio
import io
from datetime import UTC, date, datetime, timedelta

from fastapi.testclient import TestClient
from PIL import Image

from app.config import Settings
from app.services.ntfy import NtfyService


def _make_png_bytes() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (300, 300), color=(74, 107, 130)).save(buf, format="PNG")
    return buf.getvalue()


def test_profile_avatar_upload_and_propagation(
    client: TestClient,
    headers_a: dict[str, str],
) -> None:
    up = client.post(
        "/api/v1/uploads",
        headers=headers_a,
        data={"kind": "avatar"},
        files={"file": ("avatar.png", _make_png_bytes(), "image/png")},
    )
    assert up.status_code == 201
    avatar_id = up.json()["id"]

    patched = client.patch(
        "/api/v1/me",
        headers=headers_a,
        json={"display_name": "Alice Silva", "avatar_upload_id": avatar_id},
    )
    assert patched.status_code == 200
    assert patched.json()["avatar_url"] == f"/api/v1/uploads/{avatar_id}?thumb=true"

    # Novo post já traz author_avatar_url
    post = client.post(
        "/api/v1/posts",
        headers=headers_a,
        json={"kind": "note", "body": "Oi com avatar!", "send_to_widget": True},
    )
    assert post.status_code == 201
    assert post.json()["author_avatar_url"] == f"/api/v1/uploads/{avatar_id}?thumb=true"

    widget = client.get("/api/v1/widget/latest", headers=headers_a).json()
    assert widget["post"]["author_avatar_url"] == f"/api/v1/uploads/{avatar_id}?thumb=true"


def test_milestones_crud_and_counters(
    client: TestClient,
    headers_a: dict[str, str],
) -> None:
    today = datetime.now(UTC).date()
    past_date = (today - timedelta(days=100)).isoformat()
    future_date = (today + timedelta(days=15)).isoformat()
    annual_date = date(2022, today.month, min(today.day, 28)).isoformat()

    m1 = client.post(
        "/api/v1/milestones",
        headers=headers_a,
        json={"title": "Início do namoro", "event_date": past_date, "kind": "past"},
    )
    assert m1.status_code == 201
    assert m1.json()["days_count"] == 100
    assert m1.json()["counter_label"] == "100 dias"

    m2 = client.post(
        "/api/v1/milestones",
        headers=headers_a,
        json={"title": "Viagem", "event_date": future_date, "kind": "upcoming"},
    )
    assert m2.status_code == 201
    assert m2.json()["days_count"] == 15
    assert "Faltam 15 dias" in m2.json()["counter_label"]

    m3 = client.post(
        "/api/v1/milestones",
        headers=headers_a,
        json={"title": "Aniversário", "event_date": annual_date, "kind": "recurring_annual"},
    )
    assert m3.status_code == 201

    listed = client.get("/api/v1/milestones", headers=headers_a)
    assert listed.status_code == 200
    assert len(listed.json()) == 3

    updated = client.patch(
        f"/api/v1/milestones/{m1.json()['id']}",
        headers=headers_a,
        json={"description": "Nosso primeiro encontro oficial."},
    )
    assert updated.status_code == 200
    assert updated.json()["description"] == "Nosso primeiro encontro oficial."

    deleted = client.delete(f"/api/v1/milestones/{m2.json()['id']}", headers=headers_a)
    assert deleted.status_code == 204


def test_places_crud_filters_and_partner_403(
    client: TestClient,
    headers_a: dict[str, str],
    headers_b: dict[str, str],
) -> None:
    # Parceiro A não pode criar lugar preenchendo nota do Parceiro B -> 403
    bad = client.post(
        "/api/v1/places",
        headers=headers_a,
        json={"name": "Café Central", "category": "cafe", "rating_b": 8.0},
    )
    assert bad.status_code == 403

    created = client.post(
        "/api/v1/places",
        headers=headers_a,
        json={
            "name": "Café da Praça",
            "category": "cafe",
            "location_text": "Centro Histórico",
            "status": "fomos",
            "visit_date": "2026-12-15",
            "rating_a": 9.0,
            "notes_a": "Cappuccino excelente.",
        },
    )
    assert created.status_code == 201
    place_id = created.json()["id"]

    # Parceiro B tenta editar nota de A -> 403
    cross = client.patch(
        f"/api/v1/places/{place_id}",
        headers=headers_b,
        json={"rating_a": 4.0},
    )
    assert cross.status_code == 403

    # Parceiro B registra própria nota -> rating_avg calculado
    ok_b = client.patch(
        f"/api/v1/places/{place_id}",
        headers=headers_b,
        json={"rating_b": 8.0, "notes_b": "Bolo de cenoura ótimo."},
    )
    assert ok_b.status_code == 200
    assert ok_b.json()["rating_avg"] == 8.5

    # Filtros
    filtered = client.get("/api/v1/places?status=fomos&q=Praça", headers=headers_a)
    assert filtered.status_code == 200
    assert len(filtered.json()) == 1
    assert filtered.json()[0]["id"] == place_id


def test_all_registered_game_types_and_quiz_renamed(
    client: TestClient,
    headers_a: dict[str, str],
) -> None:
    types_list = client.get("/api/v1/games/types", headers=headers_a).json()
    by_type = {t["game_type"]: t["display_name"] for t in types_list}
    assert {
        "chess",
        "tictactoe",
        "checkers",
        "quiz",
        "sudoku",
        "termo",
        "battleship",
    }.issubset(by_type.keys())
    assert "connect4" not in by_type
    assert by_type["quiz"] == "Quiz"
    assert by_type["sudoku"] == "Sudoku"
    assert by_type["termo"] == "Termo"
    assert by_type["battleship"] == "Batalha Naval"


def test_sudoku_cooperative_validation_and_completion(
    client: TestClient,
    test_settings: Settings,
    headers_a: dict[str, str],
    headers_b: dict[str, str],
) -> None:
    import json

    from app.db import get_db_connection

    g = client.post(
        "/api/v1/games",
        headers=headers_a,
        json={"game_type": "sudoku", "mode": "live", "config": {"difficulty": "facil"}},
    )
    assert g.status_code == 201
    game_data = g.json()
    gid = game_data["id"]

    # Solução nunca deve vazar no estado público
    assert "solution" not in game_data["state"]
    initial = game_data["state"]["initial_board"]

    # Tentar sobrescrever pista inicial -> 400 ILLEGAL_MOVE
    fixed_pos = next((r, c) for r in range(9) for c in range(9) if initial[r][c] != 0)
    bad = client.post(
        f"/api/v1/games/{gid}/moves",
        headers=headers_a,
        json={"move": {"row": fixed_pos[0], "col": fixed_pos[1], "value": 9}},
    )
    assert bad.status_code == 400
    assert bad.json()["error"]["code"] == "ILLEGAL_MOVE"

    # Recupera solução direto do banco apenas no teste para validar preenchimento e conclusão
    with get_db_connection(test_settings.db_path) as conn:
        raw_state = json.loads(
            conn.execute("SELECT state_json FROM games WHERE id = ?", (gid,)).fetchone()[0]
        )
    solution = raw_state["solution"]
    empties = [(r, c) for r in range(9) for c in range(9) if initial[r][c] == 0]
    assert len(empties) > 0

    # Testa preenchimento errado (incrementa mistakes) e depois apagar (value=0)
    r0, c0 = empties[0]
    wrong_val = 1 if solution[r0][c0] != 1 else 2
    wrong_resp = client.post(
        f"/api/v1/games/{gid}/moves",
        headers=headers_a,
        json={"move": {"row": r0, "col": c0, "value": wrong_val}},
    )
    assert wrong_resp.status_code == 200
    assert wrong_resp.json()["state"]["mistakes"] == 1

    erase_resp = client.post(
        f"/api/v1/games/{gid}/moves",
        headers=headers_b,
        json={"move": {"row": r0, "col": c0, "value": 0}},
    )
    assert erase_resp.status_code == 200
    assert erase_resp.json()["state"]["current_board"][r0][c0] == 0

    # Ambos os parceiros preenchem cooperativamente até concluir
    last = None
    for idx, (r, c) in enumerate(empties):
        hdrs = headers_a if idx % 2 == 0 else headers_b
        resp = client.post(
            f"/api/v1/games/{gid}/moves",
            headers=hdrs,
            json={"move": {"row": r, "col": c, "value": solution[r][c]}},
        )
        assert resp.status_code == 200
        last = resp.json()

    assert last is not None
    assert last["status"] == "finished"
    assert last["termination_reason"] == "sudoku_solved"
    assert last["state"]["filled_count"] == 81


def test_tictactoe_win_flow(
    client: TestClient,
    headers_a: dict[str, str],
    headers_b: dict[str, str],
) -> None:
    g = client.post(
        "/api/v1/games",
        headers=headers_a,
        json={"game_type": "tictactoe", "mode": "live"},
    ).json()
    gid = g["id"]
    x_id = g["players"]["X"]

    moves = [
        (headers_a, {"index": 0}),
        (headers_b, {"index": 3}),
        (headers_a, {"index": 1}),
        (headers_b, {"index": 4}),
        (headers_a, {"index": 2}),
    ]
    last = None
    for hdrs, mv in moves:
        r = client.post(f"/api/v1/games/{gid}/moves", headers=hdrs, json={"move": mv})
        assert r.status_code == 200
        last = r.json()

    assert last is not None
    assert last["status"] == "finished"
    assert last["winner_user_id"] == x_id
    assert last["state"]["winning_line"] == [0, 1, 2]


def test_checkers_simple_move_and_mandatory_capture(
    client: TestClient,
    headers_a: dict[str, str],
    headers_b: dict[str, str],
) -> None:
    g = client.post(
        "/api/v1/games",
        headers=headers_a,
        json={"game_type": "checkers", "mode": "async"},
    ).json()
    gid = g["id"]

    # Red (5, 0) -> (4, 1)
    r1 = client.post(
        f"/api/v1/games/{gid}/moves",
        headers=headers_a,
        json={"move": {"from": [5, 0], "to": [4, 1]}},
    )
    assert r1.status_code == 200

    # Black (2, 3) -> (3, 2) cria captura obrigatória para Red (4, 1) x (2, 3)
    r2 = client.post(
        f"/api/v1/games/{gid}/moves",
        headers=headers_b,
        json={"move": {"from": [2, 3], "to": [3, 2]}},
    )
    assert r2.status_code == 200

    # Lance simples de Red sem capturar deve ser bloqueado (400 ILLEGAL_MOVE)
    blocked = client.post(
        f"/api/v1/games/{gid}/moves",
        headers=headers_a,
        json={"move": {"from": [5, 2], "to": [4, 3]}},
    )
    assert blocked.status_code == 400
    assert blocked.json()["error"]["code"] == "ILLEGAL_MOVE"

    # Captura obrigatória funciona e remove peça preta de (3, 2)
    cap = client.post(
        f"/api/v1/games/{gid}/moves",
        headers=headers_a,
        json={"move": {"from": [4, 1], "to": [2, 3]}},
    )
    assert cap.status_code == 200
    assert cap.json()["state"]["board"][3][2] is None
    assert cap.json()["state"]["board"][2][3] == "r"


def test_quiz_hides_secret_answer_and_scores_correctly(
    client: TestClient,
    headers_a: dict[str, str],
    headers_b: dict[str, str],
) -> None:
    g = client.post(
        "/api/v1/games",
        headers=headers_a,
        json={"game_type": "quiz", "mode": "async", "config": {"target_score": 1}},
    ).json()
    gid = g["id"]
    p2_id = g["players"]["p2"]

    # Parceiro A envia pergunta com resposta secreta
    asked = client.post(
        f"/api/v1/games/{gid}/moves",
        headers=headers_a,
        json={
            "move": {
                "action": "ask",
                "question": "Qual foi o primeiro filme que vimos juntos?",
                "options": ["Past Lives", "Her", "Amélie"],
                "correct_answer": "Past Lives",
            }
        },
    )
    assert asked.status_code == 200
    pending = asked.json()["state"]["pending_question"]
    assert pending["question"] == "Qual foi o primeiro filme que vimos juntos?"
    assert "correct_answer" not in pending

    # Parceiro B responde corretamente -> ganha ponto e encerra (target_score=1)
    answered = client.post(
        f"/api/v1/games/{gid}/moves",
        headers=headers_b,
        json={"move": {"action": "answer", "answer": "past lives"}},
    )
    assert answered.status_code == 200
    data = answered.json()
    assert data["status"] == "finished"
    assert data["winner_user_id"] == p2_id
    assert data["state"]["rounds"][0]["is_correct"] is True
    assert data["state"]["rounds"][0]["correct_answer"] == "Past Lives"


def test_ntfy_adapter_disabled_by_default_and_mocked_dispatch(test_settings: Settings) -> None:
    sent: list[tuple[str, bytes, dict[str, str]]] = []

    def fake_sender(url: str, body: bytes, headers: dict[str, str]) -> None:
        sent.append((url, body, headers))

    # Desativado por padrão -> não chama sender
    disabled_svc = NtfyService(test_settings, sender=fake_sender)
    assert disabled_svc.enabled is False
    assert asyncio.run(disabled_svc.notify(title="Oi", message="Teste")) is False
    assert sent == []

    # Habilitado com URL -> envia com token Bearer
    enabled_settings = test_settings.model_copy(
        update={
            "ntfy_enabled": True,
            "ntfy_base_url": "http://127.0.0.1:2586",
            "ntfy_topic": "diario-casal",
            "ntfy_token": "tk_secret",
        }
    )
    enabled_svc = NtfyService(enabled_settings, sender=fake_sender)
    assert enabled_svc.enabled is True
    assert asyncio.run(enabled_svc.notify(title="Recado", message="Pão quente!")) is True
    assert len(sent) == 1
    assert sent[0][0] == "http://127.0.0.1:2586/diario-casal"
    assert sent[0][2]["Authorization"] == "Bearer tk_secret"
