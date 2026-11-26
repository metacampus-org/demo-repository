const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const passport = require('passport');
const { createAuthApp } = require('./auth-server');
const {
  ADMIN_COOKIE_NAME,
  ADMIN_TOKEN_HEADER,
  verifyAdminToken,
  loadLocalEnvFiles,
} = require('./lib/auth-helpers');

class MockGoogleStrategy extends passport.Strategy {
  constructor(verify, getProfile) {
    super();
    this.name = 'google';
    this._verify = verify;
    this._getProfile = getProfile;
  }
  authenticate(req) {
    if (req.path === '/auth/google') {
      return this.redirect('https://accounts.google.com/o/oauth2/v2/auth?mock=1');
    }
    const profile = this._getProfile(req);
    this._verify('mock-access', 'mock-refresh', profile, (err, user, info) => {
      if (err) return this.error(err);
      if (!user) return this.fail(info);
      return this.success(user, info);
    });
  }
}

function request(port, method, reqPath, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { hostname: '127.0.0.1', port, path: reqPath, method, headers },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      }
    );
    req.on('error', reject);
    req.end();
  });
}

function extractCookies(setCookieHeaders = []) {
  const jar = {};
  for (const raw of setCookieHeaders) {
    const [pair] = raw.split(';');
    const eq = pair.indexOf('=');
    if (eq > 0) {
      const k = pair.slice(0, eq).trim();
      const v = pair.slice(eq + 1).trim();
      if (v === '') delete jar[k];
      else jar[k] = v;
    }
  }
  return jar;
}

