from __future__ import annotations

import io
import sqlite3
import zipfile
from collections import defaultdict
from datetime import datetime
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

from fastapi import APIRouter
from fastapi.responses import StreamingResponse

from app.config import Settings
from app.db import utc_now_iso
from app.dependencies import CurrentUserDep, DbDep, SettingsDep
from app.repositories import users as users_repo

router = APIRouter(prefix="/api/v1/export", tags=["export"])

SAO_PAULO_TZ = ZoneInfo("America/Sao_Paulo")

POST_KIND_LABELS: dict[str, str] = {
    "diary": "Diário",
    "note": "Recado",
}

REACTION_LABELS: dict[str, str] = {
    "heart": "Coração",
    "bookmark": "Marcador",
    "quote": "Citação",
}

ITEM_STATUS_LABELS: dict[str, str] = {
    "planejado": "Planejado",
    "em_andamento": "Em andamento",
    "concluido": "Concluído",
}

PLACE_STATUS_LABELS: dict[str, str] = {
    "quero_ir": "Quero ir",
    "fomos": "Fomos",
}

PLACE_CATEGORY_LABELS: dict[str, str] = {
    "restaurante": "Restaurante",
    "cafe": "Café",
    "parque": "Parque",
    "viagem": "Viagem",
    "outro": "Outro",
}

MILESTONE_KIND_LABELS: dict[str, str] = {
    "past": "Passados",
    "upcoming": "Futuros",
    "recurring_annual": "Recorrentes anuais",
}

WISHLIST_STATUS_LABELS: dict[str, str] = {
    "aberto": "Aberto",
    "comprado": "Comprado",
    "entregue": "Entregue",
}

CAPSULE_KIND_LABELS: dict[str, str] = {
    "message": "Mensagem",
    "photo": "Foto",
    "collection_snapshot": "Instantâneo de coleção",
}


def _fmt_date_br(iso: str | None) -> str:
    if not iso or len(iso) < 10:
        return "—"
    date_part = iso[:10]
    parts = date_part.split("-")
    if len(parts) == 3 and all(p.isdigit() for p in parts):
        return f"{parts[2]}/{parts[1]}/{parts[0]}"
    return date_part


def _fmt_rating(val: float | None) -> str:
    if val is None:
        return "—"
    return f"{float(val):.1f}"


def _fmt_datetime_br(iso: str | None) -> str:
    if not iso:
        return "—"
    try:
        normalized = iso[:-1] + "+00:00" if iso.endswith("Z") else iso
        dt = datetime.fromisoformat(normalized)
        if dt.tzinfo is not None:
            dt = dt.astimezone(SAO_PAULO_TZ)
        return dt.strftime("%d/%m/%Y %H:%M")
    except ValueError:
        return _fmt_date_br(iso)


def _load_users_map(conn: sqlite3.Connection) -> tuple[dict[str, str], str, str]:
    partner_a = users_repo.get_by_role(conn, "partner_a")
    partner_b = users_repo.get_by_role(conn, "partner_b")
    name_a = partner_a["display_name"] if partner_a else "Parceiro A"
    name_b = partner_b["display_name"] if partner_b else "Parceiro B"
    by_id: dict[str, str] = {}
    for row in conn.execute("SELECT id, display_name FROM users").fetchall():
        by_id[str(row["id"])] = str(row["display_name"])
    return by_id, name_a, name_b


def _load_tags_map(conn: sqlite3.Connection, entity_type: str) -> dict[str, list[str]]:
    tags_by_entity: dict[str, list[str]] = defaultdict(list)
    rows = conn.execute(
        """
        SELECT entity_id, tag
        FROM entity_tags
        WHERE entity_type = ?
        ORDER BY tag ASC
        """,
        (entity_type,),
    ).fetchall()
    for row in rows:
        tags_by_entity[str(row["entity_id"])].append(str(row["tag"]))
    return tags_by_entity


