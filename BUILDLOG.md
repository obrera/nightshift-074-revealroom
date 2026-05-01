# BUILDLOG

## Build 074 · RevealRoom

### Product direction
RevealRoom is a reveal operations studio for Solana collections. Instead of a storefront or catalog shell, it centers on live reveal control:
- participant wallet sync
- reveal waves with scheduled start times
- dry-run previews before execution
- async reveal sweeps with retries and audit history

### Implemented
- wallet-first authentication flow using wallet UI auth + server-side nonce verification
- participant gallery API that syncs holdings per drop and splits revealed vs unrevealed assets
- operator APIs for creating drops, waves, dry runs, scheduling batches, and retries
- background batch runner that executes scheduled reveal sweeps
- durable JSON persistence under `data/revealroom-db.json`
- dark control-room UI with participant and operator surfaces

### Known limits
- reveal state is product-managed server state, not a chain mutation
- live asset matching is strongest when a drop has a collection address configured
- operator mode defaults to demo-open unless `REVEALROOM_OPERATOR_WALLETS` is configured
