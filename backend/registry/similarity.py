"""
"Is this file mostly the same as a dataset we already have?"

Overlap = (unique rows the two files share) / (unique rows of the SMALLER file).
Counting against the smaller file catches both cases: someone who adds rows to
your dataset, and someone who removes rows from it.

Files with fewer than SIMILARITY_MIN_ROWS unique rows are too small to compare
fairly, so they are never treated as a match.

A version family is compared by its ORIGINAL (v1) only. Later versions are never
used as a yardstick, so a family cannot slowly drift away from v1 and end up
holding an unrelated file.
"""

from collections import Counter

from django.conf import settings
from django.db.models import Count

from .models import Dataset, RowHash

CHUNK = 5000  # how many fingerprints to look up per database query


def _chunks(items, size=CHUNK):
    for i in range(0, len(items), size):
        yield items[i : i + size]


def shared_rows(hashes, dataset_ids=None, originals_only=False) -> Counter:
    """{dataset_id: how many of these row fingerprints that dataset also has}"""
    shared = Counter()
    for chunk in _chunks(hashes):
        rows = RowHash.objects.filter(row_hash__in=chunk)
        if dataset_ids is not None:
            rows = rows.filter(dataset_id__in=dataset_ids)
        if originals_only:
            rows = rows.filter(dataset__parent__isnull=True)  # v1 of each family only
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


def is_version_sized(overlap: dict) -> bool:
    return overlap["comparable"] and overlap["percent"] >= settings.SIMILARITY_THRESHOLD_PERCENT


def best_match(hashes):
    """
    The original (v1) this file overlaps most (at or above the threshold), or None.
    Only originals count, in line with the family rule above.
    """
    mine = len(hashes)
    if mine < settings.SIMILARITY_MIN_ROWS:
        return None
    shared = shared_rows(hashes, originals_only=True)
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


# ---------- what changed between two datasets ----------


def row_index_map(dataset_id) -> dict:
    """{row fingerprint: position in the file} for each unique row of a dataset."""
    rows = RowHash.objects.filter(dataset_id=dataset_id).values_list("row_hash", "row_index")
    return {bytes(h): i for h, i in rows}


def diff_rows(original: dict, version: dict) -> dict:
    """
    Compare a version with its original (both from row_index_map).
      added   : positions in the version of rows the original does not have
      removed : positions in the original of rows the version does not have
    """
    shared = len(original.keys() & version.keys())
    return {
        "shared": shared,
        "percent": percent(shared, len(version), len(original)),
        "added": sorted(i for h, i in version.items() if h not in original),
        "removed": sorted(i for h, i in original.items() if h not in version),
    }
