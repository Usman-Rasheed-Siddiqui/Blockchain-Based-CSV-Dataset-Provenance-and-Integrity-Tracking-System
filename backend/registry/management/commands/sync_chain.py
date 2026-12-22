"""
Put saved datasets back on the blockchain.

The local test chain (Hardhat node) forgets everything when it is restarted, but our
database keeps the datasets. After redeploying the contract, run:

    python manage.py sync_chain            (add --dry-run to only look)

It writes every dataset that is in the database but missing on the chain, oldest first
(so a version's original is always written before it), with the same name,
description, row count, parent and IPFS manifest (made now if it has none yet). The database row is updated with the new
transaction, block and contract. It also makes the chain agree with the database about
revoked datasets (revoking again, or reinstating, where they differ). Anything else the
chain already knows is left alone.

Note: the chain's own "registered" time becomes the time of this re-save.
"""

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from registry import chain, ipfs
from registry.models import Dataset


class Command(BaseCommand):
    help = "Write datasets that are saved in the database but missing from the blockchain back onto it."

    def add_arguments(self, parser):
        parser.add_argument("--dry-run", action="store_true", help="only list what would be written")

    def handle(self, *args, **options):
        dry = options["dry_run"]

        state = chain.status()
        if not state.get("connected"):
            raise CommandError(f"Cannot reach the blockchain at {settings.CHAIN_RPC_URL}. Is the node running?")
        if state["chain_id"] != settings.CHAIN_ID:
            raise CommandError(f"The chain id is {state['chain_id']}, but CHAIN_ID in .env is {settings.CHAIN_ID}.")
        if not state["contract_found"]:
            raise CommandError(
                f"The registry contract is not on this chain at {settings.REGISTRY_ADDRESS}. "
                "Deploy it first (npx hardhat ignition deploy ... in the blockchain folder), "
                "and if the address is different, update REGISTRY_ADDRESS in .env."
            )

        datasets = list(
            Dataset.objects.filter(chain_id=settings.CHAIN_ID).select_related("parent").order_by("registered_at", "id")
        )
        done = skipped = 0
        for d in datasets:
            want_revoked = d.status == Dataset.Status.REVOKED
            try:
                record = chain.get_dataset(d.file_hash)
                if record is None:
                    if dry:
                        self.stdout.write(f"would write: {d.name}" + (" (and revoke it)" if want_revoked else ""))
                        done += 1
                        continue
                    # keep (or, if it has none yet, make) the public manifest on IPFS
                    if not d.manifest_cid and ipfs.enabled():
                        d.manifest_cid = ipfs.pin_manifest(ipfs.manifest_for(d))
                        d.save(update_fields=["manifest_cid"])
                    receipt = chain.register_dataset(
                        d.file_hash,
                        d.name,
                        d.description,
                        parent_hash=d.parent.file_hash if d.parent else chain.ZERO_HASH,
                        merkle_root=d.merkle_root or chain.ZERO_HASH,
                        row_count=d.row_count,
                        manifest_uri=ipfs.uri(d.manifest_cid) if d.manifest_cid else "",
                    )
                    d.tx_hash = receipt["tx_hash"]
                    d.block_number = receipt["block_number"]
                    d.contract_address = receipt["contract_address"]
                    d.save(update_fields=["tx_hash", "block_number", "contract_address"])
                    self.stdout.write(f"written: {d.name} (block {receipt['block_number']})")
                    if want_revoked:
                        chain.revoke_dataset(d.file_hash, d.revoke_reason or "Revoked")
                        self.stdout.write(f"revoked again: {d.name}")
                    done += 1
                elif want_revoked != record["revoked"]:
                    if dry:
                        self.stdout.write(f"would {'revoke' if want_revoked else 'reinstate'}: {d.name}")
                    elif want_revoked:
                        chain.revoke_dataset(d.file_hash, d.revoke_reason or "Revoked")
                        self.stdout.write(f"revoked: {d.name}")
                    else:
                        chain.reinstate_dataset(d.file_hash)
                        self.stdout.write(f"reinstated: {d.name}")
                    done += 1
                else:
                    skipped += 1
            except (chain.ChainError, ipfs.IpfsError) as e:
                raise CommandError(f"Stopped at “{d.name}”: {e}") from e

        verb = "would be changed" if dry else "changed"
        self.stdout.write(self.style.SUCCESS(f"Done. {done} {verb}, {skipped} already right on the chain."))
