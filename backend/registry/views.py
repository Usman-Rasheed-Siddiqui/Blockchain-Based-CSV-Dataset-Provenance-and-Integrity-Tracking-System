import logging
import secrets
from dataclasses import dataclass
from datetime import datetime, timezone as dt_timezone

from django.conf import settings
from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.views.decorators.csrf import ensure_csrf_cookie
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token
from rest_framework import serializers, status
from rest_framework.decorators import api_view, authentication_classes, permission_classes, throttle_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import UserRateThrottle

from . import chain, csvtools, ipfs, merkle, notify, similarity
from .auth import SESSION_KEY, ResearcherSession
from .models import Alert, Dataset, Researcher, RowHash

logger = logging.getLogger(__name__)


@api_view(["GET"])
def health(request):
    """A tiny endpoint to check that the API is running."""
    return Response({"status": "ok", "service": "verichain-api"})


def _user_json(researcher):
    return {
        "id": researcher.id,
        "email": researcher.email,
        "full_name": researcher.full_name,
        "avatar_url": researcher.avatar_url,
    }


@ensure_csrf_cookie  # also hands the browser its CSRF cookie
@api_view(["GET"])
def me(request):
    """Who is signed in? `user` is null when nobody is."""
    user = request.user if request.user and request.user.is_authenticated else None
    return Response({"user": _user_json(user) if user else None})


@api_view(["POST"])
@authentication_classes([])  # signing in needs no existing login
def google_login(request):
    """Trade a Google ID token for our own session cookie."""
    if not settings.GOOGLE_CLIENT_ID:
        return Response(
            {"detail": "Google sign-in is not configured on the server."},
            status=status.HTTP_503_SERVICE_UNAVAILABLE,
        )

    credential = request.data.get("credential")
    if not credential or not isinstance(credential, str):
        return Response(
            {"detail": "Missing Google credential."}, status=status.HTTP_400_BAD_REQUEST
        )

    try:
        # Google's library checks the signature, expiry, issuer and that the
        # token was made for OUR client id.
        info = id_token.verify_oauth2_token(
            credential,
            google_requests.Request(),
            settings.GOOGLE_CLIENT_ID,
            clock_skew_in_seconds=10,
        )
    except ValueError:
        return Response(
            {"detail": "Google sign-in could not be verified."},
            status=status.HTTP_401_UNAUTHORIZED,
        )

    if not info.get("email") or not info.get("email_verified"):
        return Response(
            {"detail": "Your Google email is not verified."},
            status=status.HTTP_401_UNAUTHORIZED,
        )

    researcher, _ = Researcher.objects.update_or_create(
        google_sub=info["sub"],
        defaults={
            "email": info["email"],
            "full_name": info.get("name", ""),
            "avatar_url": info.get("picture", ""),
            "last_login_at": timezone.now(),
        },
    )

    request.session.cycle_key()  # new session id on login (stops fixation attacks)
    request.session[SESSION_KEY] = researcher.id
    return Response({"user": _user_json(researcher)})


@api_view(["POST"])
@authentication_classes([ResearcherSession])
def logout(request):
    """Delete the session on the server and the cookie in the browser."""
    request.session.flush()
    return Response({"user": None})


# ---------------------------------------------------------------------------
# Alerts: "someone registered a near-copy of your dataset".
# Every query below is limited to request.user, so nobody can see, hide or
# delete another researcher's alerts (a wrong id simply gives 404).
# ---------------------------------------------------------------------------


def _alert_json(alert):
    return {
        "id": alert.id,
        "kind": alert.kind,
        "created_at": alert.created_at,
        "is_read": alert.is_read,
        "in_sidebar": alert.in_sidebar,
        "shared_rows": alert.shared_rows,
        "overlap_percent": float(alert.overlap_percent),
        "original_dataset": {
            "id": alert.original_dataset_id,
            "name": alert.original_dataset.name,
        },
        "new_dataset": {
            "id": alert.new_dataset_id,
            "name": alert.new_dataset.name,
            # only a display name, never the other person's email
            "owner_name": alert.new_dataset.owner.full_name or "Another researcher",
            "registered_at": alert.new_dataset.registered_at,
        },
    }


