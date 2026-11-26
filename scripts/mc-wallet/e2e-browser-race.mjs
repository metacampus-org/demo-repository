#!/usr/bin/env node
/**
 * Playwright browser regression test for mC Wallet sign-in:
 *  1. Split-origin flow (browser on http://localhost:<port>/student, callback on LAN IP)
 *     WITH an in-flight poll teardown race (phase/re-render while GET /session is in flight).
 *  2. Empty-records network notice on /student after sign-in.
 *  3. Same-origin LAN IP flow (browser on http://<lan-ip>:<port>/student).
 *  4. Server error display when GET /session returns { success: false, error }.
 *
 *   BASE_URL=http://localhost:3222 FALCON_SIGN_BIN=/tmp/falcon-sign \
 *     NODE_PATH=/workspace/scope-unisignup/pw-runner/node_modules \
 *     node scripts/mc-wallet/e2e-browser-race.mjs
 */
import { execFileSync } from "node:child_process"
import { createHash, randomBytes } from "node:crypto"
import { createRequire } from "node:module"
import algosdk from "algosdk"

const require = createRequire(import.meta.url)
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright")

const BASE = process.env.BASE_URL || "http://localhost:3000"
const SIGNER = process.env.FALCON_SIGN_BIN || "/tmp/falcon-sign"

let failures = 0
const ok = (cond, label, extra = "") => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}${extra ? "  " + extra : ""}`)
  if (!cond) failures++
}

function falconSign(seedHex, msg) {
  const out = execFileSync(SIGNER, [seedHex], { input: Buffer.from(msg, "utf8") }).toString().trim().split("\n")
  return { pk: Buffer.from(out[0], "hex"), sig: Buffer.from(out[1], "hex") }
}

function falconAddress(pk, salt = 0) {
  const h = createHash("sha512-256")
    .update(Buffer.concat([Buffer.from("PQA"), Buffer.from("f1"), Buffer.from([salt]), pk]))
    .digest()
  return algosdk.encodeAddress(new Uint8Array(h))
}

async function signAndPostCallback(deepLink) {
  const u = new URL(deepLink)
  const sid = u.searchParams.get("sid")
  const nonce = u.searchParams.get("nonce")
  const callback = u.searchParams.get("callback")
  const origin = new URL(callback).origin
  const seed = randomBytes(32).toString("hex")
  const msg = `metaCAMPUS mC Wallet sign-in v1\norigin: ${origin}\nsession: ${sid}\nnonce: ${nonce}`
  const { pk, sig } = falconSign(seed, msg)
  const address = falconAddress(pk, 0)
  const res = await fetch(callback, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      v: "1",
      sid,
      nonce,
      address,
      publicKey: pk.toString("base64"),
      salt: 0,
      signature: sig.toString("base64"),
    }),
  })
  return { status: res.status, json: await res.json().catch(() => ({})), address, callback, origin }
}

const browser = await chromium.launch({ headless: true })
let lanOrigin = null

try {
  // 1. Split-origin (localhost browser -> LAN callback) + in-flight poll teardown race
  {
    const context = await browser.newContext()
    const page = await context.newPage()
    let sessionJson = null
    let cbResult = null
    let pollCount = 0

    await page.route("**/api/auth/mc-wallet/session**", async (route) => {
      const req = route.request()
      if (req.method() === "POST") {
        const res = await route.fetch()
        const body = await res.text()
        sessionJson = JSON.parse(body)
        await route.fulfill({ response: res, body })
        return
      }
      pollCount++
      if (pollCount === 1 && sessionJson && !cbResult) {
        cbResult = await signAndPostCallback(sessionJson.deepLink)
      }
      const res = await route.fetch()
      const body = await res.text()
      if (pollCount === 1) {
        // Trigger a phase change ("waiting" -> "opened") while Poll #1 (which already consumed
        // the server's one-time token) is still in flight.
        await page.evaluate(() => {
          document.querySelector('[data-testid="open-mc-wallet"]')?.click()
        })
        await new Promise((r) => setTimeout(r, 100))
      }
      await route.fulfill({ response: res, body })
    })

    await page.goto(`${BASE}/student`, { waitUntil: "networkidle" })
    await page.getByTestId("start-mc-wallet-sign-in").click()
    await page.getByTestId("mc-wallet-callback-url").waitFor({ timeout: 10000 })

    lanOrigin = sessionJson?.origin || null
    ok(
      Boolean(lanOrigin && new URL(BASE).origin !== lanOrigin),
      "split-origin: browser origin differs from callback origin",
      `${new URL(BASE).origin} vs ${lanOrigin}`
    )

    await page.getByTestId("student-signed-in").waitFor({ timeout: 10000 })
    const storedRaw = await page.evaluate(() => localStorage.getItem("metacampus_mcwallet_session"))
    const stored = storedRaw ? JSON.parse(storedRaw) : null
    ok(cbResult?.status === 200 && cbResult?.json?.success === true, "split-origin race: wallet POST callback → 200")
    ok(stored?.address === cbResult?.address && typeof stored?.token === "string", "split-origin race: browser keeps token & completes sign-in")

    await page.getByTestId("student-empty-network-records").waitFor({ timeout: 5000 })
    const emptyMsg = await page.getByTestId("student-empty-network-records").textContent()
    ok(
      Boolean(emptyMsg && emptyMsg.includes("no records on")),
      "empty network records notice shown after sign-in",
      emptyMsg?.trim()
    )

    await context.close()
  }

  // 2. Same-origin LAN IP sign-in
  if (lanOrigin) {
    const context = await browser.newContext()
    const page = await context.newPage()
    let sessionJson = null

    await page.route("**/api/auth/mc-wallet/session**", async (route) => {
      const req = route.request()
      const res = await route.fetch()
      const body = await res.text()
      if (req.method() === "POST") {
        sessionJson = JSON.parse(body)
        await route.fulfill({ response: res, body })
        await signAndPostCallback(sessionJson.deepLink)
        return
      }
      await route.fulfill({ response: res, body })
    })

    await page.goto(`${lanOrigin}/student`, { waitUntil: "networkidle" })
    await page.getByTestId("start-mc-wallet-sign-in").click()
    await page.getByTestId("student-signed-in").waitFor({ timeout: 10000 })
    const storedRaw = await page.evaluate(() => localStorage.getItem("metacampus_mcwallet_session"))
    const stored = storedRaw ? JSON.parse(storedRaw) : null
    ok(Boolean(stored?.address && stored?.token), "LAN IP origin: browser completes sign-in")
    await context.close()
  }

  // 3. Client displays error when poll returns { success: false, error }
  {
    const context = await browser.newContext()
    const page = await context.newPage()
    await page.route("**/api/auth/mc-wallet/session**", async (route) => {
      if (route.request().method() === "POST") {
        await route.continue()
        return
      }
      await route.fulfill({
        status: 400,
        contentType: "application/json",
        body: JSON.stringify({ success: false, error: "simulated_poll_failure" }),
      })
    })
    await page.goto(`${BASE}/student`, { waitUntil: "networkidle" })
    await page.getByTestId("start-mc-wallet-sign-in").click()
    await page.locator('[data-testid="mc-wallet-dialog"][data-phase="error"]').waitFor({ timeout: 10000 })
    const dialogText = await page.getByTestId("mc-wallet-dialog").textContent()
    ok(Boolean(dialogText && dialogText.includes("simulated_poll_failure")), "client surfaces poll error in dialog")
    await context.close()
  }
} finally {
  await browser.close()
}

console.log(failures ? `\n${failures} FAILED` : "\nALL PASSED")
process.exit(failures ? 1 : 0)
