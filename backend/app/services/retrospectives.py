from __future__ import annotations

import calendar
import sqlite3
from collections import defaultdict
from datetime import date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from app.errors import AppError
from app.repositories import retrospectives as retro_repo
from app.schemas.retrospectives import (
    CollectionRetrospective,
    DateRangeResponse,
    RetrospectiveItemSummary,
    RetrospectiveMilestoneSummary,
    RetrospectivePeriod,
    RetrospectivePhotoSummary,
    RetrospectiveResponse,
    RetrospectiveSummary,
    RetrospectiveTimelineWeek,
)

SAO_PAULO_TZ = ZoneInfo("America/Sao_Paulo")


def _parse_iso_date(value: str, field_name: str) -> date:
    try:
        return date.fromisoformat(value)
    except ValueError as exc:
        raise AppError(
            status_code=422,
            code="INVALID_DATE",
            message=f"Parâmetro '{field_name}' deve estar no formato YYYY-MM-DD.",
        ) from exc


def resolve_period_range(
    *,
    period: RetrospectivePeriod,
    start: str | None,
    end: str | None,
    ref_date: str | None,
) -> tuple[str, str]:
    if period == "custom":
        if not start or not end:
            raise AppError(
                status_code=422,
                code="MISSING_CUSTOM_RANGE",
                message=(
                    "Período 'custom' exige os parâmetros 'start' (ou 'from') e 'end' (ou 'to')."
                ),
            )
        start_dt = _parse_iso_date(start, "start")
        end_dt = _parse_iso_date(end, "end")
        if start_dt > end_dt:
            raise AppError(
                status_code=400,
                code="INVALID_DATE_RANGE",
                message="Data inicial não pode ser posterior à data final.",
            )
        return start_dt.isoformat(), end_dt.isoformat()

    anchor = (
        _parse_iso_date(ref_date, "ref_date")
        if ref_date is not None
        else datetime.now(SAO_PAULO_TZ).date()
    )

    if period == "weekly":
        monday = anchor - timedelta(days=anchor.weekday())
        sunday = monday + timedelta(days=6)
        return monday.isoformat(), sunday.isoformat()

    if period == "monthly":
        last_day = calendar.monthrange(anchor.year, anchor.month)[1]
        return date(anchor.year, anchor.month, 1).isoformat(), date(
            anchor.year, anchor.month, last_day
        ).isoformat()

    if period == "semiannual":
        if anchor.month <= 6:
            return date(anchor.year, 1, 1).isoformat(), date(anchor.year, 6, 30).isoformat()
        return date(anchor.year, 7, 1).isoformat(), date(anchor.year, 12, 31).isoformat()

    # annual
    return date(anchor.year, 1, 1).isoformat(), date(anchor.year, 12, 31).isoformat()


def _to_item_summary(row: dict[str, Any]) -> RetrospectiveItemSummary:
    return RetrospectiveItemSummary(
        id=row["id"],
        collection_id=row["collection_id"],
        collection_name=row["collection_name"],
        collection_kind=row["collection_kind"],
        title=row["title"],
        subtitle=row["subtitle"],
        rating_a=row["rating_a"],
        rating_b=row["rating_b"],
        rating_avg=row["rating_avg"],
        rating_diff=row["rating_diff"],
        consumed_at=row["effective_date"],
    )


