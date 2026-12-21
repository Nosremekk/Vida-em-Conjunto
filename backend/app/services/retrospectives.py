from __future__ import annotations

import calendar
import sqlite3
from collections import defaultdict
from datetime import UTC, date, datetime, timedelta
from typing import Any

from app.errors import AppError
from app.repositories import retrospectives as retro_repo
from app.schemas.retrospectives import (
    CollectionRetrospective,
    DateRangeResponse,
    RetrospectiveItemSummary,
    RetrospectivePeriod,
    RetrospectiveResponse,
    RetrospectiveSummary,
)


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
        else datetime.now(UTC).date()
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

    return RetrospectiveResponse(
        period=period,
        range=DateRangeResponse(start=start_date, end=end_date),
        summary=RetrospectiveSummary(
            items_completed=len(items),
            posts_diary=posts_counts["posts_diary"],
            notes_sent=posts_counts["notes_sent"],
            photos_shared=posts_counts["photos_shared"],
            capsules_created=capsules_counts["capsules_created"],
            capsules_opened=capsules_counts["capsules_opened"],
            avg_rating_couple=avg_rating_couple,
        ),
        top_rated=top_rated,
        biggest_divergences=biggest_divergences,
        by_collection=by_collection,
    )
