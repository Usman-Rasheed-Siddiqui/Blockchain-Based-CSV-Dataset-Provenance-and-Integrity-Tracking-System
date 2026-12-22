"""
Reads an uploaded CSV, fingerprints it, and forgets it.

  file_hash : keccak256 of the raw bytes. This is the SAME fingerprint the Verify
              page works out in the browser, so a registered file verifies.
  rows      : one keyed fingerprint (HMAC-SHA256) per UNIQUE data row, used to
              spot files that are mostly the same as an existing dataset. Private.
  public_rows : only when the owner allows others to see which rows changed: one
              SALTED fingerprint (keccak256) per unique row. The browser can work
              these out too, so a file can be compared without being uploaded.

The CSV itself is never written anywhere.
"""

import csv
import hashlib
import hmac
import io
from dataclasses import dataclass

from django.conf import settings
from web3 import Web3


class CsvError(Exception):
    """The file cannot be used. The message is safe to show the user."""


@dataclass
class CsvAnalysis:
    file_hash: str  # 0x + 64 hex characters
    row_count: int  # data rows, not counting the header or blank lines
    rows: list  # [(row_index, 32-byte fingerprint)] for each UNIQUE row
    public_rows: list | None = None  # same shape, salted public fingerprints (or None)
    salt: bytes | None = None  # the salt those were made with

    @property
    def unique_rows(self) -> int:
        return len(self.rows)

    @property
    def hashes(self) -> list:
        return [h for _, h in self.rows]

    @property
    def public_leaves(self) -> list:
        return [h for _, h in self.public_rows or []]


def file_fingerprint(data: bytes) -> str:
    return "0x" + Web3.keccak(data).hex().removeprefix("0x")


def _decode(data: bytes) -> str:
    try:
        return data.decode("utf-8-sig")  # also drops the BOM that Excel adds
    except UnicodeDecodeError:
        return data.decode("latin-1")  # old Excel files; this never fails


def row_text(cells: list) -> bytes:
    # Cells are trimmed, so "a, b" and "a,b" count as the same row. The separator
    # (a control character) cannot appear in normal data, so ["ab","c"] != ["a","bc"].
    # The browser (frontend/src/chain/rows.ts) builds exactly the same bytes.
    return "\x1f".join(c.strip() for c in cells).encode("utf-8")


def row_fingerprint(cells: list) -> bytes:
    return hmac.new(settings.ROW_HASH_KEY.encode(), row_text(cells), hashlib.sha256).digest()


def public_fingerprint(salt: bytes, cells: list) -> bytes:
    return bytes(Web3.keccak(salt + row_text(cells)))


def check_size(size: int) -> None:
    if size > settings.CSV_MAX_BYTES:
        raise CsvError(f"The file is too big (at most {settings.CSV_MAX_BYTES // (1024 * 1024)} MB).")


def analyze(data: bytes, salt: bytes | None = None) -> CsvAnalysis:
    if not data:
        raise CsvError("The file is empty.")
    check_size(len(data))

    reader = csv.reader(io.StringIO(_decode(data), newline=""))
    seen = {}  # fingerprint -> index of its first appearance
    public = {}  # index of first appearance -> salted public fingerprint
    total = 0
    try:
        next(reader, None)  # the first line is the header: not data
        for cells in reader:
            if not any(c.strip() for c in cells):
                continue  # blank line
            if total >= settings.CSV_MAX_ROWS:
                raise CsvError(f"The file has too many rows (at most {settings.CSV_MAX_ROWS:,}).")
            fingerprint = row_fingerprint(cells)
            if fingerprint not in seen:
                seen[fingerprint] = total
                if salt is not None:
                    public[total] = public_fingerprint(salt, cells)
            total += 1
    except csv.Error:
        raise CsvError("This does not look like a valid CSV file.") from None

    if total == 0:
        raise CsvError("The file has no data rows (only a header or nothing at all).")

    return CsvAnalysis(
        file_hash=file_fingerprint(data),
        row_count=total,
        rows=[(index, h) for h, index in seen.items()],
        public_rows=[(index, public[index]) for index in public] if salt is not None else None,
        salt=salt,
    )