def _collect_safe_photos(
    conn: sqlite3.Connection,
    settings: Settings,
    now_iso: str,
) -> tuple[dict[str, str], list[tuple[str, Path]]]:
    base_dir = settings.uploads_dir.resolve()
    rows = conn.execute(
        """
        SELECT u.id, u.storage_path
        FROM uploads u
        WHERE NOT EXISTS (
            SELECT 1
            FROM time_capsules tc
            WHERE tc.photo_upload_id = u.id
              AND tc.release_at > ?
        )
        ORDER BY u.created_at ASC
        """,
        (now_iso,),
    ).fetchall()

    photo_arcs: dict[str, str] = {}
    files_to_zip: list[tuple[str, Path]] = []
    used_names: set[str] = set()

    for row in rows:
        upload_id = str(row["id"])
        rel_path = str(row["storage_path"])
        file_path = (base_dir / rel_path).resolve()
        if not file_path.is_relative_to(base_dir) or not file_path.is_file():
            continue
        file_name = Path(rel_path).name
        if file_name in used_names:
            file_name = f"{upload_id[:8]}_{file_name}"
        used_names.add(file_name)
        arc_path = f"fotos/{file_name}"
        photo_arcs[upload_id] = arc_path
        files_to_zip.append((arc_path, file_path))

    return photo_arcs, files_to_zip


def _collect_safe_audios(
    conn: sqlite3.Connection,
    settings: Settings,
    now_iso: str,
) -> tuple[dict[str, str], list[tuple[str, Path]]]:
    base_dir = settings.uploads_dir.resolve()
    rows = conn.execute(
        """
        SELECT au.id, au.storage_path
        FROM audio_uploads au
        WHERE NOT EXISTS (
            SELECT 1
            FROM time_capsules tc
            WHERE tc.audio_upload_id = au.id
              AND tc.release_at > ?
        )
        ORDER BY au.created_at ASC
        """,
        (now_iso,),
    ).fetchall()

    audio_arcs: dict[str, str] = {}
    files_to_zip: list[tuple[str, Path]] = []
    used_names: set[str] = set()

    for row in rows:
        audio_id = str(row["id"])
        rel_path = str(row["storage_path"])
        file_path = (base_dir / rel_path).resolve()
        if not file_path.is_relative_to(base_dir) or not file_path.is_file():
            continue
        file_name = Path(rel_path).name
        if file_name in used_names:
            file_name = f"{audio_id[:8]}_{file_name}"
        used_names.add(file_name)
        arc_path = f"audios/{file_name}"
        audio_arcs[audio_id] = arc_path
        files_to_zip.append((arc_path, file_path))

    return audio_arcs, files_to_zip


def _build_readme(
    *,
    export_date_br: str,
    exported_by: str,
    photo_count: int,
    audio_count: int,
) -> str:
    lines = [
        "Vida em Conjunto — Exportação do Acervo",
        "========================================",
        "",
        f"Data da exportação: {export_date_br} (horário de Brasília)",
        f"Exportado por: {exported_by}",
        "",
        "Estrutura do arquivo:",
        "- README.txt: este guia.",
        "- diario.md: registros do diário e recados em ordem cronológica.",
        "- estante.md: coleções, fichas, notas, resenhas e etiquetas.",
        "- lugares.md: caderno de lugares visitados e planejados.",
        "- marcos.md: datas e marcos passados, futuros e recorrentes anuais.",
        "- listas.md: listas personalizadas e seus itens.",
        "- trilha-sonora.md: músicas marcantes do casal.",
        "- viagens.md: diário de viagens com datas, destino e notas.",
        "- desejos.md: lista de desejos e presentes (sem segredos do outro parceiro).",
        "- capsulas-abertas.md: apenas cápsulas do tempo já liberadas.",
        f"- fotos/: {photo_count} imagem(ns) original(is) liberada(s) (sem miniaturas duplicadas).",
    ]
    if audio_count > 0:
        lines.append(f"- audios/: {audio_count} nota(s) de voz liberada(s).")
    lines.extend(
        [
            "",
            "Notas de privacidade e segurança:",
            "- Cápsulas do tempo ainda lacradas não são incluídas neste arquivo",
            "  (nem texto, nem fotos, nem áudios associados).",
            "- Itens marcados como segredo pelo outro parceiro na lista de desejos",
            "  também são omitidos.",
            "",
        ]
    )
    return "\n".join(lines)


