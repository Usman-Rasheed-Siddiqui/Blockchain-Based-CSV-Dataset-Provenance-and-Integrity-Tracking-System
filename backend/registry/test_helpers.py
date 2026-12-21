"""Small helpers shared by the test files."""

from datetime import timedelta

from django.conf import settings
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone

from registry import csvtools
from registry.models import Dataset, RowHash

BASE_TIME = timezone.now() - timedelta(days=30)


def csv_bytes(ids, header="id,city,temp") -> bytes:
    """A small CSV where every id gives one distinct row."""
    lines = [header] + [f"{i},City{i},{i % 40}" for i in ids]
    return ("\n".join(lines) + "\n").encode()


def upload(data: bytes, name="data.csv"):
    return SimpleUploadedFile(name, data, content_type="text/csv")


def make_dataset(owner, ids, name="Existing", parent=None, day=0):
    """A dataset that is already registered (in our database, with its row fingerprints)."""
    data = csv_bytes(ids)
    analysis = csvtools.analyze(data)
    dataset = Dataset.objects.create(
        file_hash=analysis.file_hash,
        name=name,
        owner=owner,
        parent=parent,
        row_count=analysis.row_count,
        tx_hash="0x1",
        block_number=1,
        chain_id=settings.CHAIN_ID,
        contract_address="0x1",
        registered_at=BASE_TIME + timedelta(days=day),
    )
    RowHash.objects.bulk_create(
        [RowHash(dataset=dataset, row_index=i, row_hash=h) for i, h in analysis.rows]
    )
    return dataset


def fake_receipt(**extra):
    return {
        "tx_hash": "0x" + "ee" * 32,
        "block_number": 9,
        "registered_at": 1700000123,
        "chain_id": settings.CHAIN_ID,
        "contract_address": "0xContract",
        "signer": "0xSigner",
        **extra,
    }
