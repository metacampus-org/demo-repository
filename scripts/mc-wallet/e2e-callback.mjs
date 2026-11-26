#!/usr/bin/env node
/**
 * End-to-end test of the mC Wallet sign-in callback against a running portal (npm start / npm run dev).
 * Signatures come from the vendored algorand/falcon C code the iOS app uses (see build-falcon-sign.sh),
 * so this checks Node verification against the same Falcon-1024 implementation as the phone.
 *
 *   BASE_URL=http://localhost:3000 FALCON_SIGN_BIN=/tmp/falcon-sign node scripts/mc-wallet/e2e-callback.mjs
 *   Optional: SWIFT_FIXTURE=path/to/portal_signin_fixture.json (written by the iOS swift test) is replayed too.
 */
import { execFileSync } from "node:child_process"
import { createHash, randomBytes } from "node:crypto"
import { readFileSync, existsSync } from "node:fs"
import algosdk from "algosdk"

const BASE = process.env.BASE_URL || "http://localhost:3000"
const SIGNER = process.env.FALCON_SIGN_BIN || "/tmp/falcon-sign"
let failures = 0
const ok = (cond, label, extra = "") => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}${extra ? "  " + extra : ""}`)
  if (!cond) failures++
}

function message(origin, sid, nonce) {
  return `metaCAMPUS mC Wallet sign-in v1\norigin: ${origin}\nsession: ${sid}\nnonce: ${nonce}`
}
function falconSign(seedHex, msg) {
  const out = execFileSync(SIGNER, [seedHex], { input: Buffer.from(msg, "utf8") }).toString().trim().split("\n")
  return { pk: Buffer.from(out[0], "hex"), sig: Buffer.from(out[1], "hex") }
}
function address(pk, salt) {
  const h = createHash("sha512-256").update(Buffer.concat([Buffer.from("PQA"), Buffer.from("f1"), Buffer.from([salt]), pk])).digest()
  return algosdk.encodeAddress(new Uint8Array(h))
}
async function startSession(extraHeaders = {}) {
  const r = await fetch(`${BASE}/api/auth/mc-wallet/session`, { method: "POST", headers: extraHeaders })
  const j = await r.json()
  const u = new URL(j.deepLink)
  return { ...j, nonce: u.searchParams.get("nonce"), callbackFromLink: u.searchParams.get("callback"), sidFromLink: u.searchParams.get("sid") }
}
async function post(body, callbackUrl = `${BASE}/api/auth/mc-wallet/callback`) {
  const r = await fetch(callbackUrl, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  })
  return { status: r.status, json: await r.json().catch(() => ({})) }
}
async function poll(s) {
  const r = await fetch(`${BASE}/api/auth/mc-wallet/session?sid=${s.sid}&poll=${encodeURIComponent(s.pollToken)}`)
  return r.json()
}
function bodyFor(s, seed, salt = 0, mutate = (b) => b) {
  const { pk, sig } = falconSign(seed, message(s.origin, s.sid, s.nonce))
  return mutate({ v: "1", sid: s.sid, nonce: s.nonce, address: address(pk, salt), publicKey: pk.toString("base64"), salt, signature: sig.toString("base64") })
}

const seed = randomBytes(32).toString("hex")
const otherSeed = randomBytes(32).toString("hex")

// 1. Deep link shape + valid signature
{
  const s = await startSession()
  ok(s.deepLink.startsWith("mcwallet://auth?v=1&"), "deep link uses mcwallet://auth v1", s.deepLink.slice(0, 40) + "…")
  ok(s.sidFromLink === s.sid && !s.deepLink.includes(s.pollToken), "deep link carries sid, never the poll token")
  ok(s.callbackFromLink === `${s.origin}/api/auth/mc-wallet/callback`, "callback is bound to portal origin")
  ok((await poll(s)).status === "pending", "poll is pending before signing")
  const body = bodyFor(s, seed)
  const r = await post(body)
  ok(r.status === 200 && r.json.address === body.address, "valid Falcon-1024 signature → 200", `${r.status}`)
  const p = await poll(s)
  ok(p.status === "verified" && p.address === body.address && typeof p.token === "string", "poll → verified + session token")
  const [payload] = (p.token || "").split(".")
  const claims = JSON.parse(Buffer.from(payload || "", "base64url").toString() || "{}")
  ok(claims.sub === body.address && claims.amr === "mc-wallet-falcon1024", "token subject is the Falcon address")
  ok((await poll(s)).status === "expired", "token is handed out once (session consumed)")
  const replay = await post(body)
  ok(replay.status === 410 || replay.status === 409, "replaying the same callback is rejected", `${replay.status}`)
}
// 2. Tampered signature
{
  const s = await startSession()
  const r = await post(bodyFor(s, seed, 0, (b) => {
    const sig = Buffer.from(b.signature, "base64"); sig[sig.length - 5] ^= 0x01
    return { ...b, signature: sig.toString("base64") }
  }))
  ok(r.status === 401, "flipped signature byte → 401", `${r.status} ${r.json.error || ""}`)
  ok((await poll(s)).status === "pending", "session stays pending after a bad signature")
  // Same session can still be completed by the real wallet
  const good = await post(bodyFor(s, seed))
  ok(good.status === 200, "same session still accepts the genuine signature", `${good.status}`)
}
// 3. Address not bound to public key
{
  const s = await startSession()
  const other = falconSign(otherSeed, "x")
  const r = await post(bodyFor(s, seed, 0, (b) => ({ ...b, address: address(other.pk, 0) })))
  ok(r.status === 401, "address of a different key → 401", `${r.status}`)
}
// 4. Signature over a different origin (phishing site relaying the QR)
{
  const s = await startSession()
  const { pk, sig } = falconSign(seed, message("https://evil.example", s.sid, s.nonce))
  const r = await post({ v: "1", sid: s.sid, nonce: s.nonce, address: address(pk, 0), publicKey: pk.toString("base64"), salt: 0, signature: sig.toString("base64") })
  ok(r.status === 401, "signature bound to another origin → 401", `${r.status}`)
}
// 5. Wrong nonce
{
  const s = await startSession()
  const r = await post(bodyFor(s, seed, 0, (b) => ({ ...b, nonce: "00" + b.nonce.slice(2) })))
  ok(r.status === 401, "wrong nonce → 401", `${r.status}`)
}
// 6. Split-origin flow (browser on BASE e.g. localhost, callback posted to callbackFromLink e.g. LAN IP) + malformed body
{
  const s = await startSession({ Origin: BASE })
  const callbackUrl = s.callbackFromLink
  ok(typeof callbackUrl === "string" && callbackUrl.endsWith("/api/auth/mc-wallet/callback"), "split-origin: session provides callback URL", callbackUrl)
  const nullBody = await post(null, callbackUrl)
  ok(nullBody.status === 400 && nullBody.json.success === false && typeof nullBody.json.error === "string", "null JSON body → 400 JSON error", `${nullBody.status}`)
  if (new URL(BASE).origin !== new URL(callbackUrl).origin) {
    const mismatched = await post(bodyFor(s, seed, 0, (b) => ({ ...b, origin: new URL(BASE).origin })), callbackUrl)
    ok(mismatched.status === 401 && mismatched.json.success === false, "split-origin: browser origin in body.origin rejected → 401", `${mismatched.status}`)
  }
  const r = await post(bodyFor(s, seed), callbackUrl)
  ok(r.status === 200 && r.json.success === true && r.json.address === address(falconSign(seed, message(s.origin, s.sid, s.nonce)).pk, 0), "split-origin: wallet POST to callback URL → 200", `${r.status}`)
  const p = await poll(s)
  ok(p.status === "verified" && typeof p.token === "string", "split-origin: browser poll on BASE → verified + token")
}
// 7. Optional: signature produced by the Swift app code (PortalSignIn + KeychainWallet.signChallenge path)
if (process.env.SWIFT_FIXTURE && existsSync(process.env.SWIFT_FIXTURE)) {
  const fx = JSON.parse(readFileSync(process.env.SWIFT_FIXTURE, "utf8"))
  const pk = Buffer.from(fx.publicKey, "base64")
  ok(address(pk, fx.salt) === fx.address, "Swift fixture: Node derives the same Falcon address as Swift")
  const { verifyCompressed } = await import("falcon-1024")
  const msg = Buffer.from(message(fx.origin, fx.sid, fx.nonce), "utf8")
  ok(Buffer.from(fx.message, "utf8").equals(msg), "Swift fixture: message bytes identical to Node's")
  ok(verifyCompressed(pk, Buffer.from(fx.signature, "base64"), msg) === true, "Swift fixture: Swift signature verifies in Node")
}

console.log(failures ? `\n${failures} FAILED` : "\nALL PASSED")
process.exit(failures ? 1 : 0)
