#!/usr/bin/env node
/**
 * Institution-side AlgoKit LocalNet deploy and smoke-test mint.
 *
 * For each campus: fund an issuer from the LocalNet KMD dispenser, opt it into
 * a shared auth app, assign the university role, deploy a badge app created by
 * that issuer, and mint 1–3 badges from awarded courses.
 *
 * Safety:
 *  - Refuses to run against a non-localhost algod, KMD, or indexer.
 *  - Never prints, logs, or writes mnemonics or private keys to
 *    localnet/.state.json. Keys stay in memory and are imported into the
 *    LocalNet KMD wallet when possible, then zeroed.
 *  - Does not use database/metacampus_db.sh.
 *
 * Artifacts:
 *  - Auth TEAL v6 from docs/AUTH_CONTRACT_BASE64.txt (source, compiled by algod)
 *  - Badge TEAL v6 from docs/metacampus-badge.arc32.json (ARC-32 clear program;
 *    do not use the typo-prefixed clear program in BADGE_CONTRACT_DEPLOYMENT.md)
 */

import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import algosdk from "algosdk"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, "..")
const STATE_PATH = path.join(__dirname, ".state.json")

const LOCALNET_TOKEN = "a".repeat(64)
const DEFAULT_ALGOD = "http://localhost:4001"
const DEFAULT_INDEXER = "http://localhost:8980"
const DEFAULT_KMD = "http://localhost:4002"
const DEFAULT_SLUGS = [
  "uw-bothell",
  "uw-seattle",
  "bellevue-college",
  "seattle-central",
  "ubc",
]
const DEFAULT_SMOKE = 3
const FUND_SUPER_ADMIN = 20_000_000
const FUND_ISSUER = 10_000_000
const AUTH_SCHEMA = {
  globalBytes: 1,
  globalInts: 0,
  localBytes: 0,
  localInts: 1,
}

function usage() {
  return `Usage: node localnet/deploy.mjs [--dry-run] [--verify] [--slugs=a,b] [--smoke=3]

  --dry-run   Load artifacts and catalogs, print the plan, do not talk to a network
  --verify    Read localnet/.state.json and query LocalNet (requires a running node)
  --slugs=    Comma-separated campus slugs (default: ${DEFAULT_SLUGS.join(",")})
  --smoke=    Max awarded badges to mint per campus (default: ${DEFAULT_SMOKE})

Environment (all optional; LocalNet defaults apply):
  LOCALNET_ALGOD_SERVER, LOCALNET_ALGOD_PORT, LOCALNET_ALGOD_TOKEN
  LOCALNET_KMD_SERVER, LOCALNET_INDEXER_SERVER
  NEXT_PUBLIC_ALGOD_* aliases are accepted, but non-localhost URLs are rejected.
`
}

function parseArgs(argv) {
  const args = {
    dryRun: false,
    verify: false,
    help: false,
    slugs: DEFAULT_SLUGS,
    smoke: DEFAULT_SMOKE,
  }
  for (const a of argv.slice(2)) {
    if (a === "--dry-run") args.dryRun = true
    else if (a === "--verify") args.verify = true
    else if (a === "--help" || a === "-h") args.help = true
    else if (a.startsWith("--slugs=")) {
      args.slugs = a
        .slice("--slugs=".length)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    } else if (a.startsWith("--smoke=")) {
      args.smoke = Number.parseInt(a.slice("--smoke=".length), 10)
      if (!Number.isFinite(args.smoke) || args.smoke < 0) {
        throw new Error(`Invalid --smoke value: ${a}`)
      }
    } else {
      throw new Error(`Unknown argument: ${a}\n${usage()}`)
    }
  }
  return args
}

function isLocalHost(url) {
  try {
    const u = new URL(url)
    return ["localhost", "127.0.0.1", "::1"].includes(u.hostname)
  } catch {
    return false
  }
}