def _my_alerts(request):
    return Alert.objects.filter(recipient=request.user).select_related(
        "original_dataset", "new_dataset__owner"
    )


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def alerts_list(request):
    """?scope=sidebar -> only alerts still shown in the side panel; default: all."""
    alerts = _my_alerts(request)
    if request.query_params.get("scope") == "sidebar":
        alerts = alerts.filter(in_sidebar=True)
    unread = _my_alerts(request).filter(in_sidebar=True, is_read=False).count()
    return Response(
        {
            "alerts": [_alert_json(a) for a in alerts.order_by("-created_at")[:100]],
            "unread": unread,
        }
    )


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def alerts_mark_read(request):
    """Mark every alert as read (done when the side panel is opened)."""
    _my_alerts(request).filter(is_read=False).update(is_read=True)
    return Response({"unread": 0})


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def alert_hide(request, pk):
    """Remove from the side panel only. The alert stays on the profile page."""
    alert = get_object_or_404(_my_alerts(request), pk=pk)
    alert.in_sidebar = False
    alert.is_read = True
    alert.save(update_fields=["in_sidebar", "is_read"])
    return Response({"ok": True})


@api_view(["DELETE"])
@permission_classes([IsAuthenticated])
def alert_delete(request, pk):
    """Delete for good: the row is removed from the database."""
    alert = get_object_or_404(_my_alerts(request), pk=pk)
    alert.delete()
    return Response(status=status.HTTP_204_NO_CONTENT)


# ---------------------------------------------------------------------------
# Profile
# ---------------------------------------------------------------------------


def _dataset_json(d):
    return {
        "id": d.id,
        "name": d.name,
        "description": d.description,
        "file_hash": d.file_hash,
        "row_count": d.row_count,
        "status": d.status,
        "revoked_at": d.revoked_at,
        "revoke_reason": d.revoke_reason,
        "registered_at": d.registered_at,
        "parent_id": d.parent_id,
        "rows_public": d.rows_public,
        "manifest_cid": d.manifest_cid,
        "tx_hash": d.tx_hash,
        "block_number": d.block_number,
    }


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def my_datasets(request):
    datasets = Dataset.objects.filter(owner=request.user).order_by("-registered_at")
    return Response({"datasets": [_dataset_json(d) for d in datasets[:200]]})


# ---------------------------------------------------------------------------
# Register a dataset
#
# The researcher uploads the CSV. We fingerprint it (and every row), check the
# 70% rule, write the fingerprint to the blockchain, save the row fingerprints,
# and throw the file away. The CSV itself is never stored.
# ---------------------------------------------------------------------------

HASH_PATTERN = r"^0x[0-9a-fA-F]{64}$"


class UploadSerializer(serializers.Serializer):
    file = serializers.FileField(
        error_messages={
            "required": "Please choose a CSV file.",
            "empty": "The file is empty.",
            "invalid": "Please choose a CSV file.",
        }
    )
    # "this file is a new version of that dataset" (the dataset's file hash)
    parent_hash = serializers.RegexField(
        HASH_PATTERN,
        required=False,
        allow_null=True,
        allow_blank=True,
        error_messages={"invalid": "That is not a valid dataset hash."},
    )


class RegisterSerializer(UploadSerializer):
    name = serializers.CharField(
        max_length=chain.MAX_NAME,
        error_messages={"blank": "Please give the dataset a name.", "required": "Please give the dataset a name."},
    )
    description = serializers.CharField(max_length=chain.MAX_DESCRIPTION, required=False, allow_blank=True, default="")
    # "Allow others to see which rows changed": publish a salted fingerprint of every row
    rows_public = serializers.BooleanField(required=False, default=False)


class RegisterThrottle(UserRateThrottle):
    """Registering costs the server a transaction, so one person cannot spam it."""

    scope = "register"


class CheckThrottle(UserRateThrottle):
    """Checking a file costs CPU time, so it is limited too (but more generously)."""

    scope = "check"


class Refusal(Exception):
    """A request we turn down, with a message the user can read."""

    def __init__(self, detail, http=status.HTTP_400_BAD_REQUEST, **extra):
        super().__init__(detail)
        self.http = http
        self.body = {"detail": detail, **extra}

    def response(self):
        return Response(self.body, status=self.http)