def generate_retrospective(
    conn: sqlite3.Connection,
    *,
    period: RetrospectivePeriod,
    start: str | None,
    end: str | None,
    ref_date: str | None,
    collection_id: str | None,
    top_n: int,
) -> RetrospectiveResponse:
    start_date, end_date = resolve_period_range(
        period=period,
        start=start,
        end=end,
        ref_date=ref_date,
    )

    completed_rows = retro_repo.get_completed_items_in_range(
        conn,
        start_date=start_date,
        end_date=end_date,
        collection_id=collection_id,
    )
    posts_counts = retro_repo.get_posts_counts_in_range(
        conn,
        start_date=start_date,
        end_date=end_date,
    )
    capsules_counts = retro_repo.get_capsules_counts_in_range(
        conn,
        start_date=start_date,
        end_date=end_date,
    )
    photo_rows, all_photo_dates = retro_repo.get_photos_in_range(
        conn,
        start_date=start_date,
        end_date=end_date,
        limit=12,
    )
    milestone_rows = retro_repo.get_milestones_in_range(
        conn,
        start_date=start_date,
        end_date=end_date,
    )
    post_dates = retro_repo.get_post_dates_in_range(
        conn,
        start_date=start_date,
        end_date=end_date,
    )

    items = [_to_item_summary(r) for r in completed_rows]
    rated_scores = [i.rating_avg for i in items if i.rating_avg is not None]
    avg_rating_couple = round(sum(rated_scores) / len(rated_scores), 2) if rated_scores else None
    rated_items = [i for i in items if i.rating_avg is not None]

    top_rated = rated_items[:top_n]
    divergent_items = [i for i in items if i.rating_diff is not None]
    divergent_items.sort(
        key=lambda i: (-(i.rating_diff or 0.0), -(i.rating_avg or 0.0), i.title.lower())
    )
    biggest_divergences = divergent_items[:top_n]

    grouped: dict[str, list[RetrospectiveItemSummary]] = defaultdict(list)
    for item in items:
        grouped[item.collection_id].append(item)

    by_collection: list[CollectionRetrospective] = []
    for col_id, col_items in grouped.items():
        first = col_items[0]
        col_rated = [i for i in col_items if i.rating_avg is not None]
        col_avg = (
            round(
                sum(i.rating_avg for i in col_rated if i.rating_avg is not None) / len(col_rated),
                2,
            )
            if col_rated
            else None
        )
        by_collection.append(
            CollectionRetrospective(
                collection_id=col_id,
                collection_name=first.collection_name,
                kind=first.collection_kind,
                completed_count=len(col_items),
                avg_rating=col_avg,
                top_items=col_items[:top_n],
            )
        )
    by_collection.sort(key=lambda c: (-c.completed_count, c.collection_name.lower()))

    photos_summary = [
        RetrospectivePhotoSummary(
            id=r["id"],
            upload_id=r["upload_id"],
            url=f"/api/v1/uploads/{r['upload_id']}",
            thumb_url=f"/api/v1/uploads/{r['upload_id']}?thumb=true",
            caption=r["caption"],
            taken_date=r["taken_date"],
            place_name=r["place_name"],
        )
        for r in photo_rows
    ]

    milestones_summary = [
        RetrospectiveMilestoneSummary(
            id=r["id"],
            title=r["title"],
            event_date=r["event_date"],
            kind=r["kind"],
            description=r["description"],
        )
        for r in milestone_rows
    ]

    # Mini linha do tempo agrupada por semana (segunda a domingo) dentro do período
    start_dt_obj = date.fromisoformat(start_date)
    end_dt_obj = date.fromisoformat(end_date)
    week_buckets: dict[str, dict[str, Any]] = {}

    def _bucket_for(iso_day: str) -> dict[str, Any] | None:
        try:
            d = date.fromisoformat(iso_day[:10])
        except ValueError:
            return None
        if d < start_dt_obj or d > end_dt_obj:
            return None
        w_start = max(start_dt_obj, d - timedelta(days=d.weekday()))
        w_end = min(end_dt_obj, w_start + timedelta(days=6))
        key = w_start.isoformat()
        if key not in week_buckets:
            week_buckets[key] = {
                "week_start": w_start.isoformat(),
                "week_end": w_end.isoformat(),
                "posts_count": 0,
                "photos_count": 0,
                "items_count": 0,
                "milestones_count": 0,
            }
        return week_buckets[key]

    for dt_str in post_dates:
        b = _bucket_for(dt_str)
        if b is not None:
            b["posts_count"] += 1
    for dt_str in all_photo_dates:
        b = _bucket_for(dt_str)
        if b is not None:
            b["photos_count"] += 1
    for it in items:
        if it.consumed_at:
            b = _bucket_for(it.consumed_at)
            if b is not None:
                b["items_count"] += 1
    for ms in milestones_summary:
        # Para anuais recorrentes, mapeia para o ano do início do período se fora do range exato
        ms_day = ms.event_date[:10]
        b = _bucket_for(ms_day)
        if b is None and ms.kind == "recurring_annual":
            for yr in {start_dt_obj.year, end_dt_obj.year}:
                candidate = f"{yr}-{ms_day[5:10]}"
                b = _bucket_for(candidate)
                if b is not None:
                    break
        if b is not None:
            b["milestones_count"] += 1

    timeline = [
        RetrospectiveTimelineWeek(**week_buckets[k])
        for k in sorted(week_buckets.keys(), reverse=True)
    ]

    total_photos = max(posts_counts["photos_shared"], len(all_photo_dates))

    return RetrospectiveResponse(
        period=period,
        range=DateRangeResponse(start=start_date, end=end_date),
        summary=RetrospectiveSummary(
            items_completed=len(items),
            posts_diary=posts_counts["posts_diary"],
            notes_sent=posts_counts["notes_sent"],
            photos_shared=total_photos,
            capsules_created=capsules_counts["capsules_created"],
            capsules_opened=capsules_counts["capsules_opened"],
            avg_rating_couple=avg_rating_couple,
        ),
        top_rated=top_rated,
        biggest_divergences=biggest_divergences,
        by_collection=by_collection,
        photos=photos_summary,
        milestones=milestones_summary,
        timeline=timeline,
    )