function addrString(value) {
  if (value == null) throw new Error("empty address")
  if (typeof value === "string") return value
  if (typeof value.toString === "function") {
    const s = value.toString()
    if (s && s !== "[object Object]") return s
  }
  if (value.publicKey) return algosdk.encodeAddress(value.publicKey)
  throw new Error("unrecognized address type")
}

function publicKeyFromAddress(address) {
  const encoded = addrString(address)
  if (typeof algosdk.decodeAddress === "function") {
    return algosdk.decodeAddress(encoded).publicKey
  }
  return algosdk.Address.fromString(encoded).publicKey
}

function zeroKey(sk) {
  if (!sk) return
  try {
    if (typeof sk.fill === "function") sk.fill(0)
  } catch {
    // best-effort
  }
}

function extractBase64Block(text, label) {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const re = new RegExp(`${escaped}[^\\n]*\\n([A-Za-z0-9+/=\\s]+)`)
  const match = text.match(re)
  if (!match) throw new Error(`Could not find ${label} in artifact file`)
  const b64 = match[1].replace(/\s+/g, "")
  if (b64.length < 16) throw new Error(`Suspiciously short base64 for ${label}`)
  return b64
}

function loadAuthArtifacts() {
  const text = fs.readFileSync(path.join(ROOT, "docs", "AUTH_CONTRACT_BASE64.txt"), "utf8")
  const approvalB64 = extractBase64Block(text, "APPROVAL PROGRAM")
  const clearB64 = extractBase64Block(text, "CLEAR PROGRAM")
  return {
    approvalTeal: Buffer.from(approvalB64, "base64").toString("utf8"),
    clearTeal: Buffer.from(clearB64, "base64").toString("utf8"),
    schema: AUTH_SCHEMA,
  }
}

function loadBadgeArtifacts() {
  const arc = JSON.parse(
    fs.readFileSync(path.join(ROOT, "docs", "metacampus-badge.arc32.json"), "utf8"),
  )
  if (!arc.source?.approval || !arc.source?.clear) {
    throw new Error("docs/metacampus-badge.arc32.json is missing source programs")
  }
  if (String(arc.source.clear).startsWith("BoEBQw==")) {
    throw new Error(
      "Refusing typo-prefixed badge clear program. Use the ARC-32 clear program.",
    )
  }
  return {
    approvalTeal: Buffer.from(arc.source.approval, "base64").toString("utf8"),
    clearTeal: Buffer.from(arc.source.clear, "base64").toString("utf8"),
    schema: {
      globalBytes: arc.state.global.num_byte_slices,
      globalInts: arc.state.global.num_uints,
      localBytes: arc.state.local.num_byte_slices,
      localInts: arc.state.local.num_uints,
    },
  }
}

function assertTealLooksValid(teal, label) {
  const trimmed = teal.trim()
  if (!trimmed.startsWith("#pragma version")) {
    throw new Error(`${label} did not decode to TEAL (missing #pragma version)`)
  }
  if (!/version\s+6\b/.test(trimmed.split("\n")[0])) {
    throw new Error(`${label} is not TEAL v6 (committed artifacts are v6)`)
  }
}

function iterCourses(catalog) {
  const rows = []
  for (const dept of catalog.departments || []) {
    for (const course of dept.courses || []) {
      rows.push({
        departmentCode: dept.code,
        departmentName: dept.name,
        course,
      })
    }
  }
  return rows
}

function loadCatalog(slug) {
  const seedDir = path.join(__dirname, "seed")
  const privatePath = path.join(seedDir, `${slug}.json`)
  const samplePath = path.join(seedDir, `sample-${slug}.json`)
  if (fs.existsSync(privatePath)) {
    return {
      path: privatePath,
      source: "private",
      catalog: JSON.parse(fs.readFileSync(privatePath, "utf8")),
    }
  }
  if (fs.existsSync(samplePath)) {
    return {
      path: samplePath,
      source: "sample",
      catalog: JSON.parse(fs.readFileSync(samplePath, "utf8")),
    }
  }
  throw new Error(`No catalog for ${slug}: expected ${privatePath} or ${samplePath}`)
}

