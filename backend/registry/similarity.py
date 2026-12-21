"""
"Is this file mostly the same as a dataset we already have?"

Overlap = (unique rows the two files share) / (unique rows of the SMALLER file).
Counting against the smaller file catches both cases: someone who adds rows to
your dataset, and someone who removes rows from it.

Files with fewer than SIMILARITY_MIN_ROWS unique rows are too small to compare
fairly, so they are never treated as a match.
"""

from collections import Counter

from django.conf import settings
from django.db.models import Count

from .models import Dataset, RowHash

CHUNK = 5000  # how many fingerprints to look up per database query


def _chunks(items, size=CHUNK):
    for i in range(0, len(items), size):
        yield items[i : i + size]


def shared_rows(hashes, dataset_ids=None) -> Counter:
    """{dataset_id: how many of these row fingerprints that dataset also has}"""
    shared = Counter()
    for chunk in _chunks(hashes):
        rows = RowHash.objects.filter(row_hash__in=chunk)
        if dataset_ids is not None:
            rows = rows.filter(dataset_id__in=dataset_ids)
        for item in rows.values("dataset_id").annotate(c=Count("id")):
            shared[item["dataset_id"]] += item["c"]
    return shared


def unique_row_counts(dataset_ids) -> dict:
    items = RowHash.objects.filter(dataset_id__in=dataset_ids).values("dataset_id").annotate(c=Count("id"))
    return {item["dataset_id"]: item["c"] for item in items}


def percent(shared: int, mine: int, theirs: int) -> float:
    smaller = min(mine, theirs)
    return round(100 * shared / smaller, 2) if smaller else 0.0


def is_comparable(mine: int, theirs: int) -> bool:
    return min(mine, theirs) >= settings.SIMILARITY_MIN_ROWS


def overlap_with(hashes, dataset) -> dict:
    """How much of this file is the same as one particular dataset."""
    mine = len(hashes)
    theirs = unique_row_counts([dataset.id]).get(dataset.id, 0)
    shared = shared_rows(hashes, [dataset.id]).get(dataset.id, 0)
    return {
        "shared": shared,
        "percent": percent(shared, mine, theirs),
        "comparable": is_comparable(mine, theirs),
    }


def closest_member(hashes, members, user_id):
    """
    Which member of a version family is this file closest to?
    Highest overlap wins; on a tie, the researcher's own version, then the newest.
    Returns (dataset, overlap) where overlap is shaped like overlap_with().
    """
    ids = [m.id for m in members]
    mine = len(hashes)
    shared = shared_rows(hashes, ids)
    sizes = unique_row_counts(ids)

    def score(m):
        theirs = sizes.get(m.id, 0)
        comparable = is_comparable(mine, theirs)
        pct = percent(shared.get(m.id, 0), mine, theirs) if comparable else -1
        return (pct, m.owner_id == user_id, m.registered_at, m.id)

    best = max(members, key=score)
    theirs = sizes.get(best.id, 0)
    count = shared.get(best.id, 0)
    return best, {
        "shared": count,
        "percent": percent(count, mine, theirs),
        "comparable": is_comparable(mine, theirs),
    }


def is_version_sized(overlap: dict) -> bool:
    return overlap["comparable"] and overlap["percent"] >= settings.SIMILARITY_THRESHOLD_PERCENT


def best_match(hashes):
    """The existing dataset this file overlaps most (at or above the threshold), or None."""
    mine = len(hashes)
    if mine < settings.SIMILARITY_MIN_ROWS:
        return None
    shared = shared_rows(hashes)
    if not shared:
        return None
    sizes = unique_row_counts(list(shared))
    best = None
    for dataset_id, count in shared.items():
        theirs = sizes.get(dataset_id, 0)
        if not is_comparable(mine, theirs):
            continue
        pct = percent(count, mine, theirs)
        if pct >= settings.SIMILARITY_THRESHOLD_PERCENT and (best is None or pct > best["percent"]):
            best = {"dataset_id": dataset_id, "shared": count, "percent": pct}
    if best is None:
        return None
    best["dataset"] = Dataset.objects.select_related("owner").get(pk=best["dataset_id"])
    return best


# ---------- version families ----------


def family_root(dataset):
    """Follow 'based on' links back to the very first version (v1)."""
    current, seen = dataset, set()
    while current.parent_id and current.id not in seen:
        seen.add(current.id)
        current = current.parent
    return current


def family_members(root):
    """The root and every version that comes from it, in the order registered."""
    members, frontier = {root.id: root}, [root.id]
    while frontier:
        children = Dataset.objects.filter(parent_id__in=frontier).select_related("owner")
        frontier = []
        for child in children:
            if child.id not in members:
                members[child.id] = child
                frontier.append(child.id)
    return sorted(members.values(), key=lambda d: (d.registered_at, d.id))
