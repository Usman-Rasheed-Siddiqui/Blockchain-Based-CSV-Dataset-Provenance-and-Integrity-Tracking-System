"""
Tell dataset owners when something happens that concerns them:
  - someone registers a new VERSION of their dataset
  - the original (v1) that their version is based on is revoked, or brought back

Who is told: the owner of the dataset the version is based on, and the owner of
v1 (the root of the family) if that is someone else. Nobody is told about
their own versions. Each person gets an in-app alert (Alert row) and an email.
An email problem never breaks a registration. Emails go out in the background.
"""

import logging
import threading

from django.conf import settings
from django.db import connection, transaction
from django.utils import timezone

from . import mailing, similarity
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
    _deliver(
        alert,
        mailing.Mail(
            subject=f"New version of your dataset \"{original.name}\"",
            heading="A new version of your dataset",
            paragraphs=[
                f"Hello {owner.full_name or 'researcher'},",
                f"{display_name(registrant)} registered a new version that is based on your dataset.",
            ],
            facts=[
                ("Your dataset", original.name),
                ("New version", new_dataset.name),
                ("Registered by", display_name(registrant)),
                ("Rows in common", f"{float(pct):g}%"),
            ],
            button=("See it on your profile", f"{settings.FRONTEND_URL}/profile"),
            note="You can also find it in your notifications.",
        ),
        owner.email,
    )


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
    facts = [("Original", original.name), ("Your version", version.name)]
    if revoked:
        subject = f"The original of your dataset \"{version.name}\" was revoked"
        heading = "The original was revoked"
        what = f"The owner has revoked \"{original.name}\", the original that your version is based on."
        if original.revoke_reason:
            facts.append(("Reason", original.revoke_reason))
    else:
        subject = f"The original of your dataset \"{version.name}\" is active again"
        heading = "The original is active again"
        what = f"The owner has reinstated \"{original.name}\", the original that your version is based on."
    _deliver(
        alert,
        mailing.Mail(
            subject=subject,
            heading=heading,
            paragraphs=[f"Hello {owner.full_name or 'researcher'},", what, "Your own dataset is not affected."],
            facts=facts,
            button=("See it on your profile", f"{settings.FRONTEND_URL}/profile"),
            note="You can also find it in your notifications.",
        ),
        owner.email,
    )


def _deliver(alert, mail: mailing.Mail, to: str) -> None:
    """Email an alert. In the background (after the database save is final) unless told otherwise."""
    if settings.EMAIL_IN_BACKGROUND:
        transaction.on_commit(lambda: threading.Thread(target=_send, args=(alert.id, mail, to), daemon=True).start())
    else:
        _send(alert.id, mail, to)


def _send(alert_id, mail: mailing.Mail, to: str) -> None:
    try:
        mailing.build(mail, to).send()
        Alert.objects.filter(id=alert_id).update(emailed_at=timezone.now())
    except Exception:
        logger.exception("Could not email alert %s", alert_id)
    finally:
        if threading.current_thread() is not threading.main_thread():
            connection.close()  # a background thread has its own database connection
