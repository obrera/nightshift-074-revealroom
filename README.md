# RevealRoom

RevealRoom is Nightshift build 074, a dark-mode reveal studio for Solana drops.

## What it does
- wallet-first SIWS authentication
- participant gallery with revealed vs unrevealed assets per drop
- operator reveal control room for drops and reveal waves
- async reveal sweep scheduling, countdowns, retries, and audit history
- durable server-side persistence in `data/revealroom-db.json`

## Stack
- React + Vite client
- Hono server
- `@wallet-ui/react` for wallet UX
- `@solana/kit` for signature verification
- `@obrera/mpl-core-kit-lib` for owner asset fetches

## Development
```bash
npm run dev
```

## Build
```bash
npm run build
npm run start
```

## Environment
Optional environment variables:
- `PORT`
- `REVEALROOM_PUBLIC_BASE_URL`
- `REVEALROOM_RPC_URL`
- `REVEALROOM_DATA_PATH`
- `REVEALROOM_OPERATOR_WALLETS` comma-separated wallet allowlist

If `REVEALROOM_OPERATOR_WALLETS` is omitted, RevealRoom enables demo operator mode so any authenticated wallet can access the operator room.

## Notes
This build focuses on the control-room workflow: syncing participant holdings, previewing reveal impact, scheduling batches, and tracking status changes. Actual on-chain asset state is read from wallet ownership via MPL Core helpers, while reveal state is managed server-side for the product workflow.
