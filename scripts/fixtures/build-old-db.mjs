#!/usr/bin/env node
// Build a fresh "old schema" SQLite database (as at commit eaad502a) from
// scripts/fixtures/old-db-eaad502a.sql, for migration tests.
//
//   node scripts/fixtures/build-old-db.mjs /tmp/old.db
//   OLD_DB=/tmp/old.db node scripts/admin/e2e-academics.mjs
//
// Refuses to overwrite an existing file. Output must stay out of git.
import { existsSync, readFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import Database from "better-sqlite3"

const out = process.argv[2]
if (!out) {
  console.error("usage: node scripts/fixtures/build-old-db.mjs <output.db>")
  process.exit(2)
}
const target = resolve(out)
if (existsSync(target)) {
  console.error(`refusing to overwrite ${target}`)
  process.exit(2)
}
const sql = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "old-db-eaad502a.sql"), "utf8")
const db = new Database(target)
db.exec(sql)
const version = db.pragma("user_version", { simple: true })
const transcripts = db.prepare("SELECT COUNT(*) AS c FROM transcripts").get().c
const signups = db.prepare("SELECT COUNT(*) AS c FROM university_signups").get().c
db.close()
if (version !== 0 || transcripts !== 1 || signups !== 1) {
  console.error(`unexpected fixture state: user_version=${version} transcripts=${transcripts} signups=${signups}`)
  process.exit(1)
}
console.log(`built ${target} (user_version 0, 1 transcript, 1 signup)`)
