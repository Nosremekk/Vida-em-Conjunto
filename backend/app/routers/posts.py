from __future__ import annotations

from datetime import datetime
from typing import Annotated
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Query, Response, status

from app.dependencies import CurrentUserDep, DbDep, NtfyServiceDep, PushServiceDep, WsManagerDep
from app.routers.photos import ensure_photo_record
from app.schemas.posts import (
    PaginatedPostsResponse,
    PartnerRole,
    PostCommentCreateRequest,
    PostCommentResponse,
    PostCreateRequest,
    PostDetailResponse,
    PostKind,
    PostReactionSummary,
    PostReactionToggleRequest,
    PostResponse,
    PostUpdateRequest,
    PushTokenCreateRequest,
    PushTokenResponse,
    WidgetLatestResponse,
    WidgetSlot,
)
from app.services import posts as posts_service
from app.services.push import WidgetPushPayload

router = APIRouter(prefix="/api/v1", tags=["posts", "widget"])
SAO_PAULO_TZ = ZoneInfo("America/Sao_Paulo")


class OnThisDayPostResponse(PostResponse):
    years_ago: int


@router.get("/feed/on-this-day", response_model=list[OnThisDayPostResponse])
def get_on_this_day(
    current_user: CurrentUserDep,
    conn: DbDep,
    ref_date: str | None = None,
) -> list[OnThisDayPostResponse]:
    if ref_date and len(ref_date) >= 10:
        ref_year = int(ref_date[:4])
        mm_dd = ref_date[5:10]
    else:
        today = datetime.now(SAO_PAULO_TZ).date()
        ref_year = today.year
        mm_dd = f"{today.month:02d}-{today.day:02d}"

    rows = conn.execute(
        """
        SELECT p.id, p.author_id, u.role AS author_role, u.display_name AS author_display_name,
               u.accent_color AS author_accent_color,
               u.avatar_upload_id AS author_avatar_upload_id,
               p.kind, p.body, p.photo_upload_id,
               p.audio_upload_id, au.duration_sec AS audio_duration_sec,
               p.send_to_widget, p.is_favorite, p.taken_at,
               p.created_at, p.updated_at,
               (SELECT COUNT(*) FROM post_comments c WHERE c.post_id = p.id) AS comments_count,
               CAST(substr(COALESCE(p.taken_at, p.created_at), 1, 4) AS INTEGER) AS post_year
        FROM posts p
        JOIN users u ON u.id = p.author_id
        LEFT JOIN audio_uploads au ON au.id = p.audio_upload_id
        WHERE substr(COALESCE(p.taken_at, p.created_at), 6, 5) = ?
          AND CAST(substr(COALESCE(p.taken_at, p.created_at), 1, 4) AS INTEGER) < ?
        ORDER BY COALESCE(p.taken_at, p.created_at) DESC
        LIMIT 10
        """,
        (mm_dd, ref_year),
    ).fetchall()

    reactions_by_post = posts_service.load_reactions_by_post(
        conn,
        [str(r["id"]) for r in rows],
        current_user_id=current_user["id"],
    )

    results: list[OnThisDayPostResponse] = []
    for r in rows:
        row_dict = dict(r)
        years_ago = max(1, ref_year - int(row_dict["post_year"]))
        photo_id = row_dict["photo_upload_id"]
        audio_id = row_dict["audio_upload_id"]
        raw_audio_dur = row_dict["audio_duration_sec"]
        audio_duration_sec = (
            float(raw_audio_dur) if (audio_id and raw_audio_dur is not None) else None
        )
        avatar_id = row_dict["author_avatar_upload_id"]
        results.append(
            OnThisDayPostResponse(
                id=row_dict["id"],
                author_id=row_dict["author_id"],
                author_role=row_dict["author_role"],
                author_display_name=row_dict["author_display_name"],
                author_accent_color=row_dict["author_accent_color"],
                author_avatar_url=(
                    f"/api/v1/uploads/{avatar_id}?thumb=true" if avatar_id else None
                ),
                kind=row_dict["kind"],
                body=row_dict["body"],
                photo_upload_id=photo_id,
                photo_url=f"/api/v1/uploads/{photo_id}" if photo_id else None,
                photo_thumb_url=f"/api/v1/uploads/{photo_id}?thumb=true" if photo_id else None,
                audio_upload_id=audio_id,
                audio_url=f"/api/v1/audio/{audio_id}" if audio_id else None,
                audio_duration_sec=audio_duration_sec,
                send_to_widget=bool(row_dict["send_to_widget"]),
                is_favorite=bool(row_dict.get("is_favorite", 0)),
                taken_at=row_dict["taken_at"],
                comments_count=int(row_dict["comments_count"] or 0),
                reactions=reactions_by_post.get(str(row_dict["id"]), []),
                created_at=row_dict["created_at"],
                updated_at=row_dict["updated_at"],
                years_ago=years_ago,
            )
        )
    return results


