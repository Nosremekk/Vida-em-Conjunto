from __future__ import annotations

import sqlite3
from typing import Any

from app.db import utc_now_iso
from app.errors import AppError
from app.repositories import posts as posts_repo
from app.repositories import push_tokens as push_tokens_repo
from app.schemas.posts import (
    PaginatedPostsResponse,
    PostCommentCreateRequest,
    PostCommentResponse,
    PostCreateRequest,
    PostDetailResponse,
    PostReactionSummary,
    PostResponse,
    PostUpdateRequest,
    PushTokenCreateRequest,
    PushTokenResponse,
    ReactionKind,
    WidgetLatestResponse,
    WidgetPostSummary,
    WidgetSlot,
)

REACTION_KINDS_ORDER: tuple[ReactionKind, ...] = ("heart", "bookmark", "quote")


def _avatar_thumb(upload_id: str | None) -> str | None:
    return f"/api/v1/uploads/{upload_id}?thumb=true" if upload_id else None


def _build_reaction_summaries(
    rows: list[dict[str, Any]],
    current_user_id: str | None,
) -> list[PostReactionSummary]:
    by_kind: dict[str, list[str]] = {}
    for row in rows:
        kind = str(row["kind"])
        by_kind.setdefault(kind, []).append(str(row["user_id"]))

    summaries: list[PostReactionSummary] = []
    for kind in REACTION_KINDS_ORDER:
        user_ids = by_kind.get(kind)
        if not user_ids:
            continue
        summaries.append(
            PostReactionSummary(
                kind=kind,
                count=len(user_ids),
                reacted_by_me=bool(current_user_id and current_user_id in user_ids),
                user_ids=user_ids,
            )
        )
    return summaries


def load_reactions_by_post(
    conn: sqlite3.Connection,
    post_ids: list[str],
    *,
    current_user_id: str | None,
) -> dict[str, list[PostReactionSummary]]:
    raw_by_post = posts_repo.list_reactions_for_posts(conn, post_ids)
    return {
        pid: _build_reaction_summaries(raw_by_post.get(pid, []), current_user_id)
        for pid in post_ids
    }


