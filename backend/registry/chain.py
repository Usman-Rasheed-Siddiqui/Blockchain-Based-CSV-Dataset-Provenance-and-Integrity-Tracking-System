"""
The blockchain service: the ONLY place in the backend that talks to the chain.

  get_dataset(file_hash)  -> read a record (no signing, no cost)
  register_dataset(...)   -> write a new record, signed by the SERVER's key
  revoke_dataset(...)     -> withdraw a dataset (with a reason)
  reinstate_dataset(...)  -> undo a revoke

Researchers never sign anything and never need a wallet. They log in with Google;
the server signs for them and remembers in the database who the dataset belongs to.
"""

import json
import re
import threading
from functools import lru_cache
from pathlib import Path

from django.conf import settings
from web3 import Web3
from web3.exceptions import ContractLogicError, TimeExhausted, Web3Exception

ABI = json.loads((Path(__file__).parent / "registry_abi.json").read_text())
HASH_RE = re.compile(r"^0x[0-9a-f]{64}$")
ZERO_HASH = "0x" + "00" * 32
MAX_NAME = 120  # everything saved on-chain is permanent, so keep it short
MAX_DESCRIPTION = 1000
GENERIC_REJECTION = "The blockchain rejected the request."
MAX_REASON = 300  # why a dataset was revoked (kept on the chain for good)

# Two people registering at the same moment must not use the same "nonce"
# (the signer's transaction counter), so writes go one at a time.
_write_lock = threading.Lock()


class ChainError(Exception):
    """
    Something went wrong talking to the chain. The message is safe to show the user.
    `code` says what kind of problem it is:
      "invalid"      - the request itself is wrong (bad hash, blank name...)
      "exists"       - this exact file is already registered
      "unavailable"  - the chain (or our setup for it) is not working right now
    """

    def __init__(self, message: str, code: str = "invalid"):
        super().__init__(message)
        self.code = code


def _to_bytes32(value: str) -> bytes:
    if not HASH_RE.match(value or ""):
        raise ChainError("That is not a valid file hash.")
    return bytes.fromhex(value[2:])


@lru_cache(maxsize=1)
def _w3() -> Web3:
    return Web3(Web3.HTTPProvider(settings.CHAIN_RPC_URL, request_kwargs={"timeout": 15}))


def _contract():
    return _w3().eth.contract(address=Web3.to_checksum_address(settings.REGISTRY_ADDRESS), abi=ABI)


def _signer():
    if not settings.CHAIN_SIGNER_KEY:
        raise ChainError("Registering is not set up on this server yet.", "unavailable")
    return _w3().eth.account.from_key(settings.CHAIN_SIGNER_KEY)


def status() -> dict:
    """Is the chain reachable, and is our contract really there?"""
    try:
        w3 = _w3()
        chain_id = w3.eth.chain_id
        has_contract = len(w3.eth.get_code(Web3.to_checksum_address(settings.REGISTRY_ADDRESS))) > 0
        return {
            "connected": True,
            "chain_id": chain_id,
            "expected_chain_id": settings.CHAIN_ID,
            "contract_found": has_contract,
            "can_register": bool(settings.CHAIN_SIGNER_KEY),
            "ok": has_contract and chain_id == settings.CHAIN_ID,
        }
    except (Web3Exception, OSError):
        return {"connected": False, "ok": False}


def get_dataset(file_hash: str) -> dict | None:
    """The registered record for this file hash, or None if it was never registered."""
    try:
        exists, revoked, d = _contract().functions.verifyDataset(_to_bytes32(file_hash)).call()
    except (Web3Exception, OSError) as e:
        raise ChainError("Could not reach the blockchain. Please try again.", "unavailable") from e
    if not exists:
        return None
    return {
        "owner": d[0],
        "registered_at": d[1],
        "revoked": revoked,
        "revoked_at": d[2],
        "parent_hash": "0x" + d[3].hex(),
        "merkle_root": "0x" + d[4].hex(),
        "row_count": d[5],
        "name": d[6],
        "description": d[7],
        "manifest_uri": d[8],
        "revoke_reason": d[9],
    }