@dataclass
class Plan:
    """What should happen to this file.
    new              -> register as an independent dataset
    version          -> register as a version of `parent`
    version_required -> refused: it is mostly the same as `match`, so it must be a version of it
    duplicate        -> refused: this exact file is already registered (`existing`)
    """

    kind: str
    parent: Dataset | None = None  # what the file is based on: always the original (v1)
    overlap: dict | None = None
    match: dict | None = None
    existing: Dataset | None = None
    root: Dataset | None = None  # v1 of the family involved
    numbers: dict | None = None  # {dataset id: version number} for that family
    total: int = 0  # how many versions the family has now


def _first_error(errors):
    field, messages = next(iter(errors.items()))
    return str(messages[0] if isinstance(messages, list) else messages)


def _dataset_summary(dataset, user, percent=None, version=None):
    summary = {
        "file_hash": dataset.file_hash,
        "name": dataset.name,
        "owner_name": notify.display_name(dataset.owner),
        "mine": dataset.owner_id == user.id,
        "registered_at": dataset.registered_at,
    }
    if percent is not None:
        summary["percent"] = percent
    if version is not None:
        summary["version"] = version
    return summary


def _family(dataset):
    """(root, members in order registered, {dataset id: version number})"""
    root = similarity.family_root(dataset)
    members = similarity.family_members(root)
    return root, members, {m.id: n for n, m in enumerate(members, start=1)}


def _may_see_changes(me, root, version):
    """
    Who may see which rows a version changed, compared with v1 (`me` is None for visitors):
      - the owner of v1: always, for every version
      - anyone else: only if v1 was registered with "allow others to see which rows changed",
        and then the version's own owner, or everybody if that version allowed it too
    """
    if me and root.owner_id == me.id:
        return True
    if not root.rows_public:
        return False
    return bool(version.rows_public or (me and version.owner_id == me.id))


def _make_plan(user, analysis, parent_hash) -> Plan:
    """
    Two ways in:
      - no parent_hash  -> "register a NEW dataset". Allowed only if the file is not
                           mostly the same as an existing original (v1).
      - parent_hash     -> "register a VERSION". The researcher gives the hash of the
                           original (v1) (any version's hash leads to the same family).

    A version is compared with v1 ONLY, and is based on v1. Later versions are never a
    yardstick, so a family cannot drift step by step into an unrelated file.
    """
    existing = Dataset.objects.select_related("owner").filter(
        file_hash=analysis.file_hash, chain_id=settings.CHAIN_ID
    ).first()
    if existing:
        return Plan("duplicate", existing=existing)

    threshold = settings.SIMILARITY_THRESHOLD_PERCENT
    floor = settings.VERSION_MIN_PERCENT
    parent = overlap = root = numbers = members = None
    unfit = None  # why the file cannot be a version of this family (raised after the match check below)
    if parent_hash:
        chosen = Dataset.objects.select_related("owner").filter(
            file_hash=parent_hash, chain_id=settings.CHAIN_ID
        ).first()
        if chosen is None:
            raise Refusal(
                "We could not find a dataset with that hash. Paste the file hash of the original (first) version."
            )
        root, members, numbers = _family(chosen)
        parent = root
        overlap = similarity.overlap_with(analysis.hashes, root)
        # The owner of v1 may add versions with just the `floor`% in common with v1.
        # Anyone else is building on another person's dataset, so the file has to be
        # close to it (`threshold`%), every time.
        if root.owner_id == user.id:
            if overlap["percent"] < floor:
                unfit = Refusal(
                    f"This file shares only {overlap['percent']}% of its rows with the original (v1) of this dataset. "
                    f"A version has to share at least {floor}% with the original. "
                    "If it is a different dataset, register it as a new dataset instead.",
                    code="not_related",
                )
        elif not similarity.is_version_sized(overlap):
            unfit = Refusal(
                f"A version of someone else's dataset must share at least {threshold}% of its rows with the "
                f"original (v1), but this file shares {overlap['percent']}%. "
                "If it is a different dataset, register it as a new dataset instead.",
                code="not_related",
            )

    # Is it mostly the same as some original? Then it has to be a version of THAT family.
    match = similarity.best_match(analysis.hashes)
    if match and (root is None or match["dataset"].id != root.id):
        match_root, _, match_numbers = _family(match["dataset"])
        return Plan(
            "version_required",
            match=match,
            root=match_root,
            numbers=match_numbers,
            total=len(match_numbers),
        )

    if unfit:
        raise unfit
    if parent:
        return Plan("version", parent=parent, overlap=overlap, root=root, numbers=numbers, total=len(members))
    return Plan("new")


