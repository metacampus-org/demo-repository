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

## Developer wiki

| Developer | Username |
|-----------|----------|
| Charles | charles |
| Rohan | rohans |
| Tyler | tyler.rosa |
| George | george |

### Branches

Name feature work after the developer (e.g. `metacampus-george`) so ownership is obvious. Prefer one active personal branch; avoid a forest of one-off names. Merges to `master` go through SCRUM review (Product / leadership checks as agreed by the team).

### Environments

Local → reviewed merge → any shared demo/dev hosts. Do not treat a shared EC2 or Vercel preview as production for real student data. Contact info@metacampus.org for access questions; keep any SSH or API keys offline where possible.

For solution-architecture detail beyond this README, contact Alfred Armendariz (alfred@metacampus.org).

### Local TestNet emulation (institution side)

To run a local AVM that emulates TestNet for the five demo campuses, see `localnet/README.md`. Start AlgoKit LocalNet, copy `.env.localnet.example` to `.env.local`, then run `npm run localnet:deploy`. The app still defaults to public TestNet when those env vars are unset. Do not use `public/deploy.html` for LocalNet (it is hardcoded to TestNet).

---

*metaCAMPUS — credentials on Algorand. Hashes show integrity; they are not a FERPA certification or legal opinion.*