function badgeIdForCourse(course) {
  // Global state key is "badge_data" + arg1 and must be <= 64 bytes.
  const raw = String(course.code || "COURSE").replace(/\s+/g, "_")
  return raw.length <= 54 ? raw : raw.slice(0, 54)
}

function smokeBadges(catalog, limit) {
  return iterCourses(catalog)
    .filter((row) => row.course?.badge?.awarded === true)
    .slice(0, limit)
    .map((row) => ({
      id: badgeIdForCourse(row.course),
      code: row.course.code,
      title: row.course.title,
    }))
}

function clientsFromEnv() {
  const algodServer =
    process.env.LOCALNET_ALGOD_SERVER ||
    process.env.NEXT_PUBLIC_ALGOD_SERVER ||
    process.env.NEXT_PUBLIC_ALGOD_URL ||
    DEFAULT_ALGOD
  const algodPort =
    process.env.LOCALNET_ALGOD_PORT || process.env.NEXT_PUBLIC_ALGOD_PORT || ""
  const token =
    process.env.LOCALNET_ALGOD_TOKEN ||
    process.env.NEXT_PUBLIC_ALGOD_TOKEN ||
    LOCALNET_TOKEN
  const kmdServer = process.env.LOCALNET_KMD_SERVER || DEFAULT_KMD
  const indexerServer =
    process.env.LOCALNET_INDEXER_SERVER ||
    process.env.NEXT_PUBLIC_INDEXER_SERVER ||
    process.env.NEXT_PUBLIC_INDEXER_URL ||
    DEFAULT_INDEXER

  for (const [name, url] of [
    ["algod", algodServer],
    ["kmd", kmdServer],
    ["indexer", indexerServer],
  ]) {
    if (!isLocalHost(url)) {
      throw new Error(
        `${name} URL must be localhost for this script (refusing ${url}). This deploy is LocalNet-only.`,
      )
    }
  }

  return {
    algod: new algosdk.Algodv2(token, algodServer, algodPort),
    kmd: new algosdk.Kmd(token, kmdServer, ""),
    indexer: new algosdk.Indexer(token, indexerServer, ""),
    algodServer,
    kmdServer,
    indexerServer,
  }
}

async function compileTeal(algod, source, label) {
  const teal = source.endsWith("\n") ? source : `${source}\n`
  const resp = await algod.compile(teal).do()
  const result = resp.result || resp.Result
  if (!result) throw new Error(`algod compile returned no result for ${label}`)
  return new Uint8Array(Buffer.from(result, "base64"))
}

async function sendAndConfirm(algod, signerSk, txn) {
  const signed = txn.signTxn(signerSk)
  const sent = await algod.sendRawTransaction(signed).do()
  const txId = sent.txid || sent.txId
  if (!txId) throw new Error("sendRawTransaction did not return a txid")
  const confirmed = await algosdk.waitForConfirmation(algod, txId, 16)
  return { txId, confirmed }
}

function applicationIndex(confirmed) {
  const value =
    confirmed.applicationIndex ??
    confirmed["application-index"] ??
    confirmed.applicationID ??
    confirmed["application-id"] ??
    null
  return value == null ? null : Number(value)
}

async function getDispenser(kmd, algod) {
  const listed = await kmd.listWallets()
  const wallets = listed.wallets || []
  const wallet =
    wallets.find((w) => w.name === "unencrypted-default-wallet") || wallets[0]
  if (!wallet) {
    throw new Error("No KMD wallet found. Is AlgoKit LocalNet running?")
  }
  const handleResp = await kmd.initWalletHandle(wallet.id, "")
  const handle = handleResp.wallet_handle_token || handleResp.walletHandleToken
  if (!handle) throw new Error("KMD initWalletHandle returned no handle")
  const keysResp = await kmd.listKeys(handle)
  const addresses = keysResp.addresses || keysResp.keys || []
  if (!addresses.length) throw new Error("KMD default wallet has no keys")

  let best = null
  let bestBal = -1n
  for (const address of addresses) {
    const info = await algod.accountInformation(addrString(address)).do()
    const bal = BigInt(info.amount ?? info.Amount ?? 0)
    if (bal > bestBal) {
      bestBal = bal
      best = address
    }
  }

  const exported = await kmd.exportKey(handle, "", addrString(best))
  const sk = exported.private_key || exported.privateKey
  if (!sk) throw new Error("KMD exportKey returned no key")
  return {
    address: addrString(best),
    sk: new Uint8Array(sk),
    handle,
    walletName: wallet.name,
    balance: bestBal,
  }
}