def _prepare(request, serializer_class):
    form = serializer_class(data=request.data)
    if not form.is_valid():
        raise Refusal(_first_error(form.errors))
    data = form.validated_data
    salt = secrets.token_bytes(16) if data.get("rows_public") else None  # a new random salt per dataset
    try:
        csvtools.check_size(data["file"].size)
        analysis = csvtools.analyze(data["file"].read(), salt)
    except csvtools.CsvError as e:
        raise Refusal(str(e)) from None
    plan = _make_plan(request.user, analysis, (data.get("parent_hash") or "").lower())
    return data, analysis, plan


def _blocked(plan, user):
    """The 409 answer for a file that cannot be registered as it is."""
    if plan.kind == "duplicate":
        return Refusal(
            "This exact file is already registered.",
            status.HTTP_409_CONFLICT,
            code="duplicate",
            existing=_dataset_summary(plan.existing, user),
        ).response()
    m = plan.match
    owner = "you" if m["dataset"].owner_id == user.id else notify.display_name(m["dataset"].owner)
    return Refusal(
        f"This file shares {m['percent']}% of its rows with \"{m['dataset'].name}\" by {owner}. "
        "It has to be registered as a new version of it.",
        status.HTTP_409_CONFLICT,
        code="version_required",
        match=_dataset_summary(m["dataset"], user, m["percent"], plan.numbers[m["dataset"].id]),
        original=_dataset_summary(plan.root, user, version=1),
    ).response()


@api_view(["POST"])
@permission_classes([IsAuthenticated])
@throttle_classes([CheckThrottle])
def check_dataset(request):
    """Look at a file BEFORE registering it: what would happen? Nothing is saved."""
    try:
        data, analysis, plan = _prepare(request, UploadSerializer)
    except Refusal as r:
        return r.response()

    body = {
        "file_hash": analysis.file_hash,
        "row_count": analysis.row_count,
        "unique_rows": analysis.unique_rows,
        "status": plan.kind,
        "can_register": plan.kind in ("new", "version"),
    }
    if plan.kind == "duplicate":
        body["existing"] = _dataset_summary(plan.existing, request.user)
    elif plan.kind == "version_required":
        match = plan.match["dataset"]
        body["match"] = _dataset_summary(match, request.user, plan.match["percent"], plan.numbers[match.id])
        body["original"] = _dataset_summary(plan.root, request.user, version=1)  # v1 of the matching family
    elif plan.kind == "version":
        body["parent"] = _dataset_summary(
            plan.parent, request.user, plan.overlap["percent"], plan.numbers[plan.parent.id]
        )
        body["original"] = _dataset_summary(plan.root, request.user, version=1)
        body["next_version"] = plan.total + 1  # the number this file will get
        # v1's choice rules the whole family: if v1 said no, a version cannot say yes
        body["rows_public_allowed"] = plan.root.rows_public
    return Response(body)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
