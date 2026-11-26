# Student sign-in with mC Wallet

Students sign in to the Student Portal with the **mC Wallet** iOS app. The app holds a native Falcon-1024 (post-quantum) Algorand account and signs a one-time challenge. Pera Wallet is still used where the browser has to sign transactions: University Signup (contract opt-in) and Super Admin.

## Flow (protocol v1)

1. The browser calls `POST /api/auth/mc-wallet/session`. The response includes:
   - `sid`, the session ID
   - a private `pollToken`
   - a deep link:
     ```
     mcwallet://auth?v=1&sid=<sid>&nonce=<nonce>&callback=<origin>/api/auth/mc-wallet/callback
     ```
2. The portal shows that link as a QR code (scan it with mC Wallet › Profile › Scan Badge Manager QR, or with the iPhone Camera). On a phone, the user taps **Open mC Wallet on this phone** instead.
3. mC Wallet shows the portal host. When the user approves, it signs the following UTF-8 text with `Falcon1024.sign`. There is no "TX" prefix and no trailing newline:
   ```
   metaCAMPUS mC Wallet sign-in v1
   origin: <origin>
   session: <sid>
   nonce: <nonce>
   ```
   It then POSTs `{v, sid, nonce, address, publicKey, salt, signature}` to the callback.
4. The server runs these checks in order:
   - the session exists, hasn't expired (5 minutes), and is still pending
   - the nonce matches
   - `address == SHA512_256("PQA"||"f1"||salt||publicKey)`
   - the signature verifies with `falcon-1024`
5. The browser polls `GET /api/auth/mc-wallet/session?sid&poll` every 2.5 s. Once verified, it receives the address and a session token (the same HMAC format as `lib/server-auth`) one time only, and stores both in localStorage.

The poll token never appears in the QR code. A person who scans someone else's QR can sign only as themselves, and the session's token goes only to the browser that started it.

## Configuration

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_MC_WALLET_DOWNLOAD_URL` | Target of the "Get mC Wallet" QR. Defaults to the placeholder `https://mc-wallet.invalid/download-placeholder`, because there is no App Store or TestFlight link yet. |
| `MC_WALLET_CALLBACK_BASE_URL` | Callback base URL embedded in the QR deep link (e.g. `http://<your-mac-LAN-IP>:3000`). In dev, falls back to the first non-internal LAN IPv4 + Next.js port `3000` (`PORT`, if set). Required in production (also falls back to legacy `NEXT_PUBLIC_PORTAL_URL` if set). Port `3001` is only the admin Google auth proxy and is not the student callback. |
| `AUTH_SESSION_SECRET` | HMAC secret for session tokens. Required in production. |

The student portal can be opened at `http://localhost:3000/student` (or the LAN equivalent on port 3000). Admin Google sign-in still uses `http://localhost:3001`. The QR callback uses `MC_WALLET_CALLBACK_BASE_URL` so the phone posts to Next.js on port 3000, not to the admin proxy. If your Mac has a VPN or several network adapters, set `MC_WALLET_CALLBACK_BASE_URL` explicitly to the Wi-Fi IP (for example `http://192.168.1.20:3000`) and allow the macOS incoming-connections prompt for `node`.

## Limits

- Sessions live in process memory (`globalThis` Map). Run one instance, or move the sessions to Redis or the database before scaling out.
- Only native Falcon accounts are accepted. An older Ed25519 address rekeyed to Falcon is refused by the app.
- The server checks the address binding for the salt it is given. It does not re-run go-algorand's canonical-salt (not-on-curve) search.
- The student hash stays separate from the wallet. The existing Student Portal still pre-fills the lookup field with the wallet address, as it did with Pera.

## Testing

```bash
# Test-only signer built from the iOS app's vendored algorand/falcon C sources
scripts/mc-wallet/build-falcon-sign.sh "<mC-Wallet-iOS>/ios-prototype/mC Wallet/mC Wallet/Vendor/CFalcon" /tmp/falcon-sign
npm run build && AUTH_SESSION_SECRET=$(openssl rand -hex 32) npx next start -p 3000 &
BASE_URL=http://localhost:3000 FALCON_SIGN_BIN=/tmp/falcon-sign node scripts/mc-wallet/e2e-callback.mjs
# Optional cross-check with a Swift-made signature:
#   (iOS repo) PORTAL_FIXTURE_OUT=/tmp/portal_signin_fixture.json swift test
#   SWIFT_FIXTURE=/tmp/portal_signin_fixture.json node scripts/mc-wallet/e2e-callback.mjs
```

## License gap: `falcon-1024`

Server verification uses the npm package [`falcon-1024@0.2.0`](https://www.npmjs.com/package/falcon-1024), a WASM build of algorand/falcon. Neither the package nor its source repository includes a LICENSE file or a `license` field. The underlying algorand/falcon code is MIT-licensed, but the package itself has no grant. Before production, do one of the following:

- get a license from the author
- vendor or compile algorand/falcon to WASM in-house, which the iOS app already vendors under MIT
