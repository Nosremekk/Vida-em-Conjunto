from __future__ import annotations

import io
import zipfile
from datetime import UTC, datetime, timedelta
from pathlib import Path

from fastapi.testclient import TestClient
from PIL import Image

from app.config import Settings
from app.db import get_db_connection


def _make_png_bytes(color: tuple[int, int, int] = (120, 80, 60)) -> bytes:
    buf = io.BytesIO()
    img = Image.new("RGB", (64, 64), color=color)
    img.save(buf, format="PNG")
    return buf.getvalue()


def _upload_image(
    client: TestClient,
    headers: dict[str, str],
    *,
    kind: str,
    color: tuple[int, int, int],
) -> dict[str, object]:
    resp = client.post(
        "/api/v1/uploads",
        headers=headers,
        data={"kind": kind},
        files={"file": ("foto.png", _make_png_bytes(color), "image/png")},
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


def _upload_audio(
    client: TestClient,
    headers: dict[str, str],
    payload: bytes,
) -> dict[str, object]:
    resp = client.post(
        "/api/v1/audio",
        headers=headers,
        data={"duration_sec": "4.5"},
        files={"file": ("nota.wav", payload, "audio/wav")},
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


def test_export_archive_requires_auth(client: TestClient) -> None:
    resp = client.get("/api/v1/export/archive.zip")
    assert resp.status_code == 401


def test_export_archive_contents_and_security_isolation(
    client: TestClient,
    test_settings: Settings,
    headers_a: dict[str, str],
    headers_b: dict[str, str],
) -> None:
    # 1. Upload de foto e áudio públicos (usados no diário)
    public_photo = _upload_image(client, headers_a, kind="post", color=(40, 120, 160))
    public_photo_id = str(public_photo["id"])
    public_audio = _upload_audio(client, headers_a, b"RIFF-PUBLIC-AUDIO-BYTES")
    public_audio_id = str(public_audio["id"])

    # 2. Upload de foto e áudio de cápsula LACRADA (NUNCA podem vazar no .zip)
    locked_photo = _upload_image(client, headers_b, kind="capsule", color=(200, 10, 10))
    locked_photo_id = str(locked_photo["id"])
    locked_audio = _upload_audio(client, headers_b, b"RIFF-SECRET-LOCKED-AUDIO")
    locked_audio_id = str(locked_audio["id"])

    # 3. Upload de foto e áudio de cápsula ABERTA (podem aparecer no .zip)
    open_photo = _upload_image(client, headers_a, kind="capsule", color=(20, 180, 90))
    open_photo_id = str(open_photo["id"])
    open_audio = _upload_audio(client, headers_a, b"RIFF-OPEN-CAPSULE-AUDIO")
    open_audio_id = str(open_audio["id"])

    # 4. Post no diário com foto, áudio, favorito, reação e tag
    post_resp = client.post(
        "/api/v1/posts",
        headers=headers_a,
        json={
            "kind": "diary",
            "body": "Manhã de café e conversa longa na varanda.",
            "photo_upload_id": public_photo_id,
            "audio_upload_id": public_audio_id,
        },
    )
    assert post_resp.status_code == 201, post_resp.text
    post_id = post_resp.json()["id"]

    fav_resp = client.patch(
        f"/api/v1/posts/{post_id}",
        headers=headers_a,
        json={"is_favorite": True},
    )
    assert fav_resp.status_code == 200

    react_resp = client.post(
        f"/api/v1/posts/{post_id}/reactions",
        headers=headers_b,
        json={"kind": "heart"},
    )
    assert react_resp.status_code == 200

    tag_resp = client.put(
        f"/api/v1/tags/post/{post_id}",
        headers=headers_a,
        json={"tags": ["manha", "cafe"]},
    )
    assert tag_resp.status_code == 200

    # 5. Estante: item com nota, resenha, favorito e tag
    cols_resp = client.get("/api/v1/collections", headers=headers_a)
    assert cols_resp.status_code == 200
    col_id = cols_resp.json()[0]["id"]
    item_resp = client.post(
        f"/api/v1/collections/{col_id}/items",
        headers=headers_a,
        json={
            "title": "O Auto da Compadecida",
            "subtitle": "Ariano Suassuna",
            "status": "concluido",
            "rating_a": 9.5,
            "review_a": "Diálogos impecáveis.",
            "consumed_at": "2026-05-10",
        },
    )
    assert item_resp.status_code == 201, item_resp.text
    item_id = item_resp.json()["id"]
    assert (
        client.patch(
            f"/api/v1/items/{item_id}",
            headers=headers_b,
            json={"rating_b": 10.0, "review_b": "Roteiro brilhante."},
        ).status_code
        == 200
    )
    assert (
        client.patch(
            f"/api/v1/items/{item_id}",
            headers=headers_a,
            json={"is_favorite": True},
        ).status_code
        == 200
    )
    assert (
        client.put(
            f"/api/v1/tags/item/{item_id}",
            headers=headers_a,
            json={"tags": ["classico"]},
        ).status_code
        == 200
    )

    # 6. Lugar com foto
    place_photo = _upload_image(client, headers_a, kind="post", color=(90, 90, 200))
    place_photo_id = str(place_photo["id"])
    place_resp = client.post(
        "/api/v1/places",
        headers=headers_a,
        json={
            "name": "Café do Jardim",
            "category": "cafe",
            "location_text": "Pinheiros, São Paulo",
            "status": "fomos",
            "visit_date": "2026-06-14",
            "photo_upload_id": place_photo_id,
            "rating_a": 9.0,
            "notes_a": "Bolo de cenoura excelente.",
        },
    )
    assert place_resp.status_code == 201, place_resp.text

    # 7. Marcos (passado, futuro, recorrente)
    for title, event_date, kind in [
        ("Primeiro encontro", "2024-03-10", "past"),
        ("Aniversário de namoro", "2024-05-20", "recurring_annual"),
        ("Mudança para casa nova", "2027-02-01", "upcoming"),
    ]:
        ms_resp = client.post(
            "/api/v1/milestones",
            headers=headers_a,
            json={"title": title, "event_date": event_date, "kind": kind},
        )
        assert ms_resp.status_code == 201, ms_resp.text

    # 8. Lista personalizada com item feito e item pendente
    list_resp = client.post(
        "/api/v1/checklist/lists",
        headers=headers_a,
        json={"name": "Mala de Inverno", "color": "#4A6B82"},
    )
    assert list_resp.status_code == 201, list_resp.text
    custom_list_id = list_resp.json()["id"]
    ci1 = client.post(
        "/api/v1/checklist",
        headers=headers_a,
        json={"text": "Casaco de lã", "list_id": custom_list_id},
    )
    assert ci1.status_code == 201
    assert (
        client.patch(
            f"/api/v1/checklist/{ci1.json()['id']}",
            headers=headers_a,
            json={"is_done": True},
        ).status_code
        == 200
    )
    ci2 = client.post(
        "/api/v1/checklist",
        headers=headers_a,
        json={"text": "Cachecol cinza", "list_id": custom_list_id},
    )
    assert ci2.status_code == 201

    # 9. Trilha sonora
    track_resp = client.post(
        "/api/v1/soundtrack",
        headers=headers_a,
        json={
            "title": "Águas de Março",
            "artist": "Tom Jobim e Elis Regina",
            "link_url": "https://example.com/aguas",
            "memory_date": "2026-03-01",
            "why_note": "Tocou durante a chuva na estrada.",
            "is_favorite": True,
        },
    )
    assert track_resp.status_code == 201, track_resp.text

    # 10. Viagem
    trip_resp = client.post(
        "/api/v1/trips",
        headers=headers_a,
        json={
            "title": "Serra Gaúcha",
            "destination": "Gramado",
            "start_date": "2026-07-10",
            "end_date": "2026-07-15",
            "checklist_list_id": custom_list_id,
            "notes": "Dias frios e lareira.",
        },
    )
    assert trip_resp.status_code == 201, trip_resp.text

    # 11. Lista de desejos: público, secreto de A (quem exporta), secreto de B (OUTRO parceiro)
    w_public = client.post(
        "/api/v1/wishlist",
        headers=headers_b,
        json={
            "title": "Cafeteira Italiana Pública",
            "for_role": "both",
            "is_secret": False,
        },
    )
    assert w_public.status_code == 201
    w_secret_a = client.post(
        "/api/v1/wishlist",
        headers=headers_a,
        json={
            "title": "Surpresa Secreta de Alice",
            "for_role": "partner_b",
            "is_secret": True,
        },
    )
    assert w_secret_a.status_code == 201
    w_secret_b = client.post(
        "/api/v1/wishlist",
        headers=headers_b,
        json={
            "title": "Presente Ultra Secreto de Bruno",
            "for_role": "partner_a",
            "is_secret": True,
        },
    )
    assert w_secret_b.status_code == 201

    # 12. Cápsula LACRADA (futura) e cápsula ABERTA (passada)
    future_iso = (datetime.now(UTC) + timedelta(days=30)).strftime("%Y-%m-%dT%H:%M:%S.000Z")
    past_iso = (datetime.now(UTC) - timedelta(days=2)).strftime("%Y-%m-%dT%H:%M:%S.000Z")

    locked_cap = client.post(
        "/api/v1/capsules",
        headers=headers_b,
        json={
            "title": "Cápsula Futura Proibida",
            "teaser": "Dica lacrada não deve aparecer",
            "kind": "photo",
            "release_at": future_iso,
            "payload_text": "SEGREDO_DA_CAPSULA_LACRADA_XYZ",
            "photo_upload_id": locked_photo_id,
            "audio_upload_id": locked_audio_id,
        },
    )
    assert locked_cap.status_code == 201, locked_cap.text

    open_cap = client.post(
        "/api/v1/capsules",
        headers=headers_a,
        json={
            "title": "Carta Já Aberta",
            "kind": "message",
            "release_at": future_iso,
            "payload_text": "MEMORIA_LIBERADA_DA_CAPSULA",
            "photo_upload_id": open_photo_id,
            "audio_upload_id": open_audio_id,
        },
    )
    assert open_cap.status_code == 201, open_cap.text
    open_cap_id = open_cap.json()["id"]
    with get_db_connection(test_settings.db_path) as conn:
        conn.execute(
            "UPDATE time_capsules SET release_at = ? WHERE id = ?",
            (past_iso, open_cap_id),
        )
        conn.commit()
    open_resp = client.post(f"/api/v1/capsules/{open_cap_id}/open", headers=headers_a)
    assert open_resp.status_code == 200, open_resp.text

    # Exportar como Alice (partner_a)
    export_resp = client.get("/api/v1/export/archive.zip", headers=headers_a)
    assert export_resp.status_code == 200
    assert export_resp.headers["content-type"].startswith("application/zip")
    disposition = export_resp.headers.get("content-disposition", "")
    assert "attachment;" in disposition
    assert "diario-acervo-" in disposition and ".zip" in disposition

    with zipfile.ZipFile(io.BytesIO(export_resp.content)) as zf:
        names = set(zf.namelist())
        expected_docs = {
            "README.txt",
            "diario.md",
            "estante.md",
            "lugares.md",
            "marcos.md",
            "listas.md",
            "trilha-sonora.md",
            "viagens.md",
            "desejos.md",
            "capsulas-abertas.md",
        }
        assert expected_docs.issubset(names)

        # Sem thumbs duplicados
        assert not any("_thumb" in n for n in names)

        # Fotos válidas presentes; foto lacrada AUSENTE
        assert f"fotos/{public_photo_id}.webp" in names
        assert f"fotos/{place_photo_id}.webp" in names
        assert f"fotos/{open_photo_id}.webp" in names
        assert f"fotos/{locked_photo_id}.webp" not in names
        assert not any(locked_photo_id in n for n in names)

        # Áudios liberados presentes; áudio lacrado AUSENTE
        audio_names = {n for n in names if n.startswith("audios/")}
        assert any(public_audio_id in n for n in audio_names)
        assert any(open_audio_id in n for n in audio_names)
        assert not any(locked_audio_id in n for n in audio_names)

        # Ler todos os textos e verificar conteúdo e isolamento
        diario_md = zf.read("diario.md").decode("utf-8")
        assert "Manhã de café e conversa longa na varanda." in diario_md
        assert "#manha" in diario_md and "#cafe" in diario_md
        assert "Favorito" in diario_md
        assert "Coração (Bruno)" in diario_md
        assert f"fotos/{public_photo_id}.webp" in diario_md
        assert public_audio_id in diario_md

        estante_md = zf.read("estante.md").decode("utf-8")
        assert "O Auto da Compadecida" in estante_md
        assert "Diálogos impecáveis." in estante_md
        assert "#classico" in estante_md
        assert "Favorito" in estante_md

        lugares_md = zf.read("lugares.md").decode("utf-8")
        assert "Café do Jardim" in lugares_md
        assert "Pinheiros, São Paulo" in lugares_md
        assert f"fotos/{place_photo_id}.webp" in lugares_md

        marcos_md = zf.read("marcos.md").decode("utf-8")
        assert "Primeiro encontro" in marcos_md
        assert "Aniversário de namoro" in marcos_md
        assert "Mudança para casa nova" in marcos_md

        listas_md = zf.read("listas.md").decode("utf-8")
        assert "Mala de Inverno" in listas_md
        assert "- [x] Casaco de lã" in listas_md
        assert "- [ ] Cachecol cinza" in listas_md

        trilha_md = zf.read("trilha-sonora.md").decode("utf-8")
        assert "Águas de Março" in trilha_md
        assert "Tom Jobim e Elis Regina" in trilha_md
        assert "Tocou durante a chuva na estrada." in trilha_md

        viagens_md = zf.read("viagens.md").decode("utf-8")
        assert "Serra Gaúcha" in viagens_md
        assert "Gramado" in viagens_md
        assert "Dias frios e lareira." in viagens_md

        desejos_md = zf.read("desejos.md").decode("utf-8")
        assert "Cafeteira Italiana Pública" in desejos_md
        assert "Surpresa Secreta de Alice" in desejos_md
        assert "Presente Ultra Secreto de Bruno" not in desejos_md

        caps_md = zf.read("capsulas-abertas.md").decode("utf-8")
        assert "Carta Já Aberta" in caps_md
        assert "MEMORIA_LIBERADA_DA_CAPSULA" in caps_md
        assert "Cápsula Futura Proibida" not in caps_md
        assert "Dica lacrada não deve aparecer" not in caps_md
        assert "SEGREDO_DA_CAPSULA_LACRADA_XYZ" not in caps_md

        # Garantir que nenhum arquivo de texto ou nome no zip contém segredos
        for n in names:
            assert Path(n).name != ""
            if n.endswith((".md", ".txt")):
                content = zf.read(n).decode("utf-8")
                assert "SEGREDO_DA_CAPSULA_LACRADA_XYZ" not in content
                assert "Presente Ultra Secreto de Bruno" not in content
                assert locked_photo_id not in content
                assert locked_audio_id not in content