@throttle_classes([RegisterThrottle])
def register_dataset(request):
    """Register the uploaded CSV's fingerprint on the blockchain, under the signed-in researcher."""
    try:
        data, analysis, plan = _prepare(request, RegisterSerializer)
    except Refusal as r:
        return r.response()
    if plan.kind in ("duplicate", "version_required"):
        return _blocked(plan, request.user)
    parent = plan.parent

    # "Which rows changed" compares a version with v1, so it needs v1's permission. A version
    # cannot publish its row list when the owner of v1 did not allow it for v1.
    if parent and analysis.public_rows and not plan.root.rows_public:
        return Refusal(
            "The owner of the original (v1) has not allowed others to see which rows changed, "
            "so it cannot be turned on for a version.",
            code="rows_not_allowed",
        ).response()

    # With the public row list, the chain also keeps one Merkle root of that list, so
    # nobody (including us) can quietly change the published list later.
    root = "0x" + merkle.merkle_root(analysis.public_leaves).hex() if analysis.public_rows else chain.ZERO_HASH

    # The public information sheet (manifest) goes to IPFS FIRST: the chain can only be told
    # its address while registering. If IPFS fails we stop here, so nothing is half-registered.
    manifest_cid = ""
    if ipfs.enabled():
        try:
            manifest_cid = ipfs.pin_manifest(
                ipfs.build_manifest(
                    file_hash=analysis.file_hash,
                    name=data["name"],
                    description=data["description"],
                    row_count=analysis.row_count,
                    parent_hash=parent.file_hash if parent else None,
                    merkle_root=root if analysis.public_rows else None,
                    salt="0x" + analysis.salt.hex() if analysis.public_rows else None,
                    public_hashes=analysis.public_leaves if analysis.public_rows else None,
                )
            )
        except ipfs.IpfsError as e:
            logger.error("IPFS upload failed for %s: %s", analysis.file_hash, e)
            return Response({"detail": str(e)}, status=status.HTTP_503_SERVICE_UNAVAILABLE)

    try:
        receipt = chain.register_dataset(
            analysis.file_hash,
            data["name"],
            data["description"],
            parent_hash=parent.file_hash if parent else chain.ZERO_HASH,
            merkle_root=root,
            row_count=analysis.row_count,
            manifest_uri=ipfs.uri(manifest_cid) if manifest_cid else "",
        )
    except chain.ChainError as e:
        if e.code == "exists":
            # someone registered the same file a moment ago (it is on the chain, not yet in our list)
            return Refusal("This exact file is already registered.", status.HTTP_409_CONFLICT, code="duplicate").response()
        http = status.HTTP_503_SERVICE_UNAVAILABLE if e.code == "unavailable" else status.HTTP_400_BAD_REQUEST
        return Response({"detail": str(e)}, status=http)

    try:
        with transaction.atomic():
            dataset = Dataset.objects.create(
                file_hash=analysis.file_hash,
                name=data["name"],
                description=data["description"],
                owner=request.user,
                parent=parent,
                similar_to=parent,
                similarity_percent=plan.overlap["percent"] if parent and plan.overlap["comparable"] else None,
                row_count=analysis.row_count,
                rows_public=bool(analysis.public_rows),
                public_salt="0x" + analysis.salt.hex() if analysis.public_rows else "",
                merkle_root=root if analysis.public_rows else "",
                manifest_cid=manifest_cid,
                tx_hash=receipt["tx_hash"],
                block_number=receipt["block_number"],
                chain_id=receipt["chain_id"],
                contract_address=receipt["contract_address"],
                registered_at=datetime.fromtimestamp(receipt["registered_at"], tz=dt_timezone.utc),
            )
            public = dict(analysis.public_rows or [])
            RowHash.objects.bulk_create(
                [RowHash(dataset=dataset, row_index=i, row_hash=h, public_hash=public.get(i)) for i, h in analysis.rows],
                batch_size=5000,
            )
    except Exception:
        # The chain has it but our database does not. Log everything needed to repair it.
        logger.exception("Registered on chain but could not save: %s tx=%s", analysis.file_hash, receipt["tx_hash"])
        return Response(
            {"detail": "It was registered on the blockchain, but we could not save it to your account. Please contact support."},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )

    if parent:
        try:
            notify.notify_new_version(dataset, parent, similarity.family_root(parent), analysis.hashes, request.user)
        except Exception:
            logger.exception("Could not send alerts for %s", dataset.file_hash)

    return Response(
        {"dataset": _dataset_json(dataset), "version": plan.total + 1 if parent else None},
        status=status.HTTP_201_CREATED,
    )


# ---------------------------------------------------------------------------
# Revoke and reinstate. The owner can withdraw a dataset and bring it back any time.
# The server signs for them (like when registering), after checking in our database
# that the signed-in researcher really owns it. The chain keeps every revoke and
# reinstate in its event log, so the history is never lost.
# ---------------------------------------------------------------------------


class RevokeSerializer(serializers.Serializer):
    reason = serializers.CharField(
        max_length=chain.MAX_REASON,
        error_messages={
            "blank": "Please say why you are revoking it.",
            "required": "Please say why you are revoking it.",
            "max_length": f"The reason is too long (at most {chain.MAX_REASON} characters).",
        },
    )


