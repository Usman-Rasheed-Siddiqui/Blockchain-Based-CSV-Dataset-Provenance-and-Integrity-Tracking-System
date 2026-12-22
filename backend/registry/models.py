from django.db import models
from django.db.models import Q


class Researcher(models.Model):
    """A person who logs in with Google and registers datasets."""

    google_sub = models.TextField(unique=True)  # Google's permanent user id
    email = models.TextField(unique=True)
    full_name = models.TextField(blank=True)
    avatar_url = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    last_login_at = models.DateTimeField(null=True, blank=True)

    # Lets Django REST Framework treat a Researcher as a logged-in user.
    is_authenticated = True
    is_anonymous = False

    def __str__(self):
        return self.email


class Dataset(models.Model):
    """One registered CSV. The CSV itself is never stored, only its fingerprint."""

    class Status(models.TextChoices):
        ACTIVE = "active"
        REVOKED = "revoked"

    file_hash = models.TextField()  # 0x + 64 hex characters
    name = models.TextField()
    description = models.TextField(blank=True)
    owner = models.ForeignKey(
        Researcher, on_delete=models.PROTECT, related_name="datasets"
    )
    parent = models.ForeignKey(  # the dataset this one is a new version of
        "self", null=True, blank=True, on_delete=models.SET_NULL, related_name="versions"
    )
    row_count = models.PositiveIntegerField(default=0)
    merkle_root = models.TextField(blank=True)  # of the public row list (only when rows_public)
    # The owner may let anyone see which rows of a file differ from this dataset.
    # Then we publish a SALTED fingerprint of every row (the salt is random, one per dataset).
    rows_public = models.BooleanField(default=False)
    public_salt = models.TextField(blank=True)  # 0x + 32 hex characters
    manifest_cid = models.TextField(blank=True)  # IPFS address of the row-hash manifest

    # Where it lives on the blockchain
    tx_hash = models.TextField()
    block_number = models.BigIntegerField()
    chain_id = models.BigIntegerField()
    contract_address = models.TextField()

    status = models.TextField(choices=Status.choices, default=Status.ACTIVE)
    revoked_at = models.DateTimeField(null=True, blank=True)
    revoke_reason = models.TextField(blank=True)
    registered_at = models.DateTimeField()  # time recorded on the chain
    created_at = models.DateTimeField(auto_now_add=True)

    # Similarity check result, kept on the new dataset (no separate table)
    similar_to = models.ForeignKey(
        "self", null=True, blank=True, on_delete=models.SET_NULL, related_name="lookalikes"
    )
    similarity_percent = models.DecimalField(
        max_digits=5, decimal_places=2, null=True, blank=True
    )

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["chain_id", "file_hash"], name="dataset_chain_hash_uniq"
            ),
            models.CheckConstraint(
                condition=Q(file_hash__regex=r"^0x[0-9a-f]{64}$"),
                name="dataset_file_hash_format",
            ),
            models.CheckConstraint(
                condition=Q(status__in=["active", "revoked"]),
                name="dataset_status_valid",
            ),
            models.CheckConstraint(
                condition=Q(similarity_percent__isnull=True)
                | (Q(similarity_percent__gte=0) & Q(similarity_percent__lte=100)),
                name="dataset_similarity_0_100",
            ),
        ]

    def __str__(self):
        return f"{self.name} ({self.file_hash[:10]}…)"


class Alert(models.Model):
    """'Someone registered a near-copy of your dataset.' (or: the original you built on was revoked)

    Shown on the owner's page and also sent by email. When the owner dismisses an
    alert we delete the row for good (a real DELETE, no soft-delete flag).
    """

    class Kind(models.TextChoices):
        NEW_VERSION = "new_version"  # someone registered a version of the recipient's dataset
        ORIGINAL_REVOKED = "original_revoked"  # the original (v1) the recipient built a version on was revoked
        ORIGINAL_REINSTATED = "original_reinstated"  # ...and then brought back

    kind = models.TextField(choices=Kind.choices, default=Kind.NEW_VERSION)
    recipient = models.ForeignKey(
        Researcher, on_delete=models.CASCADE, related_name="alerts"
    )
    original_dataset = models.ForeignKey(  # the dataset that was copied
        Dataset, on_delete=models.CASCADE, related_name="alerts_as_original"
    )
    new_dataset = models.ForeignKey(  # the near-copy
        Dataset, on_delete=models.CASCADE, related_name="alerts_as_copy"
    )
    shared_rows = models.PositiveIntegerField()
    overlap_percent = models.DecimalField(max_digits=5, decimal_places=2)
    is_read = models.BooleanField(default=False)
    # False after the owner removes it from the side panel. The alert still
    # shows on the profile page until the owner deletes it there (real DELETE).
    in_sidebar = models.BooleanField(default=True)
    emailed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=Q(overlap_percent__gte=0) & Q(overlap_percent__lte=100),
                name="alert_overlap_0_100",
            ),
            # a "new version" alert is sent once per pair; revoke / reinstate alerts can repeat
            models.UniqueConstraint(
                fields=["original_dataset", "new_dataset"],
                condition=Q(kind="new_version"),
                name="alert_pair_uniq",
            ),
            models.CheckConstraint(
                condition=Q(kind__in=["new_version", "original_revoked", "original_reinstated"]),
                name="alert_kind_valid",
            ),
        ]
        indexes = [
            models.Index(
                fields=["recipient", "-created_at"], name="alert_recipient_recent_idx"
            )
        ]


class RowHash(models.Model):
    """The fingerprint of one CSV row. Used to spot near-copies of a dataset."""

    dataset = models.ForeignKey(
        Dataset, on_delete=models.CASCADE, related_name="row_hashes"
    )
    row_index = models.PositiveIntegerField()  # position in the file
    row_hash = models.BinaryField(max_length=32)  # 32 bytes, keyed (private)
    public_hash = models.BinaryField(max_length=32, null=True, blank=True)  # salted, only if rows_public

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["dataset", "row_index"], name="rowhash_dataset_row_uniq"
            ),
        ]
        indexes = [models.Index(fields=["row_hash"], name="rowhash_hash_idx")]