def _build_diario_md(
    conn: sqlite3.Connection,
    users_by_id: dict[str, str],
    photo_arcs: dict[str, str],
    audio_arcs: dict[str, str],
) -> str:
    tags_map = _load_tags_map(conn, "post")

    reactions_map: dict[str, list[str]] = defaultdict(list)
    for row in conn.execute(
        """
        SELECT post_id, user_id, kind
        FROM post_reactions
        ORDER BY created_at ASC
        """
    ).fetchall():
        user_name = users_by_id.get(str(row["user_id"]), "Parceiro")
        label = REACTION_LABELS.get(str(row["kind"]), str(row["kind"]))
        reactions_map[str(row["post_id"])].append(f"{label} ({user_name})")

    comments_map: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for row in conn.execute(
        """
        SELECT post_id, author_id, body, created_at
        FROM post_comments
        ORDER BY created_at ASC
        """
    ).fetchall():
        comments_map[str(row["post_id"])].append(dict(row))

    rows = conn.execute(
        """
        SELECT id, author_id, kind, body, photo_upload_id, audio_upload_id,
               is_favorite, taken_at, created_at
        FROM posts
        ORDER BY COALESCE(taken_at, created_at) ASC, created_at ASC
        """
    ).fetchall()

    lines = ["# Diário e Recados", ""]
    if not rows:
        lines.append("Nenhum registro no diário ainda.")
        return "\n".join(lines) + "\n"

    for row in rows:
        post_id = str(row["id"])
        ref_date = row["taken_at"] or row["created_at"]
        kind_label = POST_KIND_LABELS.get(str(row["kind"]), str(row["kind"]))
        author = users_by_id.get(str(row["author_id"]), "Parceiro")
        fav_suffix = " · Favorito" if row["is_favorite"] else ""
        lines.append(f"## {_fmt_date_br(ref_date)} — {kind_label} ({author}){fav_suffix}")
        lines.append("")

        body = str(row["body"] or "").strip()
        if body:
            lines.append(body)
            lines.append("")

        meta_parts: list[str] = []
        tags = tags_map.get(post_id)
        if tags:
            meta_parts.append("Etiquetas: " + ", ".join(f"#{t}" for t in tags))
        reactions = reactions_map.get(post_id)
        if reactions:
            meta_parts.append("Reações: " + ", ".join(reactions))
        for part in meta_parts:
            lines.append(f"- {part}")

        photo_id = row["photo_upload_id"]
        if photo_id and str(photo_id) in photo_arcs:
            arc = photo_arcs[str(photo_id)]
            lines.append(f"- Foto: [{Path(arc).name}]({arc})")

        audio_id = row["audio_upload_id"]
        if audio_id and str(audio_id) in audio_arcs:
            arc = audio_arcs[str(audio_id)]
            lines.append(f"- Áudio: [{Path(arc).name}]({arc})")

        comments = comments_map.get(post_id)
        if comments:
            lines.append("")
            lines.append("**Comentários:**")
            for c in comments:
                c_author = users_by_id.get(str(c["author_id"]), "Parceiro")
                c_date = _fmt_date_br(c["created_at"])
                lines.append(f"- {c_author} ({c_date}): {str(c['body']).strip()}")

        lines.append("")
        lines.append("---")
        lines.append("")

    return "\n".join(lines).rstrip() + "\n"