def _owned_dataset(request, file_hash):
    dataset = (
        Dataset.objects.select_related("owner")
        .filter(file_hash=file_hash.lower(), chain_id=settings.CHAIN_ID)
        .first()
    )
    if dataset is None:
        raise Refusal("No record of this dataset.", status.HTTP_404_NOT_FOUND)
    if dataset.owner_id != request.user.id:
        raise Refusal("Only the owner of a dataset can do this.", status.HTTP_403_FORBIDDEN)
    return dataset


def _align_with_chain(dataset):
    """Our record disagrees with the chain (e.g. a save failed earlier): make ours match the chain."""
    record = chain.get_dataset(dataset.file_hash)
    if record is None:
        return
    revoked = bool(record["revoked"])
    dataset.status = Dataset.Status.REVOKED if revoked else Dataset.Status.ACTIVE
    dataset.revoked_at = datetime.fromtimestamp(record["revoked_at"], tz=dt_timezone.utc) if revoked else None
    dataset.revoke_reason = record["revoke_reason"] if revoked else ""
    dataset.save(update_fields=["status", "revoked_at", "revoke_reason"])


def _change_status(request, file_hash, revoke):
    try:
        dataset = _owned_dataset(request, file_hash)
        reason = ""
        if revoke:
            form = RevokeSerializer(data=request.data)
            if not form.is_valid():
                raise Refusal(_first_error(form.errors))
            reason = form.validated_data["reason"].strip()
    except Refusal as r:
        return r.response()

    revoked_now = dataset.status == Dataset.Status.REVOKED
    if revoke == revoked_now:
        return Refusal(
            "This dataset is already revoked." if revoke else "This dataset is not revoked.",
            status.HTTP_409_CONFLICT,
        ).response()

    try:
        sent = chain.revoke_dataset(dataset.file_hash, reason) if revoke else chain.reinstate_dataset(dataset.file_hash)
    except chain.ChainError as e:
        if str(e) in ("Already revoked", "Not revoked"):
            try:
                _align_with_chain(dataset)
            except chain.ChainError:
                pass
            return Refusal(
                "The blockchain already had it that way. Your record has been updated to match.",
                status.HTTP_409_CONFLICT,
            ).response()
        http = status.HTTP_503_SERVICE_UNAVAILABLE if e.code == "unavailable" else status.HTTP_400_BAD_REQUEST
        return Response({"detail": str(e)}, status=http)

    try:
        dataset.status = Dataset.Status.REVOKED if revoke else Dataset.Status.ACTIVE
        dataset.revoked_at = datetime.fromtimestamp(sent["time"], tz=dt_timezone.utc) if revoke else None
        dataset.revoke_reason = reason
        dataset.save(update_fields=["status", "revoked_at", "revoke_reason"])
    except Exception:
        logger.exception("Chain changed but could not save: %s revoke=%s tx=%s", dataset.file_hash, revoke, sent["tx_hash"])
        return Response(
            {"detail": "The blockchain was updated, but we could not save it to your account. Please contact support."},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )

    try:
        notify.notify_original_status(dataset, revoke, request.user)
    except Exception:
        logger.exception("Could not send alerts for %s", dataset.file_hash)
    return Response({"dataset": _dataset_json(dataset)})


@api_view(["POST"])
@permission_classes([IsAuthenticated])
@throttle_classes([RegisterThrottle])
def revoke_dataset(request, file_hash):
    return _change_status(request, file_hash, revoke=True)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
@throttle_classes([RegisterThrottle])
def reinstate_dataset(request, file_hash):
    return _change_status(request, file_hash, revoke=False)


# ---------------------------------------------------------------------------
# Versions: anyone can see which version a dataset is and what versions exist
# ---------------------------------------------------------------------------


def _row_number(index: int) -> int:
    """The row's number as a spreadsheet shows it: the header line is row 1, the first data row is row 2."""
    return index + 2