def register_dataset(
    file_hash: str,
    name: str,
    description: str = "",
    parent_hash: str = ZERO_HASH,
    merkle_root: str = ZERO_HASH,
    row_count: int = 0,
    manifest_uri: str = "",
) -> dict:
    """
    Write a dataset record to the chain, signed by the server. Waits until it is
    in a block, then returns where to find it (tx hash, block, time, contract).
    """
    # The contract only rejects a completely empty name, so "   " would get through.
    name, description = name.strip(), description.strip()
    if not name:
        raise ChainError("Please give the dataset a name.")
    if len(name) > MAX_NAME:
        raise ChainError(f"The name is too long (at most {MAX_NAME} characters).")
    if len(description) > MAX_DESCRIPTION:
        raise ChainError(f"The description is too long (at most {MAX_DESCRIPTION} characters).")
    if row_count < 0 or row_count >= 2**32:
        raise ChainError("The row count is not valid.")

    args = (
        _to_bytes32(file_hash),
        _to_bytes32(parent_hash),
        _to_bytes32(merkle_root),
        int(row_count),
        name,
        description,
        manifest_uri,
    )
    signer = _signer()
    w3 = _w3()
    fn = _contract().functions.registerDataset(args)
    sent = _send(w3, signer, fn)
    return {
        "tx_hash": sent["tx_hash"],
        "block_number": sent["block_number"],
        "registered_at": sent["time"],
        "chain_id": settings.CHAIN_ID,
        "contract_address": Web3.to_checksum_address(settings.REGISTRY_ADDRESS),
        "signer": signer.address,
    }


def revoke_dataset(file_hash: str, reason: str) -> dict:
    """Withdraw a dataset. The record stays on the chain, marked as revoked with this reason."""
    reason = reason.strip()
    if not reason:
        raise ChainError("Please say why you are revoking it.")
    if len(reason) > MAX_REASON:
        raise ChainError(f"The reason is too long (at most {MAX_REASON} characters).")
    signer, w3 = _signer(), _w3()
    return _send(w3, signer, _contract().functions.revokeDataset(_to_bytes32(file_hash), reason))


def reinstate_dataset(file_hash: str) -> dict:
    """Undo a revoke: the dataset counts as active again. The history stays in the chain's event log."""
    signer, w3 = _signer(), _w3()
    try:
        return _send(w3, signer, _contract().functions.reinstateDataset(_to_bytes32(file_hash)))
    except ChainError as e:
        # A contract deployed before reinstating existed has no such function, so it
        # rejects the call without giving any reason.
        if str(e) == GENERIC_REJECTION:
            raise ChainError(
                "The blockchain contract is out of date and cannot reinstate yet. "
                "It needs to be redeployed (the site admin can do this).",
                "unavailable",
            ) from e
        raise


def _send(w3, signer, fn) -> dict:
    """Sign a call to the contract with the server's key, send it, wait until it is in a block."""
    try:
        with _write_lock:
            # dry run first: if the contract would say no, we get its reason here
            gas = fn.estimate_gas({"from": signer.address})
            tx = fn.build_transaction(
                {
                    "from": signer.address,
                    "nonce": w3.eth.get_transaction_count(signer.address, "pending"),
                    "gas": int(gas * 1.2),
                    "gasPrice": w3.eth.gas_price,
                    "chainId": settings.CHAIN_ID,
                }
            )
            signed = signer.sign_transaction(tx)  # <- the digital signature
            tx_hash = w3.eth.send_raw_transaction(signed.raw_transaction)
            receipt = w3.eth.wait_for_transaction_receipt(tx_hash, timeout=60)
    except ContractLogicError as e:
        # e.g. "Dataset already registered", "Already revoked", "Not revoked", "Only owner"
        reason = _reason(e)
        raise ChainError(reason, "exists" if reason == "Dataset already registered" else "invalid") from e
    except TimeExhausted as e:
        raise ChainError("The blockchain is taking too long. Please try again.", "unavailable") from e
    except (Web3Exception, OSError) as e:
        raise ChainError("Could not reach the blockchain. Please try again.", "unavailable") from e

    if receipt["status"] != 1:
        raise ChainError(GENERIC_REJECTION, "unavailable")

    block = w3.eth.get_block(receipt["blockNumber"])
    return {
        "tx_hash": "0x" + receipt["transactionHash"].hex().removeprefix("0x"),
        "block_number": receipt["blockNumber"],
        "time": block["timestamp"],
    }


def _reason(error: Exception) -> str:
    """Pull the readable reason out of a revert, e.g. 'Dataset already registered'."""
    text = str(error)
    m = (
        re.search(r"reverted with reason string '([^']*)'", text)
        or re.search(r"execution reverted:\s*(.+)", text)
        or re.search(r"\brevert:\s*(.+)", text)
    )
    return (m.group(1) if m else GENERIC_REJECTION).strip()
