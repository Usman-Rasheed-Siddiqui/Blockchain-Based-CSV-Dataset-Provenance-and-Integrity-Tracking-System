import { IPFS_GATEWAYS } from './config'

// The "information sheet" (manifest) of a dataset on IPFS. The blockchain keeps its address
// (manifestURI = "ipfs://<cid>"). It is public: name, rows, hashes and, only if the owner
// allowed it, the salted row fingerprints.

export interface Manifest {
  format: string
  name: string
  description: string
  fileHash: string
  parentHash: string | null
  rows: number
  merkleRoot: string | null
  rowDetails?: { salt: string; rowHashes: string[] }
}

const TIMEOUT_MS = 8000
const HEX32 = /^0x[0-9a-f]{64}$/i

/** "ipfs://bafy…" -> "bafy…" (null if it is not an IPFS address). */
export function cidOf(uri: string): string | null {
  if (!uri.startsWith('ipfs://')) return null
  const cid = uri.slice('ipfs://'.length).split('/')[0]
  return cid || null
}

/** A web link to open the manifest in a browser tab. */
export function manifestLink(uri: string): string | null {
  const cid = cidOf(uri)
  return cid ? `${IPFS_GATEWAYS[0]}/ipfs/${cid}` : null
}

// Is this really a manifest, and is it the one for the dataset we asked about?
function valid(x: unknown, fileHash: string): x is Manifest {
  if (typeof x !== 'object' || x === null) return false
  const m = x as Record<string, unknown>
  if (typeof m.format !== 'string' || !m.format.startsWith('verichain-manifest/')) return false
  if (typeof m.fileHash !== 'string' || m.fileHash.toLowerCase() !== fileHash.toLowerCase()) return false
  if (m.rowDetails !== undefined) {
    const d = m.rowDetails as Record<string, unknown> | null
    if (!d || typeof d.salt !== 'string' || !Array.isArray(d.rowHashes)) return false
    if (!d.rowHashes.every(h => typeof h === 'string' && HEX32.test(h))) return false
  }
  return true
}

/**
 * Fetch the manifest from IPFS. All gateways are asked at the same moment and the first good
 * answer wins, so one slow or blocked gateway does not hold anything up. Returns null if none
 * of them could give it (the caller can then ask our server instead).
 */
export async function fetchManifest(uri: string, fileHash: string): Promise<Manifest | null> {
  const cid = cidOf(uri)
  if (!cid) return null
  const stop = new AbortController()
  const ask = async (gateway: string): Promise<Manifest> => {
    const res = await fetch(`${gateway}/ipfs/${cid}`, {
      signal: AbortSignal.any([stop.signal, AbortSignal.timeout(TIMEOUT_MS)]),
    })
    if (!res.ok) throw new Error(`gateway answered ${res.status}`)
    const json: unknown = await res.json()
    if (!valid(json, fileHash)) throw new Error('not the manifest we expected')
    return json
  }
  try {
    return await Promise.any(IPFS_GATEWAYS.map(ask))
  } catch {
    return null
  } finally {
    stop.abort() // stop the slower ones
  }
}
