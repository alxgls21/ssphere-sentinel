"""Pieces every console list endpoint shares: search, health counts, ordering, the page envelope."""

from __future__ import annotations

from collections.abc import Callable, Collection
from datetime import datetime
from typing import NamedTuple

from django.db.models import Count, F, Q, QuerySet
from django.db.models.functions import Collate, Lower
from django.http import JsonResponse
from django.utils import timezone

from apps.console.access import Scope, Visibility
from apps.console.health import HEALTH_NAMES, HEALTH_RANKS, empty_counts
from apps.console.params import MAX_PAGE_SIZE, PAGE_PARAMS, SCOPE_PARAMS, PageRequest, QueryParams
from apps.console.serializers import iso

# What ``list_page`` reads.
LIST_PARAMS = ("q", "status", "sort", "dir", *SCOPE_PARAMS, *PAGE_PARAMS)


def apply_search(queryset: QuerySet, words: Collection[str], fields: Collection[str]) -> QuerySet:
    """Keep rows where every word is found, case-insensitively, in at least one of ``fields``.

    ``icontains`` escapes ``%`` and ``_``, so a search for ``50%`` is literal.
    """
    for word in words:
        condition = Q()
        for field in fields:
            condition |= Q(**{f"{field}__icontains": word})
        queryset = queryset.filter(condition)
    return queryset


def counts_by_severity(queryset: QuerySet) -> dict[str, int]:
    """Rows per health status (the ``severity`` annotation), in one grouped query."""
    counts = empty_counts()
    for row in queryset.order_by().values("severity").annotate(n=Count("pk")):
        counts[HEALTH_NAMES[row["severity"]]] = row["n"]
    return counts


def filter_list(
    in_scope: QuerySet,
    *,
    words: Collection[str],
    fields: Collection[str],
    status: str,
) -> tuple[QuerySet, dict[str, int], int, int]:
    """Return filtered rows, health counts, matching total and unsearched scope total.

    Count before applying the status filter so every status chip describes the
    same search. Without a search, that count also supplies the scope total.
    The returned rows stay lazy for each endpoint's ordering and pagination.
    """
    matching = apply_search(in_scope, words, fields)
    counts = counts_by_severity(matching)
    searched_total = sum(counts.values())
    scope_total = in_scope.count() if words else searched_total
    if status == "all":
        return matching, counts, searched_total, scope_total
    return matching.filter(severity=HEALTH_RANKS[status]), counts, counts[status], scope_total


class HealthList(NamedTuple):
    """What a list of monitored things with a health (servers, targets, devices) is made of."""

    visible: Callable[[Visibility, datetime, Scope | None], QuerySet]  # the rows in scope, with ``severity``
    ordering: Callable[[str, str, datetime], tuple[dict, list]]  # ``(annotations, ORDER BY)`` of a sort and a direction
    status_filters: Collection[str]
    sort_keys: Collection[str]
    default_direction: dict[str, str]
    search_fields: Collection[str]
    fields: Collection[str]
    serialize: Callable[[Visibility, list[dict], datetime, Scope | None], list[dict]]  # the items of a page's rows


class ListPage(NamedTuple):
    """The rows of one page of a list for a request's parameters, in the list's order."""

    rows: list[dict]
    page: PageRequest
    total: int
    counts: dict[str, int]
    scope_total: int
    scope: Scope | None


def list_page(
    spec: HealthList, params: QueryParams, visibility: Visibility, now: datetime, *, max_page_size: int = MAX_PAGE_SIZE
) -> ListPage:
    """What the list shows for ``params``: also the rows of its sparklines (``series/``), which must be the same."""
    scope = params.scope(visibility)
    words = params.search()
    status = params.choice("status", spec.status_filters, "all")
    sort, direction = params.sorting(spec.sort_keys, spec.default_direction, "status")
    page = PageRequest.from_params(params, maximum=max_page_size)

    in_scope = spec.visible(visibility, now, scope)
    rows, counts, total, scope_total = filter_list(in_scope, words=words, fields=spec.search_fields, status=status)
    page_rows: list[dict] = []
    if page.offset < total:
        annotations, order = spec.ordering(sort, direction, now)
        page_rows = list(rows.annotate(**annotations).order_by(*order).values(*spec.fields)[page.offset : page.offset + page.size])
    return ListPage(page_rows, page, total, counts, scope_total, scope)


def list_response(spec: HealthList, request) -> JsonResponse:
    """The answer to the ``GET`` of a list: the page ``list_page`` finds, serialized."""
    now = timezone.now()
    listed = list_page(spec, QueryParams(request, LIST_PARAMS), request.visibility, now)
    items = spec.serialize(request.visibility, listed.rows, now, listed.scope) if listed.rows else []
    return JsonResponse(
        page_envelope(now, items, listed.page, total=listed.total, counts=listed.counts, scope_total=listed.scope_total)
    )


def name_order(field: str, *, descending: bool = False):
    """Case-insensitive ordering by byte value, not by the database's locale.

    Collations differ between PostgreSQL installations (and between the
    container image and a developer's machine); ``C`` does not, so a page
    boundary falls in the same place everywhere for ASCII names (``LOWER``
    still follows the database's character classes for other alphabets).
    The price is that digits are compared as text: ``web-10`` before ``web-2``.
    """
    expression = Collate(Lower(field), "C")
    return expression.desc() if descending else expression.asc()


def page_envelope(
    now: datetime,
    items: list[dict],
    page: PageRequest,
    *,
    total: int,
    counts: dict[str, int],
    scope_total: int,
) -> dict:
    """``{generatedAt, items, page, counts, scopeTotal}``.

    ``total`` is the rows matching every filter; ``counts`` the same without
    the status filter (what each status chip would show); ``scopeTotal`` the
    rows in the requested scope, before search and status.
    """
    return {
        "generatedAt": iso(now),
        "items": items,
        "page": page.payload(total),
        "counts": counts,
        "scopeTotal": scope_total,
    }


def severity_order(direction: str):
    """By health. Rank 0 is the worst: "desc" (worst first) is ascending by rank."""
    return F("severity").desc() if direction == "asc" else F("severity").asc()


def nulls_last(field: str, direction: str):
    """By ``field`` in ``direction``, the rows without a value last either way."""
    column = F(field)
    return column.asc(nulls_last=True) if direction == "asc" else column.desc(nulls_last=True)


def age_order(field: str, direction: str):
    """By the age of a timestamp: the oldest is the largest. The rows without one are last either way."""
    return nulls_last(field, "desc" if direction == "asc" else "asc")
