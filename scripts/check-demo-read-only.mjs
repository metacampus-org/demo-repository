#!/usr/bin/env node
/**
 * Live check for DEMO_READ_ONLY against a running server.
 *   BASE_URL=http://localhost:3000 EXPECT_READ_ONLY=true node scripts/check-demo-read-only.mjs
 * With EXPECT_READ_ONLY=false it checks that nothing is blocked (switch off).
 */
const base = (process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
const expectRO = (process.env.EXPECT_READ_ONLY || 'true').toLowerCase() === 'true';

const blocked = [
  ['POST', '/api/storage/save'],
  ['POST', '/api/university-signups'],
  ['POST', '/api/approve-university'],
  ['POST', '/api/blockchain/badge-request'],
  ['POST', '/api/blockchain/approve-badge'],
  ['POST', '/api/update-transcript'],
  ['POST', '/api/admin/campuses'],
  ['PATCH', '/api/admin/campuses/1'],
  ['PUT', '/api/curriculum/courses/1'],
  ['DELETE', '/api/curriculum/courses/1'],
];
const open = [
  ['GET', '/api/storage/load'],
  ['POST', '/api/auth/mc-wallet/session'],
  ['POST', '/api/auth/challenge'],
  ['POST', '/api/blockchain/verify-badge'],
  ['POST', '/api/curriculum/validate/completion'],
  ['POST', '/api/university-signup'],
  // Google admin sign-in lives outside /api, so it needs no exemption.
  // GET /auth/logout is the confirm page; POST /auth/logout is the real sign-out.
  ['GET', '/auth/unauthorized'],
  ['GET', '/auth/logout'],
  ['POST', '/auth/logout'],
];

let fail = 0;
async function hit(method, path) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json' },
    body: method === 'GET' ? undefined : '{}',
    redirect: 'manual',
  });
  let body = null;
  try {
    body = await res.json();
  } catch {}
  return { status: res.status, readOnly: body?.readOnly === true };
}
for (const [m, p] of blocked) {
  const r = await hit(m, p);
  const isRO = r.status === 503 && r.readOnly;
  const ok = expectRO ? isRO : !isRO;
  if (!ok) fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${m} ${p} -> ${r.status}${r.readOnly ? ' readOnly' : ''}`);
}
for (const [m, p] of open) {
  const r = await hit(m, p);
  const ok = !r.readOnly && r.status !== 503;
  if (!ok) fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${m} ${p} -> ${r.status} (stays open)`);
}
console.log(fail ? `${fail} FAILED` : 'ALL PASS');
process.exit(fail ? 1 : 0);
