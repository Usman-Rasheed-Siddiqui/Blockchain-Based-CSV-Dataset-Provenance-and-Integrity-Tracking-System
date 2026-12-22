"""
IPFS manifests: one small public JSON file per dataset, stored with Pinata.

The manifest holds only information that is meant to be public:
  - name, description, row count, the file's hash, the parent's hash
  - the Merkle root of the public row list
  - ONLY if the owner allowed it: the salt and the salted row fingerprints

It never holds the CSV itself or the private (keyed) row fingerprints.

The address of the uploaded manifest (its CID) is written on the blockchain as
`manifestURI`. The CID is made from the file's content, so the manifest can never be
quietly changed afterwards. Because the row list is also checked against the Merkle
root on the chain, it does not matter WHERE a copy of the list comes from.
"""

import json

import requests
from django.conf import settings

UPLOAD_URL = "https://uploads.pinata.cloud/v3/files"
FORMAT = "verichain-manifest/1"
TIMEOUT = 30  # seconds


class IpfsError(Exception):
    """A problem with Pinata. The message is safe to show to the user."""


def enabled() -> bool:
    return bool(settings.PINATA_JWT)


def uri(cid: str) -> str:
    return f"ipfs://{cid}"


def gateway_url(cid: str) -> str:
    return f"https://{settings.PINATA_GATEWAY or 'ipfs.io'}/ipfs/{cid}"


def build_manifest(
    *,
    file_hash: str,
    name: str,
    description: str,
    row_count: int,
    parent_hash: str | None,
    merkle_root: str | None,
    salt: str | None = None,
    public_hashes: list[bytes] | None = None,
) -> dict:
    manifest = {
        "format": FORMAT,
        "name": name.strip(),
        "description": description.strip(),
        "fileHash": file_hash.lower(),
        "parentHash": parent_hash.lower() if parent_hash else None,
        "rows": int(row_count),
        "merkleRoot": merkle_root.lower() if merkle_root else None,
    }
    if public_hashes is not None and salt:
        manifest["rowDetails"] = {
            "salt": salt.lower(),
            # sorted, exactly as the Merkle root is built from them
            "rowHashes": ["0x" + h.hex() for h in sorted(public_hashes)],
        }
    return manifest


def manifest_for(dataset) -> dict:
    """The manifest of a dataset that is already saved in our database (used to repair or re-save)."""
    from .models import RowHash

    public = None
    if dataset.rows_public:
        public = [
            bytes(h)
            for h in RowHash.objects.filter(dataset=dataset, public_hash__isnull=False).values_list(
                "public_hash", flat=True
            )
        ]
    return build_manifest(
        file_hash=dataset.file_hash,
        name=dataset.name,
        description=dataset.description,
        row_count=dataset.row_count,
        parent_hash=dataset.parent.file_hash if dataset.parent_id else None,
        merkle_root=dataset.merkle_root or None,
        salt=dataset.public_salt or None,
        public_hashes=public,
    )


def to_bytes(manifest: dict) -> bytes:
    # the same manifest must always give the same bytes (so the same CID)
    return json.dumps(manifest, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")


def pin_bytes(data: bytes, filename: str) -> str:
    """Upload a public file to Pinata and return its CID."""
    if not enabled():
        raise IpfsError("IPFS is not set up on this server.")
    try:
        res = requests.post(
            UPLOAD_URL,
            headers={"Authorization": f"Bearer {settings.PINATA_JWT}"},
            data={"network": "public", "name": filename},
            files={"file": (filename, data, "application/json")},
            timeout=TIMEOUT,
        )
    except requests.RequestException as e:
        raise IpfsError("Could not reach the IPFS storage service (Pinata). Please try again.") from e
    if res.status_code in (401, 403):
        raise IpfsError("The IPFS storage service (Pinata) did not accept our key. The site admin needs to fix it.")
    if res.status_code != 200:
        raise IpfsError("The IPFS storage service (Pinata) could not save the dataset information. Please try again.")
    try:
        cid = res.json()["data"]["cid"]
    except (ValueError, KeyError, TypeError) as e:
        raise IpfsError("The IPFS storage service (Pinata) gave an answer we could not read.") from e
    if not isinstance(cid, str) or not cid:
        raise IpfsError("The IPFS storage service (Pinata) gave an answer we could not read.")
    return cid


def pin_manifest(manifest: dict) -> str:
    return pin_bytes(to_bytes(manifest), f"verichain-{manifest['fileHash'][2:12]}.json")
