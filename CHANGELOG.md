# Changelog

All notable changes to the metaCAMPUS demo repository are listed here.

## 0.1.3 (2026-11-26)

This sprint put the metaCAMPUS Badge Manager on Algorand TestNet, with a TestNet badge app (777395328) and auth app (777397044).

### TestNet deploy flow and docs

- New `docs/TESTNET_REDEPLOY.md` walks through deploying the auth app and the badge app on TestNet. It explains which app ID goes in which env var (`NEXT_PUBLIC_APP_ID` for auth, `NEXT_PUBLIC_BADGE_APP_ID` for badge), registering an issuer (Opt In to the auth app, then the super admin's `assignUniversityRole` call), pointing the app at TestNet, and checking the result in [Lora](https://lora.algokit.io/testnet).
- Each step names the app it targets (auth or badge). If you see "invalid ApplicationArgs index 0", you used the badge app ID where the auth app ID belongs.
- `docs/AUTH_CONTRACT_BASE64.txt` and `docs/BADGE_CONTRACT_BASE64.txt` now start with the compiled bytecode that Lora's program fields expect. The base64 TEAL source is still there, clearly labelled as source. Pasting it as a program gives Lora's "program version 35" error.
- The Lora instructions create an app with the App ID left empty and On Complete set to NoOp. Lora has no "Create" option.
- App IDs are read only from env by their full names, and an unset, empty or `0` value fails loudly. A build check confirms the IDs reach the browser bundle.

### Badge Manager

- On-chain badge requests from the badge app now show in the Badge Requests Queue, merged with the app's own records. A request in both places shows as one "Local + on-chain" row. If algod can't be reached, the queue shows local requests and a notice.
- A row approved in the app but not on chain is labelled "Not yet approved on chain".
- The Approve toast now says "Approved in the app" and that no transaction was signed or sent.
- `/api/storage/save` creates the `data/` folder itself, so it no longer returns 500 on a fresh clone.
- University admins can add, list and edit campuses, departments and courses. There is no delete; DELETE returns 405.

### mC Wallet QR sign-in diagnostics

- If the phone's callback hasn't arrived after about 20 seconds, the sign-in dialog shows a "Still waiting for the phone" notice with the exact callback URL the phone has to reach.
- In development only, the server logs the callback URL it put in the QR, where that URL came from, and every callback attempt with its status. It never logs tokens, keys, signatures or nonces, and it logs nothing in production.

### Tests

- `scripts/check-app-ids.mjs` checks how app IDs are read from env and, with `--bundle`, that a finished build inlined them.
- `check-chain-queue` covers the queue merge and the on-chain label.
- An old-schema database fixture tests the academics migration.

### Cleanup

- Removed the unused `database/` folder (`crud.ts`, `db.ts`, `types.ts` and `metacampus_db.sh`). Nothing imported it, and its sample tables had `private_key` columns.
- Removed a tracked secret-scanner cache (`.cache_ggshield`) and added it to `.gitignore`.
- Removed five unused placeholder images from `public/`.
- Example LAN addresses in the docs now use the documentation address `192.0.2.10`.
- The version is now 0.1.3, moving straight from 0.1.1.

### Known limitations

- **Badge app storage is nearly full.** The badge app keeps everything in global state, with 10 text and 10 number slots fixed when it was created. Each request uses one of each. With 4 requests it uses 5 of 10 text slots and 6 of 10 number slots, so about 4 more requests fill it, and fewer if approvals land on chain. See "Badge app storage limit" in `docs/TESTNET_REDEPLOY.md`.
- **Approve only updates the app's own records.** Nothing is signed or sent on chain. The `create_meta_badge` state key is about 310 bytes, over the 64-byte key limit, so on-chain Approve can't work in this version.
- **The badge contract doesn't check the call type.** Its program never reads `OnCompletion`, so any account could update or delete the app. This comes from reading the TEAL, not an on-chain test. It's acceptable for a TestNet demo.
- **Status polls count toward the sign-in rate limit.** The browser's mC Wallet status polls share a per-IP counter with the 20-a-minute `/api/auth` limit. After a long wait, pressing "New QR" can return 429 for up to a minute.

### Next sprint

The badge contract is planned to move to box storage, with one box per request keyed by its hash. The issued badge becomes a per-student ARC-3 or ARC-19 asset, and bulky evidence stays off chain, stored only as a hash. That fixes the storage, key length and call-type limits, and it needs a new deploy with new app IDs.