async function importAccount(kmd, handle, account) {
  try {
    await kmd.importKey(handle, account.sk)
  } catch (err) {
    const msg = String(err?.message || err)
    if (!/already exists|duplicate/i.test(msg)) {
      console.warn("KMD importKey skipped (account remains in memory for this run)")
    }
  }
}

function newAccount() {
  const account = algosdk.generateAccount()
  return { address: addrString(account.addr), sk: account.sk }
}

async function fund(algod, dispenser, to, amount) {
  const suggestedParams = await algod.getTransactionParams().do()
  const txn = algosdk.makePaymentTxnWithSuggestedParamsFromObject({
    sender: dispenser.address,
    receiver: addrString(to),
    amount,
    suggestedParams,
  })
  await sendAndConfirm(algod, dispenser.sk, txn)
}

async function deployApp(algod, creator, programs) {
  const suggestedParams = await algod.getTransactionParams().do()
  const txn = algosdk.makeApplicationCreateTxnFromObject({
    sender: creator.address,
    suggestedParams,
    onComplete: algosdk.OnApplicationComplete.NoOpOC,
    approvalProgram: programs.approval,
    clearProgram: programs.clear,
    numGlobalByteSlices: programs.schema.globalBytes,
    numGlobalInts: programs.schema.globalInts,
    numLocalByteSlices: programs.schema.localBytes,
    numLocalInts: programs.schema.localInts,
  })
  const { confirmed, txId } = await sendAndConfirm(algod, creator.sk, txn)
  const appId = applicationIndex(confirmed)
  if (!appId) {
    throw new Error(`ApplicationCreate did not return an app id (txid ${txId})`)
  }
  return { appId, txId }
}

async function optIn(algod, account, appId) {
  const suggestedParams = await algod.getTransactionParams().do()
  const txn = algosdk.makeApplicationOptInTxnFromObject({
    sender: account.address,
    appIndex: appId,
    suggestedParams,
  })
  await sendAndConfirm(algod, account.sk, txn)
}

async function assignUniversityRole(algod, superAdmin, issuer, appId) {
  const suggestedParams = await algod.getTransactionParams().do()
  const txn = algosdk.makeApplicationNoOpTxnFromObject({
    sender: superAdmin.address,
    appIndex: appId,
    appArgs: [
      Uint8Array.from(Buffer.from("assignUniversityRole")),
      publicKeyFromAddress(issuer.address),
    ],
    accounts: [issuer.address],
    suggestedParams,
  })
  await sendAndConfirm(algod, superAdmin.sk, txn)
}

async function createMetaBadge(algod, issuer, appId, badgeId) {
  const suggestedParams = await algod.getTransactionParams().do()
  const txn = algosdk.makeApplicationNoOpTxnFromObject({
    sender: issuer.address,
    appIndex: appId,
    appArgs: [
      Uint8Array.from(Buffer.from("create_meta_badge")),
      Uint8Array.from(Buffer.from(badgeId)),
    ],
    suggestedParams,
  })
  const { txId } = await sendAndConfirm(algod, issuer.sk, txn)
  return txId
}

function writeState(state) {
  fs.writeFileSync(STATE_PATH, `${JSON.stringify(state, null, 2)}\n`, {
    encoding: "utf8",
    mode: 0o644,
  })
}

