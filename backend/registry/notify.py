"""
Tell dataset owners when something happens that concerns them:
  - someone registers a new VERSION of their dataset
  - the original (v1) that their version is based on is revoked, or brought back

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
            kind=Alert.Kind.NEW_VERSION,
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


def notify_original_status(original, revoked: bool, actor) -> None:
    """
    The original (v1) was revoked or reinstated: tell the owner of each version built on it.
    Every version is based on v1 only, so a later version being revoked concerns nobody else.
    """
    if original.parent_id:
        return
    kind = Alert.Kind.ORIGINAL_REVOKED if revoked else Alert.Kind.ORIGINAL_REINSTATED
    told = {actor.id}  # not the person who did it, and each person only once
    for version in similarity.family_members(original):
        if version.id == original.id or version.owner_id in told:
            continue
        told.add(version.owner_id)
        alert = Alert.objects.create(
            kind=kind,
            recipient=version.owner,
            original_dataset=original,
            new_dataset=version,
            shared_rows=0,
            overlap_percent=0,
        )
        _send_status_email(alert, version.owner, original, version, revoked)


def _send_status_email(alert, owner, original, version, revoked) -> None:
    if revoked:
        subject = f"The original of your dataset \"{version.name}\" was revoked"
        what = f"The owner has revoked \"{original.name}\", the original your version \"{version.name}\" is based on."
        reason = f" Reason given: {original.revoke_reason}" if original.revoke_reason else ""
    else:
        subject = f"The original of your dataset \"{version.name}\" is active again"
        what = f"The owner has reinstated \"{original.name}\", the original your version \"{version.name}\" is based on."
        reason = ""
    body = (
        f"Hello {owner.full_name or 'researcher'},\n\n{what}{reason}\n\n"
        f"Your own dataset is not affected.\n"
        f"You can see it in your notifications and on your profile:\n"
        f"{settings.FRONTEND_URL}/profile\n\nVerichain"
    )
    try:
        send_mail(subject, body, None, [owner.email])
        alert.emailed_at = timezone.now()
        alert.save(update_fields=["emailed_at"])
    except Exception:
        logger.exception("Could not email alert %s", alert.id)
