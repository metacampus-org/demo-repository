#!/usr/bin/env node
/**
 * End-to-end test for University Admin campus / department / course management.
 *
 * Starts `next start` itself (run `npm run build` first) against a COPY of an
 * old-schema SQLite database, then checks:
 *   - migration: the copy gains campuses/departments/courses (user_version 1)
 *     and the existing transcripts / university_signups rows survive unchanged
 *   - the 401 guard on /api/admin/* (no session, bad signature, expired token)
 *   - CRUD + 400 / 404 / 409 handling, filters, and DELETE → 405 (no delete offered)
 *   - idempotence: a second server start on the migrated copy keeps the data
 *
 *   npm run build
 *   OLD_DB=/path/to/old.db node scripts/admin/e2e-academics.mjs
 *
 * OLD_DB is optional; without it an eaad502a-era database with one transcript
 * and one signup row is generated. The OLD_DB file itself is never modified.
 * Uses a random AUTH_SESSION_SECRET and signs admin tokens the same way
 * the Next.js admin routes do (HMAC-SHA256 over `mc-admin-session-v1.${payload}`).
 */
import { spawn } from "node:child_process"
import { createHash, createHmac, randomBytes } from "node:crypto"
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import path from "node:path"

const require = createRequire(import.meta.url)
const Database = require("better-sqlite3")
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..")
const PORT = Number(process.env.PORT || 3237)
const BASE = `http://127.0.0.1:${PORT}`
const SECRET = randomBytes(24).toString("hex")