function planFromCatalogs(slugs, smoke) {
  const auth = loadAuthArtifacts()
  const badge = loadBadgeArtifacts()
  assertTealLooksValid(auth.approvalTeal, "auth approval")
  assertTealLooksValid(auth.clearTeal, "auth clear")
  assertTealLooksValid(badge.approvalTeal, "badge approval")
  assertTealLooksValid(badge.clearTeal, "badge clear")

  const campuses = slugs.map((slug) => {
    const loaded = loadCatalog(slug)
    if (loaded.catalog.slug && loaded.catalog.slug !== slug) {
      throw new Error(`Catalog slug mismatch for ${slug}: ${loaded.catalog.slug}`)
    }
    const awarded = iterCourses(loaded.catalog).filter(
      (row) => row.course?.badge?.awarded === true,
    ).length
    const total = iterCourses(loaded.catalog).length
    return {
      slug,
      name: loaded.catalog.name || slug,
      source: loaded.source,
      path: path.relative(ROOT, loaded.path),
      departments: (loaded.catalog.departments || []).length,
      courses: total,
      awarded,
      smoke: smokeBadges(loaded.catalog, smoke),
    }
  })

  return { auth, badge, campuses }
}

function printPlan(plan) {
  console.log("LocalNet institution deploy plan")
  console.log("  Auth: docs/AUTH_CONTRACT_BASE64.txt (TEAL v6)")
  console.log(
    `    schema global ${plan.auth.schema.globalBytes} bytes / ${plan.auth.schema.globalInts} ints, local ${plan.auth.schema.localBytes} bytes / ${plan.auth.schema.localInts} ints`,
  )
  console.log("  Badge: docs/metacampus-badge.arc32.json (TEAL v6, ARC-32 clear program)")
  console.log(
    `    schema global ${plan.badge.schema.globalBytes} bytes / ${plan.badge.schema.globalInts} ints, local ${plan.badge.schema.localBytes} bytes / ${plan.badge.schema.localInts} ints`,
  )
  console.log("  Shared auth app, one badge app per campus (creator = campus issuer)")
  console.log("  Full catalogs stay off-chain; only smoke-test badges are minted")
  console.log("")
  for (const campus of plan.campuses) {
    const ids = campus.smoke.map((b) => b.id).join(", ") || "(none awarded)"
    console.log(
      `  ${campus.slug}  ${campus.name}  catalog=${campus.source}  courses=${campus.courses} awarded=${campus.awarded}  smoke=[${ids}]`,
    )
  }
}

async function verifyExisting() {
  if (!fs.existsSync(STATE_PATH)) {
    throw new Error(`No ${path.relative(ROOT, STATE_PATH)} to verify. Run the deploy first.`)
  }
  const state = JSON.parse(fs.readFileSync(STATE_PATH, "utf8"))
  const { algod } = clientsFromEnv()
  const status = await algod.status().do()
  console.log(
    `algod lastRound=${status.lastRound ?? status["last-round"]} authAppId=${state.authAppId}`,
  )
  const auth = await algod.getApplicationByID(state.authAppId).do()
  const creator =
    auth.params?.creator || auth.params?.Creator || auth.params?.creator
  console.log(`  auth creator=${creator} (expected super admin ${state.superAdminAddress})`)
  for (const [slug, campus] of Object.entries(state.campuses || {})) {
    const account = await algod.accountInformation(campus.issuerAddress).do()
    const local = account.appsLocalState || account["apps-local-state"] || []
    const appLocal = local.find(
      (entry) => Number(entry.id ?? entry.appId ?? entry["app-id"]) === Number(state.authAppId),
    )
    let role = "not-opted-in"
    const kv = appLocal?.keyValue || appLocal?.["key-value"] || []
    for (const entry of kv) {
      const key = Buffer.from(entry.key, "base64").toString("utf8")
      if (key === "Role") role = String(entry.value?.uint ?? entry.value?.Uint ?? "?")
    }
    const badge = await algod.getApplicationByID(campus.badgeAppId).do()
    const badgeCreator = badge.params?.creator || badge.params?.Creator
    console.log(
      `  ${slug} issuer=${campus.issuerAddress} role=${role} badgeAppId=${campus.badgeAppId} badgeCreator=${badgeCreator}`,
    )
  }
}

