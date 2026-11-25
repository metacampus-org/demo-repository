# Institution-side LocalNet

This folder stands up a local Algorand network that **emulates TestNet** for five campuses, using [AlgoKit LocalNet](https://github.com/algorandfoundation/algokit-cli) and the TEAL already committed in `docs/`. It does **not** send transactions to public TestNet or MainNet.

Default campuses: `uw-bothell`, `uw-seattle`, `bellevue-college`, `seattle-central`, `ubc`.

## What this is (and is not)

`demo-repository` is a Next.js client of two on-chain programs. It does not run an Algorand node. “Run a metaCAMPUS AVM locally” here means:

1. Start AlgoKit LocalNet (a local AVM).
2. Deploy the auth / role app once, created by a super-admin account.
3. Give each campus a funded issuer wallet, opted in with the university role (`Role = 1`).
4. Deploy **one badge app per campus**, created by that campus’s issuer (the badge mint is creator-only).
5. Mint **1–3 smoke-test badges** from courses with `badge.awarded: true`. The full course catalog stays off-chain; the committed badge app only has room for a few global keys.

Do **not** use `public/deploy.html` for this exercise — it is hardcoded to public TestNet. Do **not** run `database/metacampus_db.sh` (it has `private_key` columns). Do **not** commit `localnet/.state.json`, private keys, mnemonics, or a private `localnet/seed/<slug>.json`.

## Prerequisites

- Docker Engine or Docker Desktop
- [AlgoKit CLI](https://github.com/algorandfoundation/algokit-cli) 2.x (`pipx install algokit` or the official installer), then `algokit --version`
- Node.js 18+ (this app uses Next 15)
- A clone of this repository on the `feat/localnet-institutions` branch

This script uses `algosdk` already listed in `package.json`.

## 1. Start LocalNet

```bash
algokit localnet start
algokit localnet status
```

Confirm the endpoints (do not assume if `status` prints something else):

```bash
TOKEN="${TOKEN:-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa}"
ALGOD="${ALGOD:-http://localhost:4001}"
INDEXER="${INDEXER:-http://localhost:8980}"

curl -s -H "X-Algo-API-Token: $TOKEN" "$ALGOD/v2/status"
curl -s -H "X-Algo-API-Token: $TOKEN" "$INDEXER/health"
```

Typical LocalNet ports: algod `4001`, KMD `4002`, indexer `8980`. The 64-letter-`a` token is the well-known LocalNet dev token, not a production secret.

## 2. Install and (optional) private catalogs

```bash
cd /path/to/demo-repository
npm install
cp .env.localnet.example .env.local
```

By default the deploy script reads the tracked samples at `localnet/seed/sample-<slug>.json` (dummy departments, a few generic courses, placeholder learning outcomes). To use a private full catalog instead, place it at `localnet/seed/<slug>.json` — that path is gitignored. See `localnet/seed/README.md`.

A course earns a smoke-test badge only when `badge.awarded` is `true` (C- or better; pass / credit grades count; GPA is not used for issuance). GPA belongs on a separate transcript record, not on the metaBADGE. Seed files keep `transcript_summary.gpa` as the string `"PLACEHOLDER"`.

## 3. Deploy and seed

```bash
# Optional: inspect artifacts and catalogs with no network calls
npm run localnet:deploy -- --dry-run

npm run localnet:deploy
```

The script will:

- Refuse any non-localhost algod / KMD / indexer URL (LocalNet only)
- Create a super-admin account and fund it from the KMD default-wallet dispenser
- Compile and deploy the **auth** app (TEAL v6 from `docs/AUTH_CONTRACT_BASE64.txt`; schema 1/0 global, 0/1 local)
- For each campus: create and fund an issuer, opt it in, call `assignUniversityRole`, deploy a **badge** app as that issuer (TEAL v6 and clear program from `docs/metacampus-badge.arc32.json`; schema 10/10 global, 0/0 local), and mint up to three awarded-course badges
- Write **addresses and app ids only** to `localnet/.state.json` (gitignored)
- Import the new accounts into the LocalNet KMD wallet when possible, and never print keys or mnemonics

Copy from `.state.json` into `.env.local`:

- `NEXT_PUBLIC_APP_ID` = `authAppId`
- `NEXT_PUBLIC_SUPER_ADMIN_WALLET` = `superAdminAddress`

Per-campus badge app ids stay in `.state.json`. A single `NEXT_PUBLIC_BADGE_APP_ID` cannot represent all five campuses.

## 4. Verify

```bash
npm run localnet:deploy -- --verify
```

Or by hand:

```bash
# Auth app exists; global Creator is the super-admin address
curl -s -H "X-Algo-API-Token: $TOKEN" "$ALGOD/v2/applications/$AUTH_APP_ID"

# Each issuer is opted in and Role == 1 (local state key "Role")
curl -s -H "X-Algo-API-Token: $TOKEN" "$ALGOD/v2/accounts/$ISSUER_ADDRESS"

# Each campus badge app: creator is that campus's issuer, contract_version is 2.0
curl -s -H "X-Algo-API-Token: $TOKEN" "$ALGOD/v2/applications/$BADGE_APP_ID"
```

## 5. Run the Next.js app against LocalNet

```bash
npm run dev
```

`lib/algorand.ts` and `lib/badge-service.ts` default to public TestNet when no env is set, so `.env.local` must be in place first. `lib/algorand-client.ts` (used by the institution-admin UI) honors the same `NEXT_PUBLIC_ALGOD_SERVER` / `PORT` / `TOKEN`, `NEXT_PUBLIC_INDEXER_*`, and `NEXT_PUBLIC_NETWORK=localnet` variables.

Phone wallets are awkward on LocalNet; use the KMD accounts for this emulation. Do not start the app against public TestNet while seeding.

## Design limits (committed contracts)

- Departments are not on-chain; they live in the seed JSON.
- Only the badge app’s creator can mint. That is why each campus gets its own badge app.
- Global state holds only a few `badge_data` keys, so the catalog cannot be stored on-chain as written.
- The auth program is TEAL v6 (the in-browser TestNet deployer in `public/deploy.html` uses equivalent logic at v8 — do not use it here).
- `verify_badge` only checks that two arguments are present.
- Do not use `database/metacampus_db.sh`.

## Reset

```bash
algokit localnet reset   # wipes the local chain; re-run npm run localnet:deploy
```