@router.get("/posts", response_model=PaginatedPostsResponse)
def list_posts(
    current_user: CurrentUserDep,
    conn: DbDep,
    kind: PostKind | None = None,
    author_role: PartnerRole | None = None,
    favorite: bool | None = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> PaginatedPostsResponse:
    return posts_service.list_posts(
        conn,
        kind=kind,
        author_role=author_role,
        favorite=favorite,
        limit=limit,
        offset=offset,
        current_user_id=current_user["id"],
    )


@router.post("/posts", response_model=PostResponse, status_code=status.HTTP_201_CREATED)
async def create_post(
    payload: PostCreateRequest,
    current_user: CurrentUserDep,
    conn: DbDep,
    ws_manager: WsManagerDep,
    push_service: PushServiceDep,
    ntfy_service: NtfyServiceDep,
) -> PostResponse:
    post, widget_updated_at = posts_service.create_post(
        conn,
        payload=payload,
        current_user=current_user,
    )
    if post.photo_upload_id:
        is_sketch = post.body.strip() == "Rabisco"
        ensure_photo_record(
            conn,
            upload_id=post.photo_upload_id,
            caption=None if is_sketch else post.body,
            taken_date=post.taken_at or post.created_at,
            kind="sketch" if is_sketch else "photo",
            place_id=None,
            post_id=post.id,
            created_by=current_user["id"],
        )
        await ws_manager.broadcast(event="photos.updated", payload={"post_id": post.id})
    await ws_manager.broadcast(
        event="post.created",
        payload={
            "post_id": post.id,
            "kind": post.kind,
            "author_role": post.author_role,
        },
    )
    if widget_updated_at is not None:
        await ws_manager.broadcast(
            event="widget.updated",
            payload={
                "slot": "latest_any",
                "post_id": post.id,
                "updated_at": widget_updated_at,
            },
        )
        await push_service.notify_partner_widget_update(
            conn,
            author_role=current_user["role"],
            payload=WidgetPushPayload(
                slot="latest_any",
                post_id=post.id,
                updated_at=widget_updated_at,
            ),
        )
        await ntfy_service.notify(
            title=f"Novo destaque no widget ({post.author_display_name})",
            message=post.body[:160],
        )
    else:
        label = "Novo recado" if post.kind == "note" else "Novo registro no Diário"
        await ntfy_service.notify(
            title=f"{label} ({post.author_display_name})",
            message=post.body[:160],
        )
    return post


@router.get("/posts/{post_id}", response_model=PostDetailResponse)
def get_post(
    post_id: str,
    current_user: CurrentUserDep,
    conn: DbDep,
) -> PostDetailResponse:
    return posts_service.get_post_detail(
        conn,
        post_id,
        current_user_id=current_user["id"],
    )


@router.patch("/posts/{post_id}", response_model=PostResponse)
async def update_post(
    post_id: str,
    payload: PostUpdateRequest,
    current_user: CurrentUserDep,
    conn: DbDep,
    ws_manager: WsManagerDep,
    push_service: PushServiceDep,
    ntfy_service: NtfyServiceDep,
) -> PostResponse:
    post, widget_updated_at = posts_service.update_post(
        conn,
        post_id=post_id,
        payload=payload,
        current_user=current_user,
    )
    is_favorite_only = payload.model_fields_set == {"is_favorite"}
    if not is_favorite_only:
        if widget_updated_at is not None:
            await ws_manager.broadcast(
                event="widget.updated",
                payload={
                    "slot": "latest_any",
                    "post_id": post.id,
                    "updated_at": widget_updated_at,
                },
            )
            await push_service.notify_partner_widget_update(
                conn,
                author_role=current_user["role"],
                payload=WidgetPushPayload(
                    slot="latest_any",
                    post_id=post.id,
                    updated_at=widget_updated_at,
                ),
            )
            await ntfy_service.notify(
                title=f"Novo destaque no widget ({post.author_display_name})",
                message=post.body[:160],
            )
        else:
            label = "Novo recado" if post.kind == "note" else "Novo registro no Diário"
            await ntfy_service.notify(
                title=f"{label} ({post.author_display_name})",
                message=post.body[:160],
            )
    return post


@router.delete("/posts/{post_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_post(
    post_id: str,
    current_user: CurrentUserDep,
    conn: DbDep,
    ws_manager: WsManagerDep,
) -> Response:
    was_in_widget = (
        conn.execute("SELECT 1 FROM widget_state WHERE post_id = ?", (post_id,)).fetchone()
        is not None
    )
    posts_service.delete_post(conn, post_id=post_id, current_user=current_user)
    if was_in_widget:
        await ws_manager.broadcast(
            event="widget.updated",
            payload={"slot": "latest_any", "post_id": None, "updated_at": None},
        )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/posts/{post_id}/reactions",
    response_model=list[PostReactionSummary],
)
async def toggle_post_reaction(
    post_id: str,
    payload: PostReactionToggleRequest,
    current_user: CurrentUserDep,
    conn: DbDep,
    ws_manager: WsManagerDep,
) -> list[PostReactionSummary]:
    reactions = posts_service.toggle_reaction(
        conn,
        post_id=post_id,
        kind=payload.kind,
        current_user=current_user,
    )
    await ws_manager.broadcast(
        event="post.updated",
        payload={"post_id": post_id},
    )
    return reactions