def _build_estante_md(
    conn: sqlite3.Connection,
    name_a: str,
    name_b: str,
    photo_arcs: dict[str, str],
) -> str:
    tags_map = _load_tags_map(conn, "item")
    collections = conn.execute(
        """
        SELECT id, name, description, kind, is_archived
        FROM collections
        ORDER BY is_archived ASC, name ASC
        """
    ).fetchall()

    items_by_col: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for row in conn.execute(
        """
        SELECT id, collection_id, title, subtitle, status, cover_upload_id,
               rating_a, rating_b, rating_avg, review_a, review_b,
               planned_for, consumed_at, is_favorite
        FROM v_collection_item_stats
        ORDER BY COALESCE(consumed_at, planned_for, updated_at) ASC, title ASC
        """
    ).fetchall():
        items_by_col[str(row["collection_id"])].append(dict(row))

    lines = ["# Estante", ""]
    if not collections:
        lines.append("Nenhuma coleção cadastrada.")
        return "\n".join(lines) + "\n"

    for col in collections:
        col_id = str(col["id"])
        archived = " (arquivada)" if col["is_archived"] else ""
        lines.append(f"## {col['name']}{archived}")
        if col["description"]:
            lines.append("")
            lines.append(str(col["description"]).strip())
        lines.append("")

        items = items_by_col.get(col_id, [])
        if not items:
            lines.append("Nenhum item nesta coleção.")
            lines.append("")
            continue

        for item in items:
            item_id = str(item["id"])
            fav_suffix = " · Favorito" if item["is_favorite"] else ""
            title = str(item["title"])
            subtitle = f" — {item['subtitle']}" if item["subtitle"] else ""
            lines.append(f"### {title}{subtitle}{fav_suffix}")
            status_label = ITEM_STATUS_LABELS.get(str(item["status"]), str(item["status"]))
            lines.append(f"- Status: {status_label}")
            if item["planned_for"]:
                lines.append(f"- Planejado para: {_fmt_date_br(item['planned_for'])}")
            if item["consumed_at"]:
                lines.append(f"- Concluído em: {_fmt_date_br(item['consumed_at'])}")
            if item["rating_a"] is not None or item["rating_b"] is not None:
                lines.append(
                    f"- Notas: {name_a} {_fmt_rating(item['rating_a'])} · "
                    f"{name_b} {_fmt_rating(item['rating_b'])} · "
                    f"Média {_fmt_rating(item['rating_avg'])}"
                )
            if item["review_a"]:
                lines.append(f"- Resenha ({name_a}): {str(item['review_a']).strip()}")
            if item["review_b"]:
                lines.append(f"- Resenha ({name_b}): {str(item['review_b']).strip()}")
            tags = tags_map.get(item_id)
            if tags:
                lines.append("- Etiquetas: " + ", ".join(f"#{t}" for t in tags))
            cover_id = item["cover_upload_id"]
            if cover_id and str(cover_id) in photo_arcs:
                arc = photo_arcs[str(cover_id)]
                lines.append(f"- Capa: [{Path(arc).name}]({arc})")
            lines.append("")

    return "\n".join(lines).rstrip() + "\n"


def _build_lugares_md(
    conn: sqlite3.Connection,
    name_a: str,
    name_b: str,
    photo_arcs: dict[str, str],
) -> str:
    rows = conn.execute(
        """
        SELECT id, name, category, location_text, status, visit_date,
               photo_upload_id, rating_a, rating_b, rating_avg, notes_a, notes_b
        FROM v_place_stats
        ORDER BY status DESC, COALESCE(visit_date, created_at) ASC, name ASC
        """
    ).fetchall()

    lines = ["# Lugares", ""]
    if not rows:
        lines.append("Nenhum lugar cadastrado.")
        return "\n".join(lines) + "\n"

    for row in rows:
        status_label = PLACE_STATUS_LABELS.get(str(row["status"]), str(row["status"]))
        category_label = PLACE_CATEGORY_LABELS.get(str(row["category"]), str(row["category"]))
        lines.append(f"## {row['name']} ({status_label})")
        lines.append(f"- Categoria: {category_label}")
        if row["location_text"]:
            lines.append(f"- Bairro/Cidade: {str(row['location_text']).strip()}")
        if row["visit_date"]:
            lines.append(f"- Data da visita: {_fmt_date_br(row['visit_date'])}")
        if row["rating_a"] is not None or row["rating_b"] is not None:
            lines.append(
                f"- Notas: {name_a} {_fmt_rating(row['rating_a'])} · "
                f"{name_b} {_fmt_rating(row['rating_b'])} · "
                f"Média {_fmt_rating(row['rating_avg'])}"
            )
        if row["notes_a"]:
            lines.append(f"- Observações ({name_a}): {str(row['notes_a']).strip()}")
        if row["notes_b"]:
            lines.append(f"- Observações ({name_b}): {str(row['notes_b']).strip()}")
        photo_id = row["photo_upload_id"]
        if photo_id and str(photo_id) in photo_arcs:
            arc = photo_arcs[str(photo_id)]
            lines.append(f"- Foto: [{Path(arc).name}]({arc})")
        lines.append("")

    return "\n".join(lines).rstrip() + "\n"


