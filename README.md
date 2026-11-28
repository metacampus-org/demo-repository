# metaCAMPUS — Demo Repository

**Purpose**  
Private reference implementation for metaCAMPUS: decentralized academic credentials and transcripts on Algorand. This repo is the **working demo / pilot sandbox**, not the entire product surface and not a commitment to a single hosted multi-tenant platform.

---

## Architecture (current)

metaCAMPUS is **not** one monolithic web delivery. Hosted builds and deploys run as **multiple Vercel projects** (and, where needed, separate infra). How any institution elects to deploy is **case by case**.

| Layer | Role | Typical deploy |
|--------|------|----------------|
| **Marketing** (`metacampus-org/metacampus-on-algorand`) | Story, trust, navigation | Separate Vercel project |
| **Reference app** (this repo) | Demo, pilot sandbox, eat-your-own-dogfood | Separate Vercel project |
| **Institution sandboxes** | Per-university / registrar instances | Their choice: fork, white-label, or own cloud |
| **On-chain** | Badges, transcript hashes, roles | Algorand — shared truth, independent of any web host |

Without a paying pilot customer, **paid platform plans and a single shared web infra stack are not justified**. University administrators will often prefer to **build and run their own sandboxes**. That is expected.

### Where the value is

The durable product is **what is in the badge** — not the marketing site and not a particular admin UI.

- Branded token prices can move with any marketplace.
- The **business model is credential issuance** (issuance events), not hosting everyone’s frontend.
- Illustrative fee sketch (not a live price list): on the order of **$2 bachelor’s / $5 master’s / $10 doctoral** per issuance path, subject to pilot terms and on-chain fee hooks (e.g. x402 / USDC).

Web apps (this demo, marketing, future issuer tools) are **clients** of an issuance contract: schema, mint authority (university role), verification without trusting a single host, and optional fee collection.

### Related components (ecosystem)

Not all of these live in this repository; they describe the wider stack:

1. metaCAMPUS EQ2 smart-contract application (roles, university assignment)
2. Credential / badge semantics (schema, hash, ASA / ARC paths)
3. Key management and node access patterns (e.g. Intermezzo-related work where applicable)
4. Authentication (wallet-first; server-side checks in this demo)
5. Optional facilitator / verify routes for paid verification

Institutions that participate in DAO-style governance may run their own Algorand node (AVM-compatible algod); that is **not** a microservice of this web app.

---

## What this repo is (and is not)

| This repo **is** | This repo **is not** |
|------------------|----------------------|
| A reference Next.js + Algorand demo (mC Wallet is the wallet going forward) | The only way to issue credentials |
| A place to harden API auth, storage, and flows | A mandatory multi-tenant SaaS for all universities |
| Dogfood for pilots and internal SCRUM | A substitute for the on-chain badge standard |

Deployments: prefer **Vercel (or equivalent) per project**. Older notes about a single AWS host / EKS multi-tenant pipeline remain optional long-term packaging, not a prerequisite for pilots.

---

## License

This repository uses the **X Community License** (Texas law; exclusive venue **Tarrant County, Texas**). See `LICENSE`.

Marketing and other org repos may use different terms. The DAO has **no separate licensable product surface** beyond what each repo declares.

---

## Security

See `RISK.md` and `SECURITY.md`. Phase 1–2 work on this demo includes locked storage endpoints, super-admin checks on privileged APIs, rate limiting, and a wallet challenge / session foundation. Production pilots should still rotate admin keys, set strong secrets (`STORAGE_INTERNAL_KEY`, `AUTH_SESSION_SECRET`), and treat SQLite as demo-only.

---

## Local TestNet emulation (institution side)

To run a local AVM that emulates TestNet for the five demo campuses, see `localnet/README.md`. Start AlgoKit LocalNet, copy `.env.localnet.example` to `.env.local`, then run `npm run localnet:deploy`. The app still defaults to public TestNet when those env vars are unset. Do not use `public/deploy.html` for LocalNet (it is hardcoded to TestNet).

To deploy fresh **TestNet** auth and badge apps and set their IDs in env, see `docs/TESTNET_REDEPLOY.md`.

---

## Admin sign-in and the path to Institutional SSO

The admin areas of this demo (University Admin and Super Admin) are open only to signed-in, approved administrators. Today the demo uses a Google sign-in limited to approved accounts. That is a stopgap for the pilot, not the long-term design.

The direction is **Institutional SSO**: administrators sign in with their own university's identity provider, so access follows the institution's own accounts, roles and offboarding. The **mC Badge Manager App** is the surface where that authentication will live. It is the one official place where institutions sign in, manage their campuses and courses, and review and issue metaBADGES.

Issuer authority stays on chain. Only institutions registered by metaCAMPUS on the official metaCAMPUS apps can issue metaBADGES, whichever web front end is used. Badges issued anywhere else are not metaCAMPUS credentials.

This section will be expanded as Institutional SSO is rolled out with pilot institutions.


### Campuses, departments and courses (University Admin)

Signed-in admins manage the academic structure at `/university-admin/academics` (the **Campuses & Courses** button on the dashboard, next to **Manage Students**). It has tabs for campuses, departments (per campus) and courses (per department), with add and edit dialogs. There is no delete yet.

**Tables** (SQLite, `SQLITE_DB_PATH` or `data/metacampus.db`, foreign keys on):

| Table | Columns | Unique |
| --- | --- | --- |
| `campuses` | `id`, `name`, `code`, `location`, `createdAt`, `updatedAt` | `code`, `name` (case-insensitive) |
| `departments` | `id`, `campusId` → `campuses.id`, `name`, `code`, timestamps | `code` and `name` within a campus |
| `courses` | `id`, `departmentId` → `departments.id`, `name`, `code`, `credits` (0–60, optional), `description`, timestamps | `code` within a department |

