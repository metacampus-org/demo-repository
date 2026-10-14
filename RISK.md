# Security and Risk Documentation

## Resolved Vulnerabilities

### ws Denial of Service (DoS) Vulnerability - RESOLVED ✅

- **Advisory:** [GHSA-3h5v-q93c-6h6q](https://github.com/advisories/GHSA-3h5v-q93c-6h6q)
- **Severity:** High
- **Affected Package:** `ws` (versions >=8.0.0, excluding patched versions 8.17.1 and 8.18.0)
- **Transitive Dependencies:** `@walletconnect/socket-transport`, `@walletconnect/core`, `@walletconnect/client`, `@blockshake/defly-connect`, `@perawallet/connect`
- **Impact:** Attackers may cause a Denial of Service by sending requests with many HTTP headers.
- **Resolution Applied:** 
  - Added npm overrides to force `ws` version >=8.17.1
  - All ws instances now running secure version 8.19.0
  - Verified with npm audit: 0 vulnerabilities found
- **Status:** ✅ RESOLVED - Updated January 7, 2026
- **Verification:** Run `npm audit` and `npm ls ws` to confirm secure versions

### Unauthenticated Storage Endpoints - RESOLVED ✅ (Phase 1 – Oct 2026)

- **Severity:** Critical
- **Files:** `app/api/storage/save/route.ts`, `app/api/storage/load/route.ts`
- **Impact:** Any external caller could read/write arbitrary JSON to the server filesystem.
- **Resolution Applied:**
  - Both endpoints now require header `x-metacampus-internal-key` matching the `STORAGE_INTERNAL_KEY` environment variable.
  - Completely disabled in production (`NODE_ENV=production`) unless the key is set.
  - Localhost-only fallback when no key is configured (dev only).
  - 2 MB payload size limit on writes.
- **Status:** ✅ RESOLVED – 2026-10-14
- **Action still required:** Set a strong random `STORAGE_INTERNAL_KEY` in every environment that needs the endpoints. Prefer the SQLite service for production data.

### Open University Signup List - RESOLVED ✅ (Phase 2 – Oct 2026)

- **Severity:** High
- **File:** `app/api/university-signups/route.ts`
- **Impact:** Anyone could enumerate pending/approved university signup requests (PII: emails, institution names, wallet addresses).
- **Resolution Applied:**
  - Route now uses `requireSuperAdmin()` from `lib/server-auth.ts`.
  - Caller must supply a wallet address (header `x-wallet-address` preferred) that matches the on-chain super-admin.
  - Optional signed-challenge enforcement via `REQUIRE_SIGNED_CHALLENGE=true`.
- **Status:** ✅ RESOLVED – 2026-10-14
- **Client impact:** Super-admin dashboard must send `x-wallet-address` when fetching signups.

## Phase 2 Progress (Server-Side Authorization)

| Item | Status |
|------|--------|
| Shared auth helpers (`lib/server-auth.ts`) | ✅ Done |
| Protect `GET /api/university-signups` | ✅ Done |
| `approve-university` / `reject-university` on-chain super-admin check | ✅ Already present |
| `update-transcript` university role + tx verification | ✅ Already present |
| Signed challenge (wallet signature → nonce) enforcement | 🟡 Scaffolded; set `REQUIRE_SIGNED_CHALLENGE=true` when client signs |
| Short-lived JWT / session after signature | ⬜ Not started (Issue #8) |
| Rate limiting on `/api/*` | ⬜ Not started |

### How to call protected routes from the client

```ts
// Example: fetch university signups as super admin
const res = await fetch('/api/university-signups?status=pending', {
  headers: {
    'x-wallet-address': accountAddress, // from Pera / wallet context
    // When REQUIRE_SIGNED_CHALLENGE=true also send:
    // 'x-wallet-nonce': nonce,
    // 'x-wallet-signature': base64Signature,
  },
})
```

## Known / Open Risks

### 1. Super-Admin Wallet Management (High)

- Super-admin identity is currently determined by the public env var `NEXT_PUBLIC_SUPER_ADMIN_WALLET` **and** on-chain global state (`getSuperAdminAddress()`).
- Issue #9 notes the original admin wallet was hardcoded and keys were not backed up.
- **Required actions:**
  1. Confirm the private key corresponding to the current super-admin address is stored offline (cold storage / hardware wallet).
  2. Rotate if there is any doubt the key has ever been committed or shared.
  3. Prefer the on-chain global state as the single source of truth (already used by approve/reject and the new server-auth helpers).
  4. Document recovery procedure in this file once rotation is complete.

### 2. Client-Exposed Configuration (Medium)

- Several values are still under the `NEXT_PUBLIC_*` prefix (algod/indexer URLs, tokens, app ID, super-admin wallet).
- Tokens that belong only on the server should be moved to non-public env vars.
- See `lib/env-validation.ts` for the current list.

### 3. Missing Rate Limiting (Medium)

- No global or per-route rate limiting yet.
- Recommended: add Next.js middleware + `@upstash/ratelimit` (or equivalent) on all `/api/*` routes.

### 4. SQLite File DB (Medium)

- Suitable for single-instance demo only. Concurrent writes and multi-container deploys are unsafe.
- Tracked in Issue #12 (PostgreSQL migration).

### 5. Proof of Wallet Ownership (Medium → High for production)

- Current checks trust a client-supplied address string + on-chain role lookup.
- A fully unauthenticated attacker who knows the super-admin address cannot call privileged routes unless they also control that key for on-chain actions, but listing endpoints only need the address string.
- Mitigation path: enable `REQUIRE_SIGNED_CHALLENGE=true` once the client signs `metaCAMPUS:auth:${nonce}` and complete ed25519 verification in `lib/server-auth.ts`.

## Verification Commands

```bash
# Confirm ws override
npm ls ws
npm audit

# Confirm storage endpoints reject unauthenticated calls
curl -X POST http://localhost:3000/api/storage/save -H "Content-Type: application/json" -d '{}'
# Expect 401 / 403

# Confirm university-signups requires super admin
curl http://localhost:3000/api/university-signups
# Expect 401 (missing wallet)

curl http://localhost:3000/api/university-signups \
  -H "x-wallet-address: SOME_NON_ADMIN_ADDRESS_58_CHARS"
# Expect 403

# With key (dev) for storage
curl -X POST http://localhost:3000/api/storage/save \
  -H "Content-Type: application/json" \
  -H "x-metacampus-internal-key: $STORAGE_INTERNAL_KEY" \
  -d '{"test":true}'
```

## Contact

See `SECURITY.md` for the vulnerability reporting process.