def _build_marcos_md(conn: sqlite3.Connection) -> str:
    rows = conn.execute(
        """
        SELECT title, description, event_date, kind
        FROM milestones
        ORDER BY event_date ASC, title ASC
        """
    ).fetchall()

    lines = ["# Datas e Marcos", ""]
    if not rows:
        lines.append("Nenhum marco cadastrado.")
        return "\n".join(lines) + "\n"

    grouped: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for row in rows:
        grouped[str(row["kind"])].append(dict(row))

    for kind in ("recurring_annual", "upcoming", "past"):
        group = grouped.get(kind, [])
        if not group:
            continue
        lines.append(f"## {MILESTONE_KIND_LABELS[kind]}")
        lines.append("")
        for item in group:
            desc = f" — {str(item['description']).strip()}" if item["description"] else ""
            lines.append(f"- {_fmt_date_br(item['event_date'])}: **{item['title']}**{desc}")
        lines.append("")

    return "\n".join(lines).rstrip() + "\n"


def _build_listas_md(conn: sqlite3.Connection) -> str:
    lists_rows = conn.execute(
        """
        SELECT id, name
        FROM checklist_lists
        ORDER BY position ASC, created_at ASC
        """
    ).fetchall()

    items_by_list: dict[str | None, list[dict[str, Any]]] = defaultdict(list)
    for row in conn.execute(
        """
        SELECT list_id, text, is_done, done_at
        FROM checklist_items
        ORDER BY is_done ASC, created_at ASC
        """
    ).fetchall():
        list_key = str(row["list_id"]) if row["list_id"] is not None else None
        items_by_list[list_key].append(dict(row))

    lines = ["# Listas", ""]
    if not lists_rows and not items_by_list.get(None):
        lines.append("Nenhuma lista ou item cadastrado.")
        return "\n".join(lines) + "\n"

    for lst in lists_rows:
        list_id = str(lst["id"])
        lines.append(f"## {lst['name']}")
        lines.append("")
        items = items_by_list.get(list_id, [])
        if not items:
            lines.append("Nenhum item nesta lista.")
        else:
            for item in items:
                mark = "x" if item["is_done"] else " "
                done_suffix = (
                    f" (concluído em {_fmt_date_br(item['done_at'])})"
                    if item["is_done"] and item["done_at"]
                    else ""
                )
                lines.append(f"- [{mark}] {item['text']}{done_suffix}")
        lines.append("")

    orphan_items = items_by_list.get(None, [])
    if orphan_items:
        lines.append("## Outros itens")
        lines.append("")
        for item in orphan_items:
            mark = "x" if item["is_done"] else " "
            done_suffix = (
                f" (concluído em {_fmt_date_br(item['done_at'])})"
                if item["is_done"] and item["done_at"]
                else ""
            )
            lines.append(f"- [{mark}] {item['text']}{done_suffix}")
        lines.append("")

    return "\n".join(lines).rstrip() + "\n"


def _build_trilha_md(conn: sqlite3.Connection) -> str:
    rows = conn.execute(
        """
        SELECT title, artist, link_url, memory_date, why_note, is_favorite
        FROM soundtrack_tracks
        ORDER BY is_favorite DESC, COALESCE(memory_date, created_at) ASC, title ASC
        """
    ).fetchall()

    lines = ["# Trilha Sonora", ""]
    if not rows:
        lines.append("Nenhuma música cadastrada.")
        return "\n".join(lines) + "\n"

    for row in rows:
        fav_suffix = " · Favorita" if row["is_favorite"] else ""
        lines.append(f"## {row['title']} — {row['artist']}{fav_suffix}")
        if row["memory_date"]:
            lines.append(f"- Data: {_fmt_date_br(row['memory_date'])}")
        if row["link_url"]:
            lines.append(f"- Link: {row['link_url']}")
        if row["why_note"]:
            lines.append(f"- Memória: {str(row['why_note']).strip()}")
        lines.append("")

    return "\n".join(lines).rstrip() + "\n"