let failures = 0
const ok = (cond, label, extra = "") => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}${extra ? "  " + extra : ""}`)
  if (!cond) failures++
}

// ---------------------------------------------------------------------------
// Old-schema database copy
// ---------------------------------------------------------------------------
const work = mkdtempSync(path.join(tmpdir(), "mc-academics-"))
const dbCopy = path.join(work, "metacampus.db")
const sha = (p) => createHash("sha256").update(readFileSync(p)).digest("hex")
let source = process.env.OLD_DB
let sourceHash = null
if (source) {
  if (!existsSync(source)) throw new Error(`OLD_DB not found: ${source}`)
  sourceHash = sha(source)
  copyFileSync(source, dbCopy)
} else {
  source = "(generated eaad502a schema)"
  const db = new Database(dbCopy)
  db.exec(`
    CREATE TABLE transcripts (id INTEGER PRIMARY KEY AUTOINCREMENT, studentAddress TEXT UNIQUE NOT NULL,
      universityAddress TEXT NOT NULL, courses TEXT NOT NULL, hash TEXT NOT NULL, ipfs_cid TEXT,
      createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL);
    CREATE TABLE university_signups (id INTEGER PRIMARY KEY AUTOINCREMENT, walletAddress TEXT,
      institutionName TEXT NOT NULL, contactName TEXT, contactTitle TEXT, contactEmail TEXT NOT NULL,
      contactPhone TEXT, institutionWebsite TEXT NOT NULL, verificationDocuments TEXT,
      status TEXT NOT NULL DEFAULT 'pending', submittedAt TEXT NOT NULL, reviewedAt TEXT,
      reviewedBy TEXT, rejectionReason TEXT);
    INSERT INTO transcripts VALUES (1,'STUDENTTEST','UNITEST','[]','h1',NULL,'2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z');
    INSERT INTO university_signups (institutionName, contactEmail, institutionWebsite, submittedAt)
      VALUES ('Example University','admin@example.edu','https://example.edu','2026-01-01T00:00:00.000Z');
  `)
  db.close()
}
const snapshot = (p) => {
  const db = new Database(p, { readonly: true })
  const out = {
    tables: db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name),
    version: db.pragma("user_version", { simple: true }),
    transcripts: db.prepare("SELECT * FROM transcripts ORDER BY id").all(),
    signups: db.prepare("SELECT * FROM university_signups ORDER BY id").all(),
  }
  db.close()
  return out
}
const before = snapshot(dbCopy)
console.log(`old DB: ${source} → copy ${dbCopy}`)
ok(!before.tables.includes("campuses") && before.version === 0, "copy starts on the old schema (no campuses, user_version 0)")

// ---------------------------------------------------------------------------
// Server
// ---------------------------------------------------------------------------
async function startServer() {
  const child = spawn(path.join(ROOT, "node_modules/.bin/next"), ["start", "-p", String(PORT), "-H", "127.0.0.1"], {
    cwd: ROOT,
    env: {
      ...process.env,
      NODE_ENV: "production",
      SQLITE_DB_PATH: dbCopy,
      AUTH_SESSION_SECRET: SECRET,
      ADMIN_EMAIL_ALLOWLIST: "admin@example.edu",
      SUPER_ADMIN_EMAIL_ALLOWLIST: "",
    },
    stdio: ["ignore", "pipe", "pipe"],
  })
  let log = ""
  child.stdout.on("data", (d) => (log += d))
  child.stderr.on("data", (d) => (log += d))
  for (let i = 0; i < 120; i++) {
    try {
      await fetch(`${BASE}/api/auth/admin-session`)
      return child
    } catch {
      await new Promise((r) => setTimeout(r, 500))
    }
  }
  child.kill("SIGTERM")
  throw new Error("next start did not come up:\n" + log)
}
const stopServer = (child) =>
  new Promise((resolve) => {
    child.once("exit", resolve)
    child.kill("SIGTERM")
  })

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------
function sign(claims = {}, secret = SECRET) {
  const now = Math.floor(Date.now() / 1000)
  const payload = Buffer.from(
    JSON.stringify({
      sub: "admin@example.edu", email: "admin@example.edu", name: "Test Admin",
      role: "university_admin", isSuperAdmin: false, provider: "google",
      iat: now, exp: now + 300, ...claims,
    })
  ).toString("base64url")
  return `${payload}.${createHmac("sha256", secret).update(`mc-admin-session-v1.${payload}`).digest("base64url")}`
}
const TOKEN = sign()

async function call(method, url, { body, token = TOKEN, cookie, raw } = {}) {
  const headers = {}
  if (token) headers["x-metacampus-admin-token"] = token
  if (cookie) headers.cookie = cookie
  if (body !== undefined || raw !== undefined) headers["content-type"] = "application/json"
  for (;;) {
    const r = await fetch(`${BASE}${url}`, {
      method, headers, body: raw !== undefined ? raw : body !== undefined ? JSON.stringify(body) : undefined,
    })
    if (r.status === 429) {
      // middleware rate limit (60/min per client); wait it out instead of failing
      const wait = Number(r.headers.get("retry-after") || 5)
      console.log(`      (rate limited, waiting ${wait}s)`)
      await new Promise((res) => setTimeout(res, wait * 1000 + 200))
      continue
    }
    const text = await r.text()
    let json = {}
    try { json = text ? JSON.parse(text) : {} } catch { json = { text } }
    return { status: r.status, json, data: json.data }
  }
}

// ---------------------------------------------------------------------------
// Run 1: migration + guard + CRUD
// ---------------------------------------------------------------------------
let run1Counts = null
let server = await startServer()
try {
  // 401 guard
  ok((await call("GET", "/api/admin/campuses", { token: null })).status === 401, "GET /api/admin/campuses without session → 401")
  ok((await call("POST", "/api/admin/departments", { token: null, body: { campusId: 1, name: "X", code: "X" } })).status === 401, "POST /api/admin/departments without session → 401")
  ok((await call("DELETE", "/api/admin/courses/1", { token: null })).status === 401, "DELETE /api/admin/courses/1 without session → 401")
  ok((await call("GET", "/api/admin/campuses", { token: sign({}, "wrong-secret") })).status === 401, "token signed with the wrong secret → 401")
  ok((await call("GET", "/api/admin/campuses", { token: sign({ exp: Math.floor(Date.now() / 1000) - 10 }) })).status === 401, "expired token → 401")
  ok((await call("GET", "/api/admin/campuses", { token: sign({ provider: "github" }) })).status === 401, "non-Google token → 401")
  ok((await call("GET", "/api/admin/campuses", { token: null, cookie: `mc_admin_session=${TOKEN}` })).status === 200, "signed mc_admin_session cookie → 200")

  // Campuses
  const list0 = await call("GET", "/api/admin/campuses")
  ok(list0.status === 200 && Array.isArray(list0.data) && list0.data.length === 0, "migrated DB lists 0 campuses")
  const north = await call("POST", "/api/admin/campuses", { body: { name: "North Campus", code: "NTH", location: "Springfield" } })
  ok(north.status === 201 && north.data.id && north.data.code === "NTH" && north.data.createdAt, "POST campus → 201", `${north.status}`)
  const south = await call("POST", "/api/admin/campuses", { body: { name: "South Campus", code: "STH" } })
  ok(south.status === 201, "POST second campus → 201")
  ok((await call("POST", "/api/admin/campuses", { body: { name: "Other", code: "nth" } })).status === 409, "duplicate campus code (case-insensitive) → 409")
  ok((await call("POST", "/api/admin/campuses", { body: { name: "north campus", code: "N2" } })).status === 409, "duplicate campus name → 409")
  ok((await call("POST", "/api/admin/campuses", { body: { code: "X1" } })).status === 400, "campus without name → 400")
  ok((await call("POST", "/api/admin/campuses", { body: { name: "Bad", code: "no/slash" } })).status === 400, "campus code with invalid characters → 400")
  ok((await call("POST", "/api/admin/campuses", { raw: "{not json" })).status === 400, "invalid JSON → 400")
  ok((await call("POST", "/api/admin/campuses", { body: { name: "X", code: "X", extra: 1 } })).status === 400, "unknown field → 400")
  ok((await call("GET", "/api/admin/campuses/999999")).status === 404, "GET missing campus → 404")
  ok((await call("GET", "/api/admin/campuses/abc")).status === 400, "non-numeric campus id → 400")
  const renamed = await call("PATCH", `/api/admin/campuses/${north.data.id}`, { body: { name: "North Campus (Main)" } })
  ok(renamed.status === 200 && renamed.data.name === "North Campus (Main)" && renamed.data.code === "NTH", "PATCH campus name → 200, code kept")
  ok((await call("PATCH", `/api/admin/campuses/${south.data.id}`, { body: { code: "NTH" } })).status === 409, "PATCH campus to a taken code → 409")
  ok((await call("PATCH", "/api/admin/campuses/999999", { body: { name: "Ghost" } })).status === 404, "PATCH missing campus → 404")
  ok((await call("PATCH", `/api/admin/campuses/${north.data.id}`, { body: { name: "" } })).status === 400, "PATCH campus with empty name → 400")

  // Departments
  const cs = await call("POST", "/api/admin/departments", { body: { campusId: north.data.id, name: "Computer Science", code: "CS" } })
  ok(cs.status === 201 && cs.data.campusId === north.data.id && cs.data.campusName === "North Campus (Main)", "POST department → 201")
  const math = await call("POST", "/api/admin/departments", { body: { campusId: north.data.id, name: "Mathematics", code: "MATH" } })
  ok(math.status === 201, "POST second department → 201")
  ok((await call("POST", "/api/admin/departments", { body: { campusId: north.data.id, name: "Computing", code: "cs" } })).status === 409, "duplicate department code on same campus → 409")
  const csSouth = await call("POST", "/api/admin/departments", { body: { campusId: south.data.id, name: "Computer Science", code: "CS" } })
  ok(csSouth.status === 201, "same department code on another campus → 201")
  ok((await call("POST", "/api/admin/departments", { body: { name: "No Campus", code: "NC" } })).status === 400, "department without campusId → 400")
  ok((await call("POST", "/api/admin/departments", { body: { campusId: 999999, name: "Ghost", code: "G" } })).status === 404, "department under missing campus → 404")
  const northDepts = await call("GET", `/api/admin/departments?campusId=${north.data.id}`)
  ok(northDepts.status === 200 && northDepts.data.length === 2 && northDepts.data.every((d) => d.campusId === north.data.id), "GET departments?campusId filters by campus")
  ok((await call("GET", "/api/admin/departments")).data.length === 3, "GET departments without filter lists all")
  ok((await call("GET", "/api/admin/departments?campusId=abc")).status === 400, "departments?campusId=abc → 400")
  ok((await call("GET", "/api/admin/departments?campusId=999999")).status === 404, "departments?campusId=<missing> → 404")
  const mathEdit = await call("PATCH", `/api/admin/departments/${math.data.id}`, { body: { name: "Mathematics & Statistics" } })
  ok(mathEdit.status === 200 && mathEdit.data.name === "Mathematics & Statistics", "PATCH department → 200")
  ok((await call("PATCH", `/api/admin/departments/${math.data.id}`, { body: { campusId: 999999 } })).status === 404, "PATCH department to missing campus → 404")

  // Courses
  const c101 = await call("POST", "/api/admin/courses", { body: { departmentId: cs.data.id, name: "Intro to Programming", code: "CS101", credits: 4, description: "Sample course" } })
  ok(c101.status === 201 && c101.data.credits === 4 && c101.data.departmentName === "Computer Science", "POST course → 201")
  const c201 = await call("POST", "/api/admin/courses", { body: { departmentId: cs.data.id, name: "Data Structures", code: "CS201", credits: 3 } })
  ok(c201.status === 201, "POST second course → 201")
  ok((await call("POST", "/api/admin/courses", { body: { departmentId: cs.data.id, name: "Dup", code: "cs101" } })).status === 409, "duplicate course code in same department → 409")
  ok((await call("POST", "/api/admin/courses", { body: { departmentId: csSouth.data.id, name: "Intro to Programming", code: "CS101" } })).status === 201, "same course code in another department → 201")
  ok((await call("POST", "/api/admin/courses", { body: { departmentId: cs.data.id, name: "Too Many", code: "CS999", credits: 99 } })).status === 400, "credits out of range → 400")
  ok((await call("POST", "/api/admin/courses", { body: { departmentId: 999999, name: "Ghost", code: "G1" } })).status === 404, "course under missing department → 404")
  const csCourses = await call("GET", `/api/admin/courses?departmentId=${cs.data.id}`)
  ok(csCourses.status === 200 && csCourses.data.length === 2, "GET courses?departmentId filters by department")
  ok((await call("GET", "/api/admin/courses?departmentId=999999")).status === 404, "courses?departmentId=<missing> → 404")
  const c201Edit = await call("PATCH", `/api/admin/courses/${c201.data.id}`, { body: { credits: null, description: "Updated" } })
  ok(c201Edit.status === 200 && c201Edit.data.credits === null && c201Edit.data.description === "Updated", "PATCH course → 200")

  // No delete: DELETE is not offered, so every admin DELETE → 405 and nothing is removed
  for (const [path, label] of [
    [`/api/admin/campuses/${north.data.id}`, "campus"],
    [`/api/admin/departments/${cs.data.id}`, "department"],
    [`/api/admin/courses/${c201.data.id}`, "course"],
  ]) {
    const r = await call("DELETE", path)
    ok(r.status === 405, `DELETE ${label} → 405`, `${r.status}`)
    ok((await call("GET", path)).status === 200, `${label} still there after DELETE attempt`)
  }
  ok((await call("DELETE", "/api/admin/campuses")).status === 405, "DELETE on the campuses list → 405")
  run1Counts = {
    campuses: (await call("GET", "/api/admin/campuses")).data.length,
    departments: (await call("GET", "/api/admin/departments")).data.length,
    courses: (await call("GET", "/api/admin/courses")).data.length,
  }
} finally {
  await stopServer(server)
}

// Migration result on the copy
const after = snapshot(dbCopy)
ok(["campuses", "departments", "courses"].every((t) => after.tables.includes(t)), "copy gained campuses, departments, courses tables")
ok(after.version === 1, "PRAGMA user_version is 1 after migration", `${after.version}`)
ok(JSON.stringify(after.transcripts) === JSON.stringify(before.transcripts) && after.transcripts.length >= 1, `existing transcripts row(s) unchanged (${after.transcripts.length})`)
ok(JSON.stringify(after.signups) === JSON.stringify(before.signups) && after.signups.length >= 1, `existing university_signups row(s) unchanged (${after.signups.length})`)
{
  const db = new Database(dbCopy, { readonly: true })
  const fks = [...db.prepare("PRAGMA foreign_key_list(departments)").all(), ...db.prepare("PRAGMA foreign_key_list(courses)").all()]
  ok(fks.length === 2 && fks.every((f) => f.on_delete === "RESTRICT"), "foreign keys declared ON DELETE RESTRICT")
  db.close()
}
if (sourceHash) ok(sha(process.env.OLD_DB) === sourceHash, "original OLD_DB file is unmodified")

// ---------------------------------------------------------------------------
// Run 2: idempotent re-open of the migrated copy
// ---------------------------------------------------------------------------
server = await startServer()
try {
  const campuses = await call("GET", "/api/admin/campuses")
  ok(campuses.status === 200 && run1Counts && campuses.data.length === run1Counts.campuses && run1Counts.campuses > 0, `second start on migrated DB keeps campuses (idempotent migration, ${campuses.data.length})`)
  const depts = await call("GET", "/api/admin/departments")
  const courses = await call("GET", "/api/admin/courses")
  ok(depts.data.length === run1Counts?.departments && courses.data.length === run1Counts?.courses, `…and departments (${depts.data.length}) and courses (${courses.data.length})`)
} finally {
  await stopServer(server)
}
const again = snapshot(dbCopy)
ok(again.version === 1 && JSON.stringify(again.transcripts) === JSON.stringify(before.transcripts) && JSON.stringify(again.signups) === JSON.stringify(before.signups), "old rows still intact after second start")

rmSync(work, { recursive: true, force: true })
console.log(failures ? `\n${failures} check(s) FAILED` : "\nAll checks passed")
process.exit(failures ? 1 : 0)
