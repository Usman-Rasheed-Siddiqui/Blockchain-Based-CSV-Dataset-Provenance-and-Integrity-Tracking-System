import { Contract, JsonRpcProvider, ZeroHash, keccak256 } from 'ethers'
import { CHAIN, REGISTRY_ABI } from './config'

// Step 1: the fingerprint of a file = keccak256 of its raw bytes.
// (Same as scripts/interact.ts, so both give the same hash.)
export async function hashFile(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  return keccak256(bytes)
}

export interface DatasetInfo {
  owner: string
  registeredAt: Date
  revokedAt: Date | null
  parentHash: string | null
  merkleRoot: string | null
  rowCount: number
  name: string
  description: string
  manifestURI: string
  revokeReason: string
}

export interface VerifyResult {
  hash: string
  exists: boolean
  revoked: boolean
  dataset: DatasetInfo | null
}

// Step 2: ask the contract about that hash. Reading is free, no account needed.
export async function verifyOnChain(hash: string): Promise<VerifyResult> {
  const provider = new JsonRpcProvider(CHAIN.rpcUrl, CHAIN.chainId, { staticNetwork: true })
  try {
    const registry = new Contract(CHAIN.registryAddress, REGISTRY_ABI, provider)
    const [exists, revoked, d] = await registry.verifyDataset(hash)

    if (!exists) return { hash, exists: false, revoked: false, dataset: null }

    return {
      hash,
      exists: true,
      revoked,
      dataset: {
        owner: d.owner,
        registeredAt: new Date(Number(d.registeredAt) * 1000),
        revokedAt: d.revokedAt > 0n ? new Date(Number(d.revokedAt) * 1000) : null,
        parentHash: d.parentHash === ZeroHash ? null : d.parentHash,
        merkleRoot: d.merkleRoot === ZeroHash ? null : d.merkleRoot,
        rowCount: Number(d.rowCount),
        name: d.name,
        description: d.description,
        manifestURI: d.manifestURI,
        revokeReason: d.revokeReason,
      },
    }
  } finally {
    provider.destroy()
  }
}

export const short = (s: string, head = 8, tail = 6) =>
  s.length > head + tail + 3 ? `${s.slice(0, head)}…${s.slice(-tail)}` : s