def _build_viagens_md(conn: sqlite3.Connection, photo_arcs: dict[str, str]) -> str:
    rows = conn.execute(
        """
        SELECT t.title, t.destination, t.start_date, t.end_date,
               t.cover_upload_id, t.notes, cl.name AS list_name
        FROM trips t
        LEFT JOIN checklist_lists cl ON cl.id = t.checklist_list_id
        ORDER BY t.start_date ASC, t.end_date ASC
        """
    ).fetchall()

    lines = ["# Viagens", ""]
    if not rows:
        lines.append("Nenhuma viagem cadastrada.")
        return "\n".join(lines) + "\n"

    for row in rows:
        lines.append(f"## {row['title']}")
        lines.append(
            f"- Período: {_fmt_date_br(row['start_date'])} a {_fmt_date_br(row['end_date'])}"
        )
        if row["destination"]:
            lines.append(f"- Destino: {str(row['destination']).strip()}")
        if row["list_name"]:
            lines.append(f"- Lista vinculada: {row['list_name']}")
        if row["notes"]:
            lines.append(f"- Notas: {str(row['notes']).strip()}")
        cover_id = row["cover_upload_id"]
        if cover_id and str(cover_id) in photo_arcs:
            arc = photo_arcs[str(cover_id)]
            lines.append(f"- Capa: [{Path(arc).name}]({arc})")
        lines.append("")

    return "\n".join(lines).rstrip() + "\n"


def _build_desejos_md(
    conn: sqlite3.Connection,
    current_user_id: str,
    name_a: str,
    name_b: str,
) -> str:
    # SEGURANÇA CRÍTICA: nunca incluir itens secretos criados pelo outro parceiro.
    rows = conn.execute(
        """
        SELECT title, for_role, url, price_hint, notes, status, is_secret
        FROM wishlist_items
        WHERE is_secret = 0 OR created_by = ?
        ORDER BY for_role ASC, status ASC, created_at ASC
        """,
        (current_user_id,),
    ).fetchall()

    role_labels = {
        "partner_a": name_a,
        "partner_b": name_b,
        "both": "Ambos",
    }

    lines = ["# Lista de Desejos", ""]
    if not rows:
        lines.append("Nenhum item visível na lista de desejos.")
        return "\n".join(lines) + "\n"

    for row in rows:
        secret_suffix = " [Segredo]" if row["is_secret"] else ""
        lines.append(f"## {row['title']}{secret_suffix}")
        lines.append(f"- Para: {role_labels.get(str(row['for_role']), str(row['for_role']))}")
        lines.append(
            f"- Status: {WISHLIST_STATUS_LABELS.get(str(row['status']), str(row['status']))}"
        )
        if row["price_hint"]:
            lines.append(f"- Referência de preço: {str(row['price_hint']).strip()}")
        if row["url"]:
            lines.append(f"- Link: {str(row['url']).strip()}")
        if row["notes"]:
            lines.append(f"- Notas: {str(row['notes']).strip()}")
        lines.append("")

    return "\n".join(lines).rstrip() + "\n"