def _to_post_response(
    row: dict[str, Any],
    *,
    reactions: list[PostReactionSummary] | None = None,
) -> PostResponse:
    photo_id = row.get("photo_upload_id")
    audio_id = row.get("audio_upload_id")
    raw_audio_dur = row.get("audio_duration_sec")
    audio_duration_sec = (
        float(raw_audio_dur) if (audio_id and raw_audio_dur is not None) else None
    )
    return PostResponse(
        id=row["id"],
        author_id=row["author_id"],
        author_role=row["author_role"],
        author_display_name=row["author_display_name"],
        author_accent_color=row["author_accent_color"],
        author_avatar_url=_avatar_thumb(row.get("author_avatar_upload_id")),
        kind=row["kind"],
        body=row["body"],
        photo_upload_id=photo_id,
        photo_url=f"/api/v1/uploads/{photo_id}" if photo_id else None,
        photo_thumb_url=f"/api/v1/uploads/{photo_id}?thumb=true" if photo_id else None,
        audio_upload_id=audio_id,
        audio_url=f"/api/v1/audio/{audio_id}" if audio_id else None,
        audio_duration_sec=audio_duration_sec,
        send_to_widget=bool(row["send_to_widget"]),
        is_favorite=bool(row.get("is_favorite", 0)),
        taken_at=row["taken_at"],
        comments_count=int(row.get("comments_count") or 0),
        reactions=reactions if reactions is not None else [],
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


def _to_comment_response(row: dict[str, Any]) -> PostCommentResponse:
    return PostCommentResponse(
        id=row["id"],
        post_id=row["post_id"],
        author_id=row["author_id"],
        author_role=row["author_role"],
        author_display_name=row["author_display_name"],
        author_accent_color=row["author_accent_color"],
        author_avatar_url=_avatar_thumb(row.get("author_avatar_upload_id")),
        body=row["body"],
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


def _to_push_token_response(row: dict[str, Any]) -> PushTokenResponse:
    return PushTokenResponse(
        id=row["id"],
        user_id=row["user_id"],
        platform=row["platform"],
        push_token=row["push_token"],
        device_name=row["device_name"],
        is_active=bool(row["is_active"]),
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


def list_posts(
    conn: sqlite3.Connection,
    *,
    kind: str | None,
    author_role: str | None,
    favorite: bool | None = None,
    limit: int,
    offset: int,
    current_user_id: str | None = None,
) -> PaginatedPostsResponse:
    rows, total = posts_repo.list_posts(
        conn,
        kind=kind,
        author_role=author_role,
        favorite=favorite,
        limit=limit,
        offset=offset,
    )
    reactions_by_post = load_reactions_by_post(
        conn,
        [str(r["id"]) for r in rows],
        current_user_id=current_user_id,
    )
    return PaginatedPostsResponse(
        items=[
            _to_post_response(r, reactions=reactions_by_post.get(str(r["id"]), []))
            for r in rows
        ],
        total=total,
        limit=limit,
        offset=offset,
    )


def create_post(
    conn: sqlite3.Connection,
    *,
    payload: PostCreateRequest,
    current_user: dict[str, Any],
) -> tuple[PostResponse, str | None]:
    now_iso = utc_now_iso()
    try:
        row = posts_repo.create_post(
            conn,
            author_id=current_user["id"],
            author_role=current_user["role"],
            kind=payload.kind,
            body=payload.body,
            photo_upload_id=payload.photo_upload_id,
            audio_upload_id=payload.audio_upload_id,
            send_to_widget=payload.send_to_widget,
            taken_at=payload.taken_at,
            now_iso=now_iso,
        )
    except sqlite3.IntegrityError as exc:
        raise AppError(
            status_code=422,
            code="INVALID_REFERENCE",
            message="Referência de foto ou áudio inválida.",
        ) from exc

    widget_updated_at = now_iso if payload.send_to_widget else None
    return _to_post_response(row), widget_updated_at


def get_post_detail(
    conn: sqlite3.Connection,
    post_id: str,
    *,
    current_user_id: str | None = None,
) -> PostDetailResponse:
    row = posts_repo.get_by_id(conn, post_id)
    if row is None:
        raise AppError(status_code=404, code="POST_NOT_FOUND", message="Post não encontrado.")
    comments = posts_repo.list_comments(conn, post_id)
    reactions_by_post = load_reactions_by_post(
        conn,
        [post_id],
        current_user_id=current_user_id,
    )
    base = _to_post_response(row, reactions=reactions_by_post.get(post_id, []))
    return PostDetailResponse(
        **base.model_dump(),
        comments=[_to_comment_response(c) for c in comments],
    )


def update_post(
    conn: sqlite3.Connection,
    *,
    post_id: str,
    payload: PostUpdateRequest,
    current_user: dict[str, Any],
) -> tuple[PostResponse, str | None]:
    existing = posts_repo.get_by_id(conn, post_id)
    if existing is None:
        raise AppError(status_code=404, code="POST_NOT_FOUND", message="Post não encontrado.")

    updates = payload.model_dump(exclude_unset=True)
    is_author = existing["author_id"] == current_user["id"]
    if not is_author:
        disallowed = set(updates.keys()) - {"is_favorite"}
        if disallowed:
            raise AppError(
                status_code=403,
                code="FORBIDDEN_POST_EDIT",
                message="Apenas o autor pode editar este registro.",
            )

    if "is_favorite" in updates and updates["is_favorite"] is None:
        updates.pop("is_favorite")

    content_changed = any(k != "is_favorite" for k in updates)
    effective_send = (
        bool(updates["send_to_widget"])
        if "send_to_widget" in updates and updates["send_to_widget"] is not None
        else bool(existing["send_to_widget"])
    )
    should_refresh_widget = content_changed and (
        updates.get("send_to_widget") is True
        or (effective_send and posts_repo.is_post_in_widget_state(conn, post_id))
    )
    now_iso = utc_now_iso()

    try:
        updated = posts_repo.update_post(
            conn,
            post_id=post_id,
            updates=updates,
            author_id=existing["author_id"],
            author_role=existing["author_role"],
            refresh_widget=should_refresh_widget,
            now_iso=now_iso,
        )
    except sqlite3.IntegrityError as exc:
        raise AppError(
            status_code=422,
            code="INVALID_REFERENCE",
            message="Referência de foto (photo_upload_id) inválida.",
        ) from exc

    assert updated is not None
    reactions_by_post = load_reactions_by_post(
        conn,
        [post_id],
        current_user_id=current_user["id"],
    )
    widget_updated_at = now_iso if should_refresh_widget else None
    return (
        _to_post_response(updated, reactions=reactions_by_post.get(post_id, [])),
        widget_updated_at,
    )


def toggle_reaction(
    conn: sqlite3.Connection,
    *,
    post_id: str,
    kind: ReactionKind,
    current_user: dict[str, Any],
) -> list[PostReactionSummary]:
    if posts_repo.get_by_id(conn, post_id) is None:
        raise AppError(status_code=404, code="POST_NOT_FOUND", message="Post não encontrado.")
    posts_repo.toggle_reaction(
        conn,
        post_id=post_id,
        user_id=current_user["id"],
        kind=kind,
    )
    return load_reactions_by_post(
        conn,
        [post_id],
        current_user_id=current_user["id"],
    ).get(post_id, [])


def pin_post_to_widget(
    conn: sqlite3.Connection,
    *,
    post_id: str,
    current_user: dict[str, Any],
) -> WidgetLatestResponse:
    del current_user
    existing = posts_repo.get_by_id(conn, post_id)
    if existing is None:
        raise AppError(status_code=404, code="POST_NOT_FOUND", message="Post não encontrado.")
    now_iso = utc_now_iso()
    conn.execute("UPDATE posts SET send_to_widget = 0 WHERE send_to_widget = 1")
    conn.execute("UPDATE posts SET send_to_widget = 1 WHERE id = ?", (existing["id"],))
    posts_repo.upsert_widget_slots(
        conn,
        post_id=existing["id"],
        author_id=existing["author_id"],
        author_role=existing["author_role"],
        updated_at=now_iso,
        commit=True,
    )
    return get_widget_latest(conn, slot="latest_any")


def unpin_widget(conn: sqlite3.Connection) -> WidgetLatestResponse:
    conn.execute(
        "UPDATE posts SET send_to_widget = 0 WHERE id IN (SELECT post_id FROM widget_state)"
    )
    conn.execute("DELETE FROM widget_state")
    conn.commit()
    return WidgetLatestResponse(slot="latest_any", post=None, updated_at=None)


def delete_post(
    conn: sqlite3.Connection,
    *,
    post_id: str,
    current_user: dict[str, Any],
) -> None:
    existing = posts_repo.get_by_id(conn, post_id)
    if existing is None:
        raise AppError(status_code=404, code="POST_NOT_FOUND", message="Post não encontrado.")

    if existing["author_id"] != current_user["id"]:
        raise AppError(
            status_code=403,
            code="FORBIDDEN_POST_DELETE",
            message="Apenas o autor pode remover este registro.",
        )
    posts_repo.delete_post(conn, post_id)


def create_comment(
    conn: sqlite3.Connection,
    *,
    post_id: str,
    payload: PostCommentCreateRequest,
    current_user: dict[str, Any],
) -> PostCommentResponse:
    if posts_repo.get_by_id(conn, post_id) is None:
        raise AppError(status_code=404, code="POST_NOT_FOUND", message="Post não encontrado.")
    row = posts_repo.create_comment(
        conn,
        post_id=post_id,
        author_id=current_user["id"],
        body=payload.body,
    )
    return _to_comment_response(row)


def delete_comment(
    conn: sqlite3.Connection,
    *,
    post_id: str,
    comment_id: str,
    current_user: dict[str, Any],
) -> None:
    comment = posts_repo.get_comment_by_id(conn, post_id=post_id, comment_id=comment_id)
    if comment is None:
        raise AppError(
            status_code=404,
            code="COMMENT_NOT_FOUND",
            message="Comentário não encontrado.",
        )
    if comment["author_id"] != current_user["id"]:
        raise AppError(
            status_code=403,
            code="FORBIDDEN_COMMENT_DELETE",
            message="Apenas o autor pode remover este comentário.",
        )
    posts_repo.delete_comment(conn, post_id=post_id, comment_id=comment_id)


def get_widget_latest(conn: sqlite3.Connection, *, slot: WidgetSlot) -> WidgetLatestResponse:
    row = posts_repo.get_widget_slot(conn, slot)
    if row is None or row["post_id"] is None:
        return WidgetLatestResponse(slot=slot, updated_at=None, post=None)

    photo_id = row.get("photo_upload_id")
    summary = WidgetPostSummary(
        id=row["post_id"],
        kind=row["kind"],
        body=row["body"],
        author_role=row["author_role"],
        author_display_name=row["author_display_name"],
        author_accent_color=row["author_accent_color"],
        author_avatar_url=_avatar_thumb(row.get("author_avatar_upload_id")),
        photo_thumb_url=f"/api/v1/uploads/{photo_id}?thumb=true" if photo_id else None,
        created_at=row["post_created_at"],
    )
    return WidgetLatestResponse(
        slot=slot,
        updated_at=row["updated_at"],
        post=summary,
    )


def register_push_token(
    conn: sqlite3.Connection,
    *,
    payload: PushTokenCreateRequest,
    current_user: dict[str, Any],
) -> PushTokenResponse:
    row = push_tokens_repo.upsert_push_token(
        conn,
        user_id=current_user["id"],
        platform=payload.platform,
        push_token=payload.push_token,
        device_name=payload.device_name,
    )
    return _to_push_token_response(row)


def delete_push_token(
    conn: sqlite3.Connection,
    *,
    token_id: str,
    current_user: dict[str, Any],
) -> None:
    deleted = push_tokens_repo.delete_for_user(
        conn,
        token_id=token_id,
        user_id=current_user["id"],
    )
    if deleted == 0:
        raise AppError(
            status_code=404,
            code="PUSH_TOKEN_NOT_FOUND",
            message="Token push não encontrado.",
        )
