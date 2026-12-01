# Security and Risk Documentation

## metaBADGES

metaBADGES are permanent once issued. Withdrawal and eligibility decisions stay in institution systems.

## Resolved Vulnerabilities

### ws Denial of Service (DoS) Vulnerability - RESOLVED ✅

- **Advisory:** [GHSA-3h5v-q93c-6h6q](https://github.com/advisories/GHSA-3h5v-q93c-6h6q)
- **Severity:** High
- **Resolution:** npm overrides force `ws` >= 8.17.1
- **Status:** ✅ RESOLVED

### Unauthenticated Storage Endpoints - RESOLVED ✅ (Phase 1)

- **Files:** `app/api/storage/save|load/route.ts`
- **Resolution:** Require `x-metacampus-internal-key` / `STORAGE_INTERNAL_KEY`; disabled in production without key; 2 MB limit
- **Status:** ✅ RESOLVED – 2026-10-14

### Open University Signup List - RESOLVED ✅ (Phase 2)

- **File:** `app/api/university-signups/route.ts`
- **Resolution:** `requireSuperAdmin()` + optional signed challenge
- **Status:** ✅ RESOLVED – 2026-10-14

### Missing Rate Limiting - RESOLVED ✅ (Phase 2)

- **Files:** `lib/rate-limit.ts`, `middleware.ts`
- **Resolution:** In-memory sliding window — 60 req/min general API, 20 req/min privileged routes
- **Note:** Single-instance only. For multi-instance production use Redis / Upstash.
- **Status:** ✅ RESOLVED (demo-grade) – 2026-10-14

### Wallet Auth Challenge / Session Tokens - FOUNDATION ✅ (Phase 2 / Issue #8)

- **Files:** `app/api/auth/challenge/route.ts`, `lib/server-auth.ts`
- **Flow:**
  1. `GET /api/auth/challenge` → `{ nonce, message: "metaCAMPUS:auth:<nonce>" }`
  2. Client signs `message` with Algorand wallet
  3. `POST /api/auth/challenge` `{ address, nonce, signature }` → `{ token }` (HMAC session, default 1h)
  4. Subsequent API calls: `Authorization: Bearer <token>`
- **Env:** `AUTH_SESSION_SECRET` (required in production), `AUTH_SESSION_TTL_SEC` (optional), `REQUIRE_SIGNED_CHALLENGE=true` to enforce
- **Status:** ✅ Foundation landed – client signing UX still needed for full enforcement

## Phase 2 Status Summary

| Item | Status |
|------|--------|
| Shared auth helpers | ✅ |
| Protect university-signups list | ✅ |
| approve/reject/update-transcript on-chain checks | ✅ (pre-existing) |
| Rate limiting on `/api/*` | ✅ (in-memory) |
| Nonce challenge + session token endpoint | ✅ |
| Bearer token accepted by server-auth | ✅ |
| Client signs challenge (wallet UX) | ⬜ Client work |
| Enforce `REQUIRE_SIGNED_CHALLENGE` | ⬜ After client ready |
| Multi-instance rate limit (Redis) | ⬜ Production hardening |
| Admin wallet rotation (ops) | ⬜ See procedure below |

## Super-Admin Wallet Rotation Procedure

> **Do this if the current super-admin key may have been exposed, was ever committed, or lacks offline backup.**

1. **Generate a new Algorand account** offline (hardware wallet or air-gapped `goal account new`).
2. **Fund** the new address with enough ALGO for opt-in + admin transactions.
3. **Update on-chain super-admin** (contract global state) via the existing admin transition path, if the contract supports it. Otherwise redeploy with the new creator and migrate app ID.
4. **Update env** (never commit):
   ```bash
   NEXT_PUBLIC_SUPER_ADMIN_WALLET=<new_58_char_address>
   # Prefer on-chain getSuperAdminAddress() as source of truth going forward
   ```
5. **Store the private key** in cold storage / hardware wallet only. Document recovery location for the SCRUM lead.
6. **Retire the old key:** ensure it cannot sign; mark old address in this file as retired with date.
7. **Verify:**
   ```bash
   curl -s http://localhost:3000/api/university-signups \
     -H "x-wallet-address: <new_address>"
   # Expect 200 only if new address is on-chain super admin
   ```
8. Record completion date and operator initials below.

| Date | Operator | Old address (prefix) | New address (prefix) | Notes |
|------|----------|----------------------|----------------------|-------|
| _pending_ | | | | |

## Remaining Medium Risks

### Client-Exposed Configuration
- Move server-only tokens off `NEXT_PUBLIC_*` (see `lib/env-validation.ts`).

### SQLite File DB
- Demo only. Tracked in Issue #12 (PostgreSQL).

### Proof of Wallet Ownership
- Address-string + on-chain role is in place.
- Full cryptographic ownership is available via `/api/auth/challenge`; enable `REQUIRE_SIGNED_CHALLENGE=true` once the client signs challenges.

## Verification Commands

```bash
npm ls ws && npm audit

# Storage locked
curl -s -o /dev/null -w "%{http_code}\n" -X POST http://localhost:3000/api/storage/save -H "Content-Type: application/json" -d '{}'
# Expect 401

# Signups locked
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3000/api/university-signups
# Expect 401

# Challenge flow
curl -s http://localhost:3000/api/auth/challenge | jq .
# Expect { success, nonce, message }

# Rate limit (optional stress)
for i in $(seq 1 25); do curl -s -o /dev/null -w "%{http_code} " http://localhost:3000/api/university-signups; done; echo
# Eventually 429
```

## Contact

See `SECURITY.md` for vulnerability reporting.
