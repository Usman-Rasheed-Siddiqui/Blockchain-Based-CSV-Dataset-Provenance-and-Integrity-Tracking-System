"""
Tell dataset owners when someone registers a new VERSION of their dataset.

Who is told: the owner of the dataset the version is based on, and the owner of
v1 (the root of the family) if that is someone else. Nobody is told about
their own versions. Each person gets an in-app alert (Alert row) and an email.
An email problem never breaks a registration.
"""

import logging

from django.conf import settings
from django.core.mail import send_mail
from django.utils import timezone

from . import similarity
from .models import Alert

logger = logging.getLogger(__name__)


def display_name(researcher) -> str:
    # only ever a display name, never the person's email
    return researcher.full_name or "Another researcher"


def notify_new_version(new_dataset, parent, root, hashes, registrant) -> None:
    owners = {}  # researcher id -> (researcher, the dataset of theirs that this builds on)
    for original in (parent, root):
        if original.owner_id != registrant.id and original.owner_id not in owners:
            owners[original.owner_id] = (original.owner, original)
    if not owners:
        return

    ids = [original.id for _, original in owners.values()]
    shared = similarity.shared_rows(hashes, ids)
    sizes = similarity.unique_row_counts(ids)

    for owner, original in owners.values():
        count = shared.get(original.id, 0)
        pct = similarity.percent(count, len(hashes), sizes.get(original.id, 0))
        alert, _ = Alert.objects.get_or_create(
            original_dataset=original,
            new_dataset=new_dataset,
            defaults={"recipient": owner, "shared_rows": count, "overlap_percent": pct},
        )
        _send_email(alert, owner, original, new_dataset, registrant, pct)


def _send_email(alert, owner, original, new_dataset, registrant, pct) -> None:
    who = display_name(registrant)
    body = (
        f"Hello {owner.full_name or 'researcher'},\n\n"
        f"{who} registered \"{new_dataset.name}\" as a new version of your dataset "
        f"\"{original.name}\". The two files share {pct}% of their rows.\n\n"
        f"You can see it in your notifications and on your profile:\n"
        f"{settings.FRONTEND_URL}/profile\n\n"
        f"Verichain"
    )
    try:
        send_mail(f"New version of your dataset \"{original.name}\"", body, None, [owner.email])
        alert.emailed_at = timezone.now()
        alert.save(update_fields=["emailed_at"])
    except Exception:
        logger.exception("Could not email alert %s", alert.id)