@router.post(
    "/posts/{post_id}/pin-widget",
    response_model=WidgetLatestResponse,
)
async def pin_post_to_widget(
    post_id: str,
    current_user: CurrentUserDep,
    conn: DbDep,
    ws_manager: WsManagerDep,
    push_service: PushServiceDep,
) -> WidgetLatestResponse:
    widget = posts_service.pin_post_to_widget(
        conn,
        post_id=post_id,
        current_user=current_user,
    )
    if widget.post is not None and widget.updated_at is not None:
        await ws_manager.broadcast(
            event="widget.updated",
            payload={
                "slot": "latest_any",
                "post_id": widget.post.id,
                "updated_at": widget.updated_at,
            },
        )
        await push_service.notify_partner_widget_update(
            conn,
            author_role=current_user["role"],
            payload=WidgetPushPayload(
                slot="latest_any",
                post_id=widget.post.id,
                updated_at=widget.updated_at,
            ),
        )
    return widget


@router.delete(
    "/widget/pin",
    response_model=WidgetLatestResponse,
)
async def unpin_widget(
    _current_user: CurrentUserDep,
    conn: DbDep,
    ws_manager: WsManagerDep,
) -> WidgetLatestResponse:
    widget = posts_service.unpin_widget(conn)
    await ws_manager.broadcast(
        event="widget.updated",
        payload={"slot": "latest_any", "post_id": None, "updated_at": None},
    )
    return widget


@router.post(
    "/posts/{post_id}/comments",
    response_model=PostCommentResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_comment(
    post_id: str,
    payload: PostCommentCreateRequest,
    current_user: CurrentUserDep,
    conn: DbDep,
) -> PostCommentResponse:
    return posts_service.create_comment(
        conn,
        post_id=post_id,
        payload=payload,
        current_user=current_user,
    )


@router.delete(
    "/posts/{post_id}/comments/{comment_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_comment(
    post_id: str,
    comment_id: str,
    current_user: CurrentUserDep,
    conn: DbDep,
) -> Response:
    posts_service.delete_comment(
        conn,
        post_id=post_id,
        comment_id=comment_id,
        current_user=current_user,
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/widget/latest", response_model=WidgetLatestResponse)
def widget_latest(
    _current_user: CurrentUserDep,
    conn: DbDep,
    slot: WidgetSlot = "latest_any",
) -> WidgetLatestResponse:
    return posts_service.get_widget_latest(conn, slot=slot)


@router.post(
    "/devices/push-token",
    response_model=PushTokenResponse,
    status_code=status.HTTP_201_CREATED,
)
def register_push_token(
    payload: PushTokenCreateRequest,
    current_user: CurrentUserDep,
    conn: DbDep,
) -> PushTokenResponse:
    return posts_service.register_push_token(
        conn,
        payload=payload,
        current_user=current_user,
    )


@router.delete(
    "/devices/push-token/{token_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_push_token(
    token_id: str,
    current_user: CurrentUserDep,
    conn: DbDep,
) -> Response:
    posts_service.delete_push_token(
        conn,
        token_id=token_id,
        current_user=current_user,
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)
