import { concat, getBytes, keccak256, toUtf8Bytes } from 'ethers'

// "Which rows changed?" done entirely in the browser: the file is never uploaded.
//
// This file must give EXACTLY the same row fingerprints as the server
// (backend/registry/csvtools.py), or nothing would match. Same steps:
//   1. read the bytes as UTF-8 (or Latin-1 for old Excel files)
//   2. split into CSV rows (quotes, "" for a quote, newlines inside quotes)
//   3. the first row is the header; blank rows are skipped
//   4. trim every cell and join them with the control character \x1f
//   5. fingerprint = keccak256(salt + those bytes)

function decode(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes) // also drops the BOM Excel adds
  } catch {
    let text = ''
    for (const b of bytes) text += String.fromCharCode(b) // Latin-1, same as the server
    return text
  }
}

// Python's str.strip() whitespace (it differs a little from JavaScript's trim()).
const SPACE = '\\t-\\r\\x1c-\\x20\\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000'
const TRIM = new RegExp(`^[${SPACE}]+|[${SPACE}]+$`, 'g')
const strip = (s: string) => s.replace(TRIM, '')

// A small CSV reader that behaves like Python's csv.reader with its default settings.
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let cells: string[] = []
  let field = ''
  let quoted = false
  let touched = false // has anything been read for the current row?

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else quoted = false
      } else field += ch
      continue
    }
    if (ch === '"' && field === '') {
      quoted = true
      touched = true
    } else if (ch === ',') {
      cells.push(field)
      field = ''
      touched = true
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      cells.push(field)
      rows.push(cells)
      cells = []
      field = ''
      touched = false
    } else {
      field += ch
      touched = true
    }
  }
  if (touched || field !== '' || cells.length > 0) {
    cells.push(field)
    rows.push(cells)
  }
  return rows
}

export interface FileRow {
  number: number // the header is row 1, the first data row is row 2 (blank lines are not counted)
  text: string // the row as it reads in the file (for showing to the person)
  bytes: Uint8Array // what gets fingerprinted
}

export function readRows(fileBytes: Uint8Array): { header: string[]; rows: FileRow[] } {
  const records = parseCsv(decode(fileBytes))
  const header = records.shift() ?? []
  const rows: FileRow[] = []
  for (const cells of records) {
    const trimmed = cells.map(strip)
    if (!trimmed.some(c => c !== '')) continue // blank line (not counted, like on the server)
    rows.push({ number: rows.length + 2, text: trimmed.join(', '), bytes: toUtf8Bytes(trimmed.join('\x1f')) })
  }
  return { header, rows }
}

export const rowLeaf = (salt: Uint8Array, row: Uint8Array) => keccak256(concat([salt, row]))

// The same Merkle rule as the contract and the server: neighbours are combined smaller-first,
// leaves are sorted, an odd one out moves up unchanged.
export function merkleRoot(leaves: string[]): string {
  if (leaves.length === 0) throw new Error('A Merkle root needs at least one leaf.')
  let level = [...leaves].map(l => l.toLowerCase()).sort()
  while (level.length > 1) {
    const next: string[] = []
    for (let i = 0; i + 1 < level.length; i += 2) {
      const [a, b] = level[i] <= level[i + 1] ? [level[i], level[i + 1]] : [level[i + 1], level[i]]
      next.push(keccak256(concat([a, b])))
    }
    if (level.length % 2) next.push(level[level.length - 1])
    level = next
  }
  return level[0]
}

export interface RowComparison {
  yourRows: number // unique rows in your file
  same: number // of those, rows that are in the registered dataset
  different: FileRow[] // your rows that are NOT in the registered dataset
  missing: number // registered rows that are not in your file
}

// Compare a file with a registered dataset's public row list. Runs here, nothing is sent.
export function compareRows(rows: FileRow[], saltHex: string, registered: string[]): RowComparison {
  const salt = getBytes(saltHex)
  const known = new Set(registered.map(h => h.toLowerCase()))
  const seen = new Set<string>()
  const different: FileRow[] = []
  for (const row of rows) {
    const leaf = rowLeaf(salt, row.bytes)
    if (seen.has(leaf)) continue // a repeated row counts once, like on the server
    seen.add(leaf)
    if (!known.has(leaf)) different.push(row)
  }
  const same = seen.size - different.length
  return { yourRows: seen.size, same, different, missing: known.size - same }
}