**Migration.** `lib/academic-structure.ts` creates the tables with `CREATE TABLE IF NOT EXISTS` and records schema version 1 in `PRAGMA user_version`. It runs whenever the database is opened (`lib/sqlite-service.ts`, `lib/db-init.ts`), so an existing database gains the new tables on first use without touching `transcripts` or `university_signups`.

**No delete for now.** Campuses, departments and courses can be listed, added and edited, but not deleted; `DELETE` returns `405`. To retire a record, edit it (for example, move a department to another campus). The foreign keys are `ON DELETE RESTRICT`, so a later delete feature can't orphan rows.

**APIs** (all require the Google admin session, same as the other admin APIs; enforced in `middleware.ts`, the `metacampus-auth` proxy and each route):

| Method | Path | Notes |
| --- | --- | --- |
| `GET`, `POST` | `/api/admin/campuses` | list / create |
| `GET`, `PATCH`/`PUT` | `/api/admin/campuses/:id` | |
| `GET`, `POST` | `/api/admin/departments` | `?campusId=` filter |
| `GET`, `PATCH`/`PUT` | `/api/admin/departments/:id` | |
| `GET`, `POST` | `/api/admin/courses` | `?departmentId=` filter |
| `GET`, `PATCH`/`PUT` | `/api/admin/courses/:id` | |

Status codes: `200` read/update, `201` create, `400` bad input or bad id, `401` no valid admin session, `404` unknown id (including a missing parent `campusId`/`departmentId`), `405` `DELETE` (not offered), `409` duplicate code/name. The data isn't scoped per institution yet, because admin sessions don't carry an institution; every allowlisted admin sees the same list.

Test: `npm run build`, then `OLD_DB=/path/to/old.db node scripts/admin/e2e-academics.mjs`. To make an old-schema database from scratch (as at `eaad502a`, with two fake rows), run `node scripts/fixtures/build-old-db.mjs /tmp/old.db`; never commit a `.db` file. App-ID checks: `node scripts/check-app-ids.mjs`, and after a build with `NEXT_PUBLIC_APP_ID=987654321 NEXT_PUBLIC_BADGE_APP_ID=876543219`, `node scripts/check-app-ids.mjs --bundle` (OLD_DB is optional; the script copies it, never edits it, and checks the migration, the 401 guard, list/add/edit and the 405 on DELETE).

---

### Badge Requests Queue (University Admin)

The queue on `/university-admin` merges two sources, deduped by request hash:

- **Local:** requests in `data/storage.json` / browser storage (made through this web app).
- **On chain:** requests mC Wallet sends straight to the badge app (`NEXT_PUBLIC_BADGE_APP_ID`) with `create_badge_request <hash>`. The admin-only, read-only route `GET /api/admin/badge-requests/chain` reads algod global state (`badge_request<hash>`, `timestamp<hash>`, `approved<hash>`) and looks up the sender, round and txid on the indexer (`NEXT_PUBLIC_INDEXER_SERVER`, else public TestNet).

Each row is marked Local, On-chain or Local + on-chain. A request is approved if either side says so. Loading the page sends no transactions and writes nothing; if algod, the indexer or the app id is missing, the page shows local requests and a notice. Approving a chain-only request saves a local record (`chain-<hash>`) and passes the chain hash to `approve_badge_request`, which the contract only accepts from the badge app's creator address. Test: `node scripts/badges/check-chain-queue.mjs` (no network); `--live --app <id> [--expect <hash>,...] [--simulate]` reads TestNet and dry-runs the approve through algod simulate without signing or sending.

## mC Wallet student sign-in (local LAN testing)

Students sign in to `/student` using the **mC Wallet** iOS app. The QR code embeds an `mcwallet://auth?...&callback=<base>/api/auth/mc-wallet/callback` deep link that the phone calls directly, so the callback host cannot be `localhost`.

- **Environment variable (`.env.local`):**
  ```bash
  MC_WALLET_CALLBACK_BASE_URL=http://<your-mac-LAN-IP>:3000
  ```
  Port `3000` is the Next.js app that serves `/api/auth/mc-wallet/callback`. Port `3001` is only the admin Google auth proxy and must not be used as the student callback.
- **LAN fallback in development:** When `MC_WALLET_CALLBACK_BASE_URL` is unset in `npm run dev`, the server automatically selects the machine's first non-internal LAN IPv4 address (skipping loopback, link-local `169.254.x.x`, and virtual/Docker bridge interfaces) with port `3000` (`PORT`, if set). In production (`next start`), `MC_WALLET_CALLBACK_BASE_URL` is **required** and never falls back to `localhost`.
- **Network binding & Wi-Fi:** `npm run dev` (`next dev -H 0.0.0.0`) listens on all interfaces so the phone can reach the student callback on port `3000`. The admin Google proxy (`metacampus-auth/auth-server.js`) still listens on `0.0.0.0:3001` and keeps `http://localhost:3001/auth/google/callback` for Google OAuth. **Your iPhone and Mac must be on the same Wi-Fi network.** If macOS shows an incoming-connections prompt for `node`, allow it so the phone can reach port `3000`. A Mac with a VPN or several network adapters should set `MC_WALLET_CALLBACK_BASE_URL` explicitly to its Wi-Fi IP (for example `http://192.0.2.10:3000`) rather than relying on the automatic fallback.

---

metaCAMPUS - decentralized transcripting on the Algorand blockchain. Hashes show integrity; they are not a FERPA certification or legal opinion.
