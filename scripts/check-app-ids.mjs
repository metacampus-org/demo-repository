#!/usr/bin/env node
// App-ID checks for lib/app-ids.ts.
//
//   node scripts/check-app-ids.mjs            # unit checks (no build needed)
//   node scripts/check-app-ids.mjs --bundle   # check a finished `next build`
//
// --bundle expects the build to have run with the test IDs
//   NEXT_PUBLIC_APP_ID=987654321 NEXT_PUBLIC_BADGE_APP_ID=876543219
// (override with EXPECT_AUTH_APP_ID / EXPECT_BADGE_APP_ID) and checks that
// both IDs were inlined into the browser files under .next/static and that no
// browser file reads env by computed name (`process.env[`), which Next.js
// never inlines.
import { spawnSync } from "node:child_process"
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import ts from "typescript"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..")
let failures = 0
const ok = (cond, label, detail = "") => {
  if (!cond) failures++
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}${detail ? `  ${detail}` : ""}`)
}

function unit() {
  const src = readFileSync(join(ROOT, "lib/app-ids.ts"), "utf8")
  const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText
  const dir = mkdtempSync(join(tmpdir(), "app-ids-"))
  const mod = join(dir, "app-ids.mjs")
  writeFileSync(mod, js)
  // Each case runs in a fresh process: app-ids.ts reads env once at import.
  const probe = `
    const m = await import(${JSON.stringify(mod)})
    const run = (f) => { try { return { v: f() ?? null } } catch (e) { return { e: e.message } } }
    console.log(JSON.stringify({
      auth: run(m.getAuthAppId), badge: run(m.getBadgeAppId),
      reqAuth: run(m.requireAuthAppId), reqBadge: run(m.requireBadgeAppId),
    }))`
  const VARS = ["NEXT_PUBLIC_APP_ID", "NEXT_PUBLIC_BADGE_APP_ID", "NEXT_PUBLIC_ALGORAND_APP_ID"]
  const caseRun = (env) => {
    const clean = { ...process.env }
    for (const k of VARS) delete clean[k]
    const r = spawnSync(process.execPath, ["--input-type=module", "-e", probe], { env: { ...clean, ...env }, encoding: "utf8" })
    if (r.status !== 0) throw new Error(r.stderr)
    return JSON.parse(r.stdout.trim().split("\n").pop())
  }
  try {
    let r = caseRun({})
    ok(r.auth.v === null && r.badge.v === null, "nothing set: get* return undefined")
    ok(/NEXT_PUBLIC_APP_ID/.test(r.reqAuth.e ?? "") && /not configured/.test(r.reqAuth.e ?? ""), "nothing set: requireAuthAppId throws naming NEXT_PUBLIC_APP_ID")
    ok(/NEXT_PUBLIC_BADGE_APP_ID/.test(r.reqBadge.e ?? "") && /not configured/.test(r.reqBadge.e ?? ""), "nothing set: requireBadgeAppId throws naming NEXT_PUBLIC_BADGE_APP_ID")

    for (const [label, v] of [["empty", ""], ["whitespace", "   "], ["zero", "0"]]) {
      r = caseRun({ NEXT_PUBLIC_APP_ID: v, NEXT_PUBLIC_BADGE_APP_ID: v, NEXT_PUBLIC_ALGORAND_APP_ID: v })
      ok(r.auth.v === null && r.badge.v === null && !!r.reqAuth.e && !!r.reqBadge.e, `${label} values count as unset`)
    }

    r = caseRun({ NEXT_PUBLIC_APP_ID: "987654321", NEXT_PUBLIC_BADGE_APP_ID: "876543219" })
    ok(r.reqAuth.v === 987654321 && r.reqBadge.v === 876543219, "both set: auth and badge IDs read correctly")

    r = caseRun({ NEXT_PUBLIC_ALGORAND_APP_ID: "555555555" })
    ok(r.badge.v === 555555555 && r.auth.v === null, "legacy NEXT_PUBLIC_ALGORAND_APP_ID fills the badge ID only")

    r = caseRun({ NEXT_PUBLIC_BADGE_APP_ID: "876543219", NEXT_PUBLIC_ALGORAND_APP_ID: "555555555" })
    ok(r.badge.v === 876543219, "NEXT_PUBLIC_BADGE_APP_ID wins over the legacy alias")

    r = caseRun({ NEXT_PUBLIC_APP_ID: "abc", NEXT_PUBLIC_BADGE_APP_ID: "-5" })
    ok(/NEXT_PUBLIC_APP_ID/.test(r.auth.e ?? ""), "non-numeric auth ID throws naming the variable", r.auth.e)
    ok(/NEXT_PUBLIC_BADGE_APP_ID/.test(r.badge.e ?? ""), "negative badge ID throws naming the variable", r.badge.e)

    ok(/process\.env\.NEXT_PUBLIC_APP_ID\b/.test(src) && /process\.env\.NEXT_PUBLIC_BADGE_APP_ID\b/.test(src) && /process\.env\.NEXT_PUBLIC_ALGORAND_APP_ID\b/.test(src),
      "lib/app-ids.ts reads each variable by its full literal name")
    const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "")
    ok(!/process\.env\[/.test(code), "lib/app-ids.ts has no computed process.env[...] read outside comments")
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function bundle() {
  const dir = join(ROOT, ".next/static")
  try { statSync(dir) } catch { ok(false, ".next/static exists (run next build first)"); return }
  const auth = process.env.EXPECT_AUTH_APP_ID || "987654321"
  const badge = process.env.EXPECT_BADGE_APP_ID || "876543219"
  const files = []
  const walk = (d) => { for (const f of readdirSync(d, { withFileTypes: true })) { const p = join(d, f.name); f.isDirectory() ? walk(p) : p.endsWith(".js") && files.push(p) } }
  walk(dir)
  const hits = { auth: [], badge: [], computed: [] }
  for (const f of files) {
    const s = readFileSync(f, "utf8")
    if (s.includes(auth)) hits.auth.push(f)
    if (s.includes(badge)) hits.badge.push(f)
    if (s.includes("process.env[")) hits.computed.push(relative(ROOT, f))
  }
  ok(files.length > 0, `found ${files.length} browser .js files`)
  ok(hits.auth.length > 0, `auth app ID ${auth} is inlined in browser files (${hits.auth.length})`)
  ok(hits.badge.length > 0, `badge app ID ${badge} is inlined in browser files (${hits.badge.length})`)
  ok(hits.computed.length === 0, "no browser file reads process.env[...] by computed name", hits.computed.slice(0, 5).join(", "))
}

process.argv.includes("--bundle") ? bundle() : unit()
console.log(failures ? `\n${failures} check(s) FAILED` : "\nAll checks passed")
process.exit(failures ? 1 : 0)
