# Verichain: Blockchain Based CSV Dataset Provenance and Integrity Tracking System

Researchers register the fingerprint (keccak256 hash) of a CSV dataset on a blockchain. Anyone can later drop a CSV
on the Verify page, or paste a hash, to check that it is registered and has not been changed by even one byte.

- **Versions:** a changed dataset must be registered as a version of the original (v1). Near-copies of an existing
  dataset are refused as new datasets (similarity check, 70% rule), and the owner of v1 is alerted about new versions.
- **Row details:** an owner may allow others to see which rows of a file differ (salted row fingerprints and a Merkle
  root). The owner of v1 can always see what changed in any version. If v1 did not allow it, no version can turn it on;
  if v1 did, each version owner sees their own changes and chooses whether everyone else may see them.
- **Revoke:** an owner can withdraw a dataset with a reason and reinstate it at any time. The full history stays on the
  chain.
- **No wallets for users:** researchers sign in with Google. The server signs all blockchain writes with its own key.

## Folders

| Folder | What it is |
| --- | --- |
| `blockchain/` | Solidity contracts, tests and deploy script (Hardhat 3, ethers) |
| `backend/` | Django + Django REST Framework API (Supabase Postgres, web3.py) |
| `frontend/` | React + Vite + Tailwind website |
| `sample-data/` | Example CSVs for trying the system |

## Run it locally

Copy `.env.example` to `.env` (root) and `frontend/.env.example` to `frontend/.env`, then fill in the values.

1. Start the local blockchain (keep this window open):

   ```powershell
   cd blockchain
   npx hardhat node
   ```

2. In a second window, deploy the contract:

   ```powershell
   cd blockchain
   npx hardhat ignition deploy ignition/modules/DatasetRegistry.ts --network localhost --reset
   ```

3. Start the backend:

   ```powershell
   cd backend
   .venv\Scripts\python.exe manage.py migrate
   .venv\Scripts\python.exe manage.py runserver
   ```

4. Start the website:

   ```powershell
   cd frontend
   npm install
   npm run dev
   ```

The local test node forgets everything when it stops. After restarting it, deploy again (step 2) and run
`manage.py sync_chain` in `backend` to write the saved datasets back onto the chain. `manage.py check_chain` shows
whether the node is running and has the current contract.

## Email alerts

Owners get an in-app alert and an email when someone registers a version of their dataset, or when their original is
revoked or reinstated. Without mail settings, emails are only printed in the backend window. To send real emails, fill
in the `EMAIL_HOST…` lines in `.env` (see `.env.example`), then check them with:

```powershell
cd backend
.venv\Scripts\python.exe manage.py send_test_email you@example.com
```

## IPFS manifests

Every dataset gets a small public information sheet on IPFS (stored with Pinata). It holds the name, row count and
hashes, and the salted row fingerprints only if the owner allowed it. Its address is saved on the blockchain. Put
`PINATA_JWT` and `PINATA_GATEWAY` in the main `.env` (the website reads the gateway from there too), then check with
`manage.py check_pinata`.

## Tests

```powershell
cd blockchain; npx hardhat test
cd backend; .venv\Scripts\python.exe manage.py test
cd frontend; npx tsc -b; npx eslint src
```
