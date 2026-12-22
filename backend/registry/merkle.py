"""
A Merkle root: one 32-byte fingerprint of a whole list of row fingerprints.

Same rule as the contract's MerkleLib: two neighbours are combined by hashing the
SMALLER one first, so the order never matters. The leaves are sorted first, and an
odd one out moves up a level unchanged. The browser does the same sums, so anyone
can check a published row list against the root that is on the blockchain.
"""

from web3 import Web3


def _pair(a: bytes, b: bytes) -> bytes:
    return bytes(Web3.keccak(a + b if a <= b else b + a))


def merkle_root(leaves: list) -> bytes:
    if not leaves:
        raise ValueError("A Merkle root needs at least one leaf.")
    level = sorted(leaves)
    while len(level) > 1:
        nxt = [_pair(level[i], level[i + 1]) for i in range(0, len(level) - 1, 2)]
        if len(level) % 2:
            nxt.append(level[-1])
        level = nxt
    return level[0]
