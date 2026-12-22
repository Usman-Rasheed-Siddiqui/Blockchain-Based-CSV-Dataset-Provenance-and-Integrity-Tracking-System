// Where the contract lives. To move to the private chain on Azure, change only these values
// (or set VITE_CHAIN_RPC_URL and VITE_REGISTRY_ADDRESS when building).

export const CHAIN = {
  name: 'Local Hardhat',
  rpcUrl: import.meta.env.VITE_CHAIN_RPC_URL ?? 'http://127.0.0.1:8545',
  chainId: 31337,
  // printed by "npx hardhat node" after the deploy
  registryAddress: import.meta.env.VITE_REGISTRY_ADDRESS ?? '0x5fbdb2315678afecb367f032d93f642f64180aa3',
}

// The Dataset record as the contract returns it.
const DATASET =
  '(address owner, uint64 registeredAt, uint64 revokedAt, bytes32 parentHash, bytes32 merkleRoot, uint32 rowCount, string name, string description, string manifestURI, string revokeReason)'

// Only the functions the website uses (ethers "human readable" ABI).
export const REGISTRY_ABI = [
  `function verifyDataset(bytes32 _datasetHash) view returns (bool exists, bool revoked, ${DATASET} dataset)`,
  'function isRegistered(bytes32 _datasetHash) view returns (bool)',
]

// Where IPFS files are read from. Your own Pinata gateway comes first: it is PINATA_GATEWAY in the
// main .env (the same value the backend uses, like "your-name-123.mypinata.cloud"). The free public
// gateways after it are only a backup, because they are slow and limit how often you can ask.
const asOrigin = (g: string) => (/^https?:\/\//.test(g) ? g : `https://${g}`).replace(/\/+$/, '')
export const IPFS_GATEWAYS: string[] = [
  ...(__PINATA_GATEWAY__ ? [asOrigin(__PINATA_GATEWAY__)] : []),
  'https://ipfs.io',
  'https://dweb.link',
]