function cookieHeader(jar) {
  return Object.entries(jar)
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

async function run() {
  const SHARED_SECRET = 'test-shared-secret-32-chars-minimum-ok';
  const ALLOWLIST = 'allowed.admin@example.edu';

  // 1. Test real GoogleStrategy redirect URL
  {
    const { app } = createAuthApp({
      skipEnvLoad: true,
      env: {
        NODE_ENV: 'test',
        GOOGLE_CLIENT_ID: 'test-google-client-id',
        GOOGLE_CLIENT_SECRET: 'test-google-client-secret',
        GOOGLE_CALLBACK_URL: 'http://localhost:3101/auth/google/callback',
        AUTH_PROXY_SESSION_SECRET: 'test-session-secret',
        ADMIN_AUTH_SHARED_SECRET: SHARED_SECRET,
        ADMIN_EMAIL_ALLOWLIST: ALLOWLIST,
      },
      upstreamHandler: (_req, res) => res.status(200).send('OK'),
    });

    const server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const { port } = server.address();
    try {
      const res = await request(port, 'GET', '/auth/google?returnTo=/super-admin');
      assert.strictEqual(res.status, 302, 'Real GoogleStrategy should redirect 302');
      const loc = res.headers.location || '';
      assert.ok(
        loc.startsWith('https://accounts.google.com/o/oauth2/v2/auth'),
        `Expected Google OAuth redirect, got: ${loc}`
      );
      assert.ok(
        loc.includes(encodeURIComponent('http://localhost:3101/auth/google/callback')),
        `Expected localhost callback URI in redirect: ${loc}`
      );
      console.log('PASS 1: Real GoogleStrategy redirects to accounts.google.com with localhost callback');
    } finally {
      server.close();
    }
  }

  // 2. Test routing gates, allowlist enforcement, verified check, header stripping, signed token
  let nextMockProfile = null;
  let lastUpstreamHeaders = null;

  const { app } = createAuthApp({
    skipEnvLoad: true,
    env: {
      NODE_ENV: 'test',
      AUTH_PROXY_SESSION_SECRET: 'test-session-secret',
      ADMIN_AUTH_SHARED_SECRET: SHARED_SECRET,
      ADMIN_EMAIL_ALLOWLIST: ALLOWLIST,
    },
    strategy: (verify) => new MockGoogleStrategy(verify, () => nextMockProfile),
    upstreamHandler: (req, res) => {
      lastUpstreamHeaders = { ...req.headers };
      res.status(200).json({ path: req.path, hasToken: Boolean(req.headers[ADMIN_TOKEN_HEADER]) });
    },
  });

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();

  try {
    // Public routes pass without auth
    for (const pub of ['/', '/student', '/verify', '/university-signup']) {
      lastUpstreamHeaders = null;
      const res = await request(port, 'GET', pub, {
        [ADMIN_TOKEN_HEADER]: 'forged-client-header',
      });
      assert.strictEqual(res.status, 200, `Public route ${pub} should pass through`);
      assert.strictEqual(
        lastUpstreamHeaders[ADMIN_TOKEN_HEADER],
        undefined,
        'Spoofed admin token header must be stripped when unauthenticated'
      );
    }
    console.log('PASS 2: Public routes pass unauthenticated & spoofed admin headers are stripped');

    // Unauthenticated admin page -> 302 to /auth/login
    for (const adminPage of ['/university-admin', '/university-admin/transcript', '/super-admin']) {
      const res = await request(port, 'GET', adminPage);
      assert.strictEqual(res.status, 302, `${adminPage} should redirect when unauthenticated`);
      assert.ok(
        (res.headers.location || '').startsWith('/auth/login?returnTo='),
        `Expected redirect to /auth/login, got ${res.headers.location}`
      );
    }
    console.log('PASS 3: Unauthenticated /university-admin & /super-admin redirect to /auth/login');

    // Unauthenticated privileged APIs -> 401
    for (const [method, api] of [
      ['GET', '/api/university-signups'],
      ['POST', '/api/approve-university'],
      ['POST', '/api/reject-university'],
      ['POST', '/api/update-transcript'],
      ['POST', '/api/blockchain/approve-badge'],
      ['POST', '/api/blockchain/mint-badge'],
      ['POST', '/api/curriculum/courses'],
      ['GET', '/api/admin/campuses'],
      ['POST', '/api/admin/departments'],
      ['DELETE', '/api/admin/courses/1'],
    ]) {
      const res = await request(port, method, api, { 'x-wallet-address': 'A'.repeat(58) });
      assert.strictEqual(res.status, 401, `${method} ${api} must return 401 even with x-wallet-address`);
    }
    console.log('PASS 4: Unauthenticated privileged APIs return 401 (raw x-wallet-address rejected)');

    // Mocked Google profile: non-allowlisted verified email -> denied
    nextMockProfile = {
      id: 'u-intruder',
      displayName: 'Intruder',
      emails: [{ value: 'intruder@gmail.com', verified: true }],
      _json: { email: 'intruder@gmail.com', email_verified: true },
    };
    const deniedRes = await request(port, 'GET', '/auth/google/callback');
    assert.strictEqual(deniedRes.status, 302);
    assert.ok(
      (deniedRes.headers.location || '').includes('/auth/unauthorized?reason=email_not_allowlisted'),
      `Expected email_not_allowlisted redirect, got ${deniedRes.headers.location}`
    );
    const deniedCookies = extractCookies(deniedRes.headers['set-cookie']);
    assert.strictEqual(deniedCookies[ADMIN_COOKIE_NAME], undefined, 'No admin cookie on denial');
    console.log('PASS 5: Non-allowlisted Google profile is denied with no session cookie');

    // Mocked Google profile: allowlisted but unverified email -> denied
    nextMockProfile = {
      id: 'u-unverified',
      displayName: 'Unverified',
      emails: [{ value: 'allowed.admin@example.edu', verified: false }],
      _json: { email: 'allowed.admin@example.edu', email_verified: false },
    };
    const unverifiedRes = await request(port, 'GET', '/auth/google/callback');
    assert.strictEqual(unverifiedRes.status, 302);
    assert.ok(
      (unverifiedRes.headers.location || '').includes('unverified_or_missing_email'),
      `Expected unverified_or_missing_email, got ${unverifiedRes.headers.location}`
    );
    console.log('PASS 6: Unverified email on allowlist is denied');

    // Mocked Google profile: allowlisted + verified email -> allowed + cookie + signed header
    nextMockProfile = {
      id: 'u-george',
      displayName: 'Allowed Admin',
      emails: [{ value: 'Allowed.Admin@Example.EDU', verified: true }],
      _json: { email: 'Allowed.Admin@Example.EDU', email_verified: true },
    };
    const okCallback = await request(port, 'GET', '/auth/google/callback');
    assert.strictEqual(okCallback.status, 302);
    assert.strictEqual(okCallback.headers.location, '/university-admin');
    const jar = extractCookies(okCallback.headers['set-cookie']);
    assert.ok(jar[ADMIN_COOKIE_NAME], 'Signed mc_admin_session cookie must be set');
    assert.ok(jar['metacampus.sid'], 'Express session cookie must be set');

    const verifiedCookie = verifyAdminToken(jar[ADMIN_COOKIE_NAME], SHARED_SECRET);
    assert.strictEqual(verifiedCookie.ok, true);
    assert.strictEqual(verifiedCookie.payload.email, 'allowed.admin@example.edu');
    assert.strictEqual(verifiedCookie.payload.isSuperAdmin, true);

    lastUpstreamHeaders = null;
    const adminPageRes = await request(port, 'GET', '/super-admin', {
      Cookie: cookieHeader(jar),
    });
    assert.strictEqual(adminPageRes.status, 200);
    const headerTok = lastUpstreamHeaders[ADMIN_TOKEN_HEADER];
    assert.ok(headerTok, 'Proxy must attach signed x-metacampus-admin-token');
    const verifiedHeader = verifyAdminToken(headerTok, SHARED_SECRET);
    assert.strictEqual(verifiedHeader.ok, true);
    assert.strictEqual(verifiedHeader.payload.email, 'allowed.admin@example.edu');
    console.log('PASS 7: Allowlisted verified Google profile succeeds, sets signed cookie, and passes signed header');

    // Logout clears session
    const logoutRes = await request(port, 'GET', '/auth/logout', {
      Cookie: cookieHeader(jar),
    });
    assert.strictEqual(logoutRes.status, 302);
    assert.strictEqual(logoutRes.headers.location, '/');
    const afterLogout = await request(port, 'GET', '/university-admin');
    assert.strictEqual(afterLogout.status, 302);
    console.log('PASS 8: Logout destroys session and restores gate');
  } finally {
    server.close();
  }
}

function testEmptyEnvValuesDoNotBlockLaterFiles() {
  const keys = [
    'MC_TEST_EMPTY_FIRST',
    'MC_TEST_DQ_EMPTY',
    'MC_TEST_SQ_EMPTY',
    'MC_TEST_LATER_EMPTY',
    'MC_TEST_FIRST_WINS',
    'MC_TEST_SHELL_WINS',
  ];
  const saved = keys.map((k) => [k, process.env[k]]);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-env-'));
  const baseDir = path.join(root, 'metacampus-auth');
  fs.mkdirSync(baseDir);
  try {
    keys.forEach((k) => delete process.env[k]);
    process.env.MC_TEST_SHELL_WINS = 'from-shell';
    // metacampus-auth/.env copied from .env.example with blanks left empty
    fs.writeFileSync(
      path.join(baseDir, '.env'),
      [
        'MC_TEST_EMPTY_FIRST=',
        'MC_TEST_DQ_EMPTY=""',
        "MC_TEST_SQ_EMPTY=''",
        'MC_TEST_LATER_EMPTY=from-auth-env',
        'MC_TEST_FIRST_WINS=from-auth-env',
        'MC_TEST_SHELL_WINS=from-auth-env',
      ].join('\n')
    );
    // root .env.local holds the real values
    fs.writeFileSync(
      path.join(root, '.env.local'),
      [
        'MC_TEST_EMPTY_FIRST=from-root',
        'MC_TEST_DQ_EMPTY=from-root-dq',
        'MC_TEST_SQ_EMPTY=from-root-sq',
        'MC_TEST_LATER_EMPTY=',
        'MC_TEST_FIRST_WINS=from-root',
        'MC_TEST_SHELL_WINS=from-root',
      ].join('\n')
    );
    loadLocalEnvFiles(baseDir);
    // 1. empty KEY= is filled by a later file
    assert.strictEqual(process.env.MC_TEST_EMPTY_FIRST, 'from-root');
    // 2. quoted empties ("" and '') count as empty
    assert.strictEqual(process.env.MC_TEST_DQ_EMPTY, 'from-root-dq');
    assert.strictEqual(process.env.MC_TEST_SQ_EMPTY, 'from-root-sq');
    // 3. an empty value in a later file never overwrites a real earlier value
    assert.strictEqual(process.env.MC_TEST_LATER_EMPTY, 'from-auth-env');
    // non-empty values: first file still wins
    assert.strictEqual(process.env.MC_TEST_FIRST_WINS, 'from-auth-env');
    // 4. a non-empty shell value beats every file
    assert.strictEqual(process.env.MC_TEST_SHELL_WINS, 'from-shell');
    console.log('PASS 9: Empty env-file values do not block a later file; shell and first real value win');
  } finally {
    saved.forEach(([k, v]) => (v === undefined ? delete process.env[k] : (process.env[k] = v)));
    fs.rmSync(root, { recursive: true, force: true });
  }
}

run()
  .then(() => testEmptyEnvValuesDoNotBlockLaterFiles())
  .catch((err) => {
    console.error('TEST FAILED:', err);
    process.exit(1);
  });