@api_view(["GET"])
def dataset_versions(request, file_hash):
    dataset = Dataset.objects.filter(file_hash=file_hash.lower(), chain_id=settings.CHAIN_ID).first()
    if dataset is None:
        return Response({"detail": "No record of this dataset."}, status=status.HTTP_404_NOT_FOUND)

    root = similarity.family_root(dataset)
    members = similarity.family_members(root)
    number = {m.id: n for n, m in enumerate(members, start=1)}
    me = request.user if getattr(request.user, "is_authenticated", False) else None
    owner_of_v1 = bool(me and root.owner_id == me.id)

    # How each version differs from v1 (only counts, so it is safe to show to everyone)
    original_rows = similarity.row_index_map(root.id)

    def change_summary(m):
        if m.id == root.id:
            return None
        d = similarity.diff_rows(original_rows, similarity.row_index_map(m.id))
        return {
            "shared": d["shared"],
            "added": len(d["added"]),
            "removed": len(d["removed"]),
            "percent": d["percent"],
        }

    return Response(
        {
            "version": number[dataset.id],
            "total": len(members),
            "versions": [
                {
                    "version": number[m.id],
                    "file_hash": m.file_hash,
                    "name": m.name,
                    "owner_name": notify.display_name(m.owner),
                    "mine": bool(me and m.owner_id == me.id),
                    "registered_at": m.registered_at,
                    "based_on": number.get(m.parent_id),
                    "status": m.status,
                    "is_this": m.id == dataset.id,
                    "rows_public": m.rows_public,
                    "change": change_summary(m),
                    "can_see_changes": m.id != root.id and _may_see_changes(me, root, m),
                }
                for m in members
            ],
        }
    )


MAX_LISTED_ROWS = 2000


@api_view(["GET"])
def dataset_changes(request, file_hash):
    """
    Which rows of a version are new and which rows of v1 are missing from it. Row numbers
    only, because we never keep the rows themselves. Who may ask: see _may_see_changes.
    """
    dataset = Dataset.objects.select_related("parent").filter(file_hash=file_hash.lower(), chain_id=settings.CHAIN_ID).first()
    if dataset is None:
        return Response({"detail": "No record of this dataset."}, status=status.HTTP_404_NOT_FOUND)
    if not dataset.parent_id:
        return Response(
            {"detail": "This is the original (v1). Pick a version to see how it differs."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    root, members, numbers = _family(dataset)
    me = request.user if getattr(request.user, "is_authenticated", False) else None
    if not _may_see_changes(me, root, dataset):
        whose = "the original (v1)" if not root.rows_public else "this version"
        return Response(
            {"detail": f"The owner of {whose} has not allowed others to see which rows changed."},
            status=status.HTTP_403_FORBIDDEN,
        )

    d = similarity.diff_rows(similarity.row_index_map(root.id), similarity.row_index_map(dataset.id))
    added = [_row_number(i) for i in d["added"]]
    removed = [_row_number(i) for i in d["removed"]]
    return Response(
        {
            "version": numbers[dataset.id],
            "name": dataset.name,
            "original_name": root.name,
            "shared": d["shared"],
            "percent": d["percent"],
            "added_count": len(added),
            "removed_count": len(removed),
            "added_rows": added[:MAX_LISTED_ROWS],  # row numbers in the version's own file
            "removed_rows": removed[:MAX_LISTED_ROWS],  # row numbers in v1's file
            "truncated": len(added) > MAX_LISTED_ROWS or len(removed) > MAX_LISTED_ROWS,
        }
    )


@api_view(["GET"])
def dataset_rows(request, file_hash):
    """
    The public row list of a dataset whose owner allowed it: the random salt and one salted
    fingerprint per unique row. The browser checks the list against the Merkle root on the
    blockchain, then compares its own file with it. Nothing is uploaded.
    """
    dataset = Dataset.objects.filter(file_hash=file_hash.lower(), chain_id=settings.CHAIN_ID).first()
    if dataset is None:
        return Response({"detail": "No record of this dataset."}, status=status.HTTP_404_NOT_FOUND)
    # a version's list is only public if the original's owner allowed it too
    if not (dataset.rows_public and similarity.family_root(dataset).rows_public):
        return Response(
            {"detail": "The owner of this dataset has not made its row details public.", "code": "not_public"},
            status=status.HTTP_403_FORBIDDEN,
        )
    leaves = sorted(
        bytes(h)
        for h in RowHash.objects.filter(dataset=dataset, public_hash__isnull=False).values_list("public_hash", flat=True)
    )
    return Response(
        {
            "salt": dataset.public_salt,
            "merkle_root": dataset.merkle_root,
            "row_count": dataset.row_count,
            "hashes": ["0x" + h.hex() for h in leaves],
        }
    )
