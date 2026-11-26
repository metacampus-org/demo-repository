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

## Admin Google sign-in (local)

`/university-admin`, `/super-admin`, and the privileged admin APIs sit behind Google sign-in. A small proxy in `metacampus-auth/` handles the Google login on port 3001, checks the verified email against an allowlist, and forwards requests to the Next.js app on port 3000 with a signed admin session. If the allowlist is empty, every admin login is denied.

**Google Cloud setup.** Create an OAuth 2.0 client of type *Web application* and add this authorized redirect URI:

```
http://localhost:3001/auth/google/callback
```

**Environment variables.** Copy `metacampus-auth/.env.example` to `metacampus-auth/.env` and fill in values locally. The proxy also reads the root `.env.local`, so you can keep everything there instead. Both files are gitignored; never commit real values. The proxy reads files in this order: `metacampus-auth/.env`, then `metacampus-auth/.env.local`, then the root `.env.local`, then the root `.env`. A variable already set in your shell beats every file, and otherwise the first non-empty value found wins. A blank value such as `GOOGLE_CLIENT_ID=`, `GOOGLE_CLIENT_ID=""` or `GOOGLE_CLIENT_ID=''` (for example, left over from `.env.example`) counts as unset, so it never blocks a real value in a later file and never overwrites one from an earlier file.

| Variable | Purpose |
| --- | --- |
| `GOOGLE_CLIENT_ID` | OAuth client ID |
| `GOOGLE_CLIENT_SECRET` | OAuth client secret |
| `GOOGLE_CALLBACK_URL` | `http://localhost:3001/auth/google/callback` |
| `ADMIN_EMAIL_ALLOWLIST` | Comma-separated Google emails allowed into admin pages and APIs |
| `SUPER_ADMIN_EMAIL_ALLOWLIST` | Optional subset allowed into `/super-admin` |
| `AUTH_PROXY_SESSION_SECRET` | Session secret for the proxy (random, 32+ characters) |
| `ADMIN_AUTH_SHARED_SECRET` | Shared signing secret; must be the same value in `metacampus-auth/.env` and the root `.env.local` |
| `AUTH_PORT` | Proxy port (default `3001`) |
| `NEXT_APP_URL` | Upstream Next.js URL (default `http://localhost:3000`) |
| `AUTH_SERVER_URL` | Root `.env.local`: where the app sends admin logins (default `http://localhost:3001`) |
| `ADMIN_SESSION_TTL_SEC` | Optional session lifetime in seconds (default `86400`) |
| `AUTH_COOKIE_SECURE` | Optional; `true` behind HTTPS, `false` on localhost |

In development the proxy falls back to built-in dev-only secrets when `AUTH_PROXY_SESSION_SECRET` or `ADMIN_AUTH_SHARED_SECRET` is unset; in production it refuses to start without them.

**Run it (two terminals).**

```bash
# Terminal 1: Next.js app on http://localhost:3000
npm install
npm run dev
```

```bash
# Terminal 2: auth proxy on http://localhost:3001
cd metacampus-auth
npm install
node auth-server.js
```

**Always open admin pages at `http://localhost:3001`**, for example `http://localhost:3001/university-admin`, and sign in with an allowlisted Google account. Student pages (such as `/student`) and the mC Wallet QR callback use port 3000. The proxy on 3001 serves the admin login and forwards everything else to 3000. Under `npm run dev`, an admin page opened on 3000 redirects to 3001 on its own. Under `npm run start` (`next start`), that fallback is off, so set `AUTH_SERVER_URL=http://localhost:3001` in the root `.env.local`; without it, admin pages on 3000 redirect to `localhost:3000/auth/login`, which is a 404. To check the proxy without Google, run `node metacampus-auth/test-auth.js`.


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
- **Network binding & Wi-Fi:** `npm run dev` (`next dev -H 0.0.0.0`) listens on all interfaces so the phone can reach the student callback on port `3000`. The admin Google proxy (`metacampus-auth/auth-server.js`) still listens on `0.0.0.0:3001` and keeps `http://localhost:3001/auth/google/callback` for Google OAuth. **Your iPhone and Mac must be on the same Wi-Fi network.** If macOS shows an incoming-connections prompt for `node`, allow it so the phone can reach port `3000`. A Mac with a VPN or several network adapters should set `MC_WALLET_CALLBACK_BASE_URL` explicitly to its Wi-Fi IP (for example `http://192.168.1.20:3000`) rather than relying on the automatic fallback.


---

## University registration (CAPTCHA)

The university sign-up page doesn't need a wallet. An applicant clicks **Connect with metaCAMPUS** and fills in the registration form. The form only accepts `.edu` email addresses, and both the browser and the server check this. The applicant also has to pass a Cloudflare Turnstile CAPTCHA, which the server verifies. Each request is saved as pending until a Google-signed-in admin reviews it on `/super-admin`.

Turnstile uses two environment variables:

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Public site key the widget loads in the browser |
| `TURNSTILE_SECRET_KEY` | Secret key the server uses to verify each token |

For local development, `.env.localnet.example` already holds Cloudflare's public test keys. The secret there always passes, and the file also lists always-fail and interactive test keys. **Production needs real keys from your own Turnstile widget.** Set them in the deploy environment, not in git. If the always-pass test secret ships to production, every submission passes the CAPTCHA. If `TURNSTILE_SECRET_KEY` is unset, the sign-up endpoint returns an error instead of accepting requests.
---

*metaCAMPUS — credentials on Algorand. Hashes show integrity; they are not a FERPA certification or legal opinion.*