def _build_capsulas_abertas_md(
    conn: sqlite3.Connection,
    users_by_id: dict[str, str],
    photo_arcs: dict[str, str],
    audio_arcs: dict[str, str],
) -> str:
    # SEGURANÇA CRÍTICA: consultar exclusivamente v_time_capsules_public com is_unlocked = 1.
    rows = conn.execute(
        """
        SELECT id, author_id, title, teaser, kind, release_at, opened_at,
               payload_text, photo_upload_id, audio_upload_id
        FROM v_time_capsules_public
        WHERE is_unlocked = 1
        ORDER BY release_at ASC, created_at ASC
        """
    ).fetchall()

    lines = ["# Cápsulas do Tempo Abertas", ""]
    if not rows:
        lines.append("Nenhuma cápsula do tempo aberta até o momento.")
        return "\n".join(lines) + "\n"

    for row in rows:
        author = users_by_id.get(str(row["author_id"]), "Parceiro")
        kind_label = CAPSULE_KIND_LABELS.get(str(row["kind"]), str(row["kind"]))
        lines.append(f"## {row['title']} ({author})")
        lines.append(f"- Tipo: {kind_label}")
        lines.append(f"- Liberada em: {_fmt_datetime_br(row['release_at'])}")
        if row["opened_at"]:
            lines.append(f"- Aberta em: {_fmt_datetime_br(row['opened_at'])}")
        if row["teaser"]:
            lines.append(f"- Dica: {str(row['teaser']).strip()}")
        if row["payload_text"]:
            lines.append("")
            lines.append(str(row["payload_text"]).strip())
            lines.append("")
        photo_id = row["photo_upload_id"]
        if photo_id and str(photo_id) in photo_arcs:
            arc = photo_arcs[str(photo_id)]
            lines.append(f"- Foto: [{Path(arc).name}]({arc})")
        audio_id = row["audio_upload_id"]
        if audio_id and str(audio_id) in audio_arcs:
            arc = audio_arcs[str(audio_id)]
            lines.append(f"- Áudio: [{Path(arc).name}]({arc})")
        lines.append("")

    return "\n".join(lines).rstrip() + "\n"


def build_archive_zip(
    conn: sqlite3.Connection,
    *,
    current_user: dict[str, Any],
    settings: Settings,
) -> tuple[bytes, str]:
    now_sp = datetime.now(SAO_PAULO_TZ)
    date_slug = now_sp.strftime("%Y-%m-%d")
    export_date_br = now_sp.strftime("%d/%m/%Y %H:%M")
    filename = f"diario-acervo-{date_slug}.zip"

    now_iso = utc_now_iso()
    users_by_id, name_a, name_b = _load_users_map(conn)
    photo_arcs, photo_files = _collect_safe_photos(conn, settings, now_iso)
    audio_arcs, audio_files = _collect_safe_audios(conn, settings, now_iso)

    current_user_id = str(current_user["id"])
    exported_by = str(current_user.get("display_name") or "Parceiro")

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr(
            "README.txt",
            _build_readme(
                export_date_br=export_date_br,
                exported_by=exported_by,
                photo_count=len(photo_files),
                audio_count=len(audio_files),
            ),
        )
        zf.writestr(
            "diario.md",
            _build_diario_md(conn, users_by_id, photo_arcs, audio_arcs),
        )
        zf.writestr("estante.md", _build_estante_md(conn, name_a, name_b, photo_arcs))
        zf.writestr("lugares.md", _build_lugares_md(conn, name_a, name_b, photo_arcs))
        zf.writestr("marcos.md", _build_marcos_md(conn))
        zf.writestr("listas.md", _build_listas_md(conn))
        zf.writestr("trilha-sonora.md", _build_trilha_md(conn))
        zf.writestr("viagens.md", _build_viagens_md(conn, photo_arcs))
        zf.writestr(
            "desejos.md",
            _build_desejos_md(conn, current_user_id, name_a, name_b),
        )
        zf.writestr(
            "capsulas-abertas.md",
            _build_capsulas_abertas_md(conn, users_by_id, photo_arcs, audio_arcs),
        )

        for arc_path, file_path in photo_files:
            zf.write(file_path, arcname=arc_path)

        for arc_path, file_path in audio_files:
            zf.write(file_path, arcname=arc_path)

    return buf.getvalue(), filename


@router.get("/archive.zip")
def export_archive_zip(
    current_user: CurrentUserDep,
    conn: DbDep,
    settings: SettingsDep,
) -> StreamingResponse:
    archive_bytes, filename = build_archive_zip(
        conn,
        current_user=current_user,
        settings=settings,
    )
    return StreamingResponse(
        io.BytesIO(archive_bytes),
        media_type="application/zip",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
        },
    )
