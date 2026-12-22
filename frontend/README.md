# Frontend (React + Vite + Tailwind)

The Verichain website: Home, Verify (upload a file or enter a hash), Register, Profile and About.

```shell
npm install
npm run dev       # http://localhost:5173
npm run build     # production build in dist/
npx tsc -b        # type check
npx eslint src    # lint
```

Settings are in `.env` (see `.env.example`): the backend address and, optionally, the blockchain node and contract
address (`VITE_CHAIN_RPC_URL`, `VITE_REGISTRY_ADDRESS`).

Reading the blockchain (Verify) happens directly in the browser. Anything that writes goes through the backend.