async function deploy(args) {
  const plan = planFromCatalogs(args.slugs, args.smoke)
  printPlan(plan)
  if (args.dryRun) {
    console.log("\nDry run only. No network calls, no accounts created.")
    return
  }

  const clients = clientsFromEnv()
  console.log(
    `\nConnecting to LocalNet algod=${clients.algodServer} kmd=${clients.kmdServer}`,
  )
  await clients.algod.status().do()

  const dispenser = await getDispenser(clients.kmd, clients.algod)
  console.log(
    `Dispenser ${dispenser.address} from KMD wallet ${dispenser.walletName} (balance withheld)`,
  )

  const held = [dispenser]
  try {
    const superAdmin = newAccount()
    held.push(superAdmin)
    await importAccount(clients.kmd, dispenser.handle, superAdmin)
    await fund(clients.algod, dispenser, superAdmin.address, FUND_SUPER_ADMIN)
    console.log(`Super admin ${superAdmin.address}`)

    const [authApproval, authClear, badgeApproval, badgeClear] = await Promise.all([
      compileTeal(clients.algod, plan.auth.approvalTeal, "auth approval"),
      compileTeal(clients.algod, plan.auth.clearTeal, "auth clear"),
      compileTeal(clients.algod, plan.badge.approvalTeal, "badge approval"),
      compileTeal(clients.algod, plan.badge.clearTeal, "badge clear"),
    ])

    const authDeployed = await deployApp(clients.algod, superAdmin, {
      approval: authApproval,
      clear: authClear,
      schema: plan.auth.schema,
    })
    console.log(`Auth app id ${authDeployed.appId}`)

    const campuses = {}
    for (const campus of plan.campuses) {
      const issuer = newAccount()
      held.push(issuer)
      await importAccount(clients.kmd, dispenser.handle, issuer)
      await fund(clients.algod, dispenser, issuer.address, FUND_ISSUER)
      await optIn(clients.algod, issuer, authDeployed.appId)
      await assignUniversityRole(clients.algod, superAdmin, issuer, authDeployed.appId)
      const badgeDeployed = await deployApp(clients.algod, issuer, {
        approval: badgeApproval,
        clear: badgeClear,
        schema: plan.badge.schema,
      })

      const minted = []
      for (const badge of campus.smoke) {
        const txId = await createMetaBadge(
          clients.algod,
          issuer,
          badgeDeployed.appId,
          badge.id,
        )
        minted.push({ id: badge.id, code: badge.code, txId })
      }

      campuses[campus.slug] = {
        slug: campus.slug,
        name: campus.name,
        issuerAddress: issuer.address,
        badgeAppId: badgeDeployed.appId,
        catalogSource: campus.source,
        smokeBadges: minted,
      }
      console.log(
        `${campus.slug}: issuer=${issuer.address} badgeAppId=${badgeDeployed.appId} minted=${minted.length}`,
      )
    }

    const state = {
      network: "localnet",
      generatedAt: new Date().toISOString(),
      algod: clients.algodServer,
      indexer: clients.indexerServer,
      authAppId: authDeployed.appId,
      superAdminAddress: superAdmin.address,
      campuses,
    }
    writeState(state)
    console.log(`Wrote ${path.relative(ROOT, STATE_PATH)} (addresses and app ids only)`)
    console.log(
      "Copy authAppId into NEXT_PUBLIC_APP_ID and superAdminAddress into NEXT_PUBLIC_SUPER_ADMIN_WALLET in .env.local",
    )
  } finally {
    for (const account of held) zeroKey(account.sk)
  }
}

async function main() {
  const args = parseArgs(process.argv)
  if (args.help) {
    process.stdout.write(usage())
    return
  }
  if (args.verify && args.dryRun) {
    throw new Error("Use either --verify or --dry-run, not both")
  }
  if (args.verify) {
    await verifyExisting()
    return
  }
  await deploy(args)
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})
