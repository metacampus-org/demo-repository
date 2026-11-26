const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ADMIN_COOKIE_NAME = 'mc_admin_session';
const ADMIN_TOKEN_HEADER = 'x-metacampus-admin-token';
const DEV_FALLBACK_SHARED_SECRET = 'dev-only-insecure-admin-shared-secret-change-me';
const DEV_FALLBACK_SESSION_SECRET = 'dev-only-insecure-proxy-session-secret-change-me';

/**
 * Lightweight zero-dependency .env loader so `node auth-server.js` works with
 * either `metacampus-auth/.env` or the repo-root `.env.local`.
 * Existing `process.env` values always win.
 */
function loadLocalEnvFiles(baseDir) {
  const candidates = [
    path.join(baseDir, '.env'),
    path.join(baseDir, '.env.local'),
    path.resolve(baseDir, '..', '.env.local'),
    path.resolve(baseDir, '..', '.env'),
  ];

  for (const filePath of candidates) {
    if (!fs.existsSync(filePath)) continue;
    const raw = fs.readFileSync(filePath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      // Empty values count as unset: skip them so a later file can supply the
      // real value, and let a later file fill a key that is still empty.
      if (val === '') continue;
      if (process.env[key] === undefined || process.env[key] === '') {
        process.env[key] = val;
      }
    }
  }
}

function parseEmailAllowlist(raw) {
  if (!raw || typeof raw !== 'string') return new Set();
  return new Set(
    raw
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );
}

/**
 * Require a verified Google email from Passport profile.
 */
function extractVerifiedGoogleEmail(profile) {
  if (!profile || typeof profile !== 'object') return null;

  const jsonEmail =
    profile._json && typeof profile._json.email === 'string'
      ? profile._json.email.trim().toLowerCase()
      : null;
  const jsonEmailVerified = Boolean(profile._json && profile._json.email_verified === true);

  if (Array.isArray(profile.emails)) {
    for (const entry of profile.emails) {
      if (!entry || typeof entry.value !== 'string') continue;
      const candidate = entry.value.trim().toLowerCase();
      if (!candidate) continue;
      if (entry.verified === true) {
        return candidate;
      }
      if (entry.verified === undefined && jsonEmailVerified && jsonEmail === candidate) {
        return candidate;
      }
    }
  }

  if (jsonEmail && jsonEmailVerified) {
    return jsonEmail;
  }

  return null;
}

/**
 * Check whether an email is allowed according to ADMIN_EMAIL_ALLOWLIST
 * and optional SUPER_ADMIN_EMAIL_ALLOWLIST. Fails closed when empty.
 */
function isEmailAllowed(email, adminAllowlist, superAdminAllowlist) {
  if (!email || typeof email !== 'string') {
    return { allowed: false, reason: 'unverified_or_missing_email' };
  }
  const normalized = email.trim().toLowerCase();
  if (!normalized) {
    return { allowed: false, reason: 'unverified_or_missing_email' };
  }

  const hasAdminList = adminAllowlist && adminAllowlist.size > 0;
  const hasSuperList = superAdminAllowlist && superAdminAllowlist.size > 0;

  if (!hasAdminList && !hasSuperList) {
    return { allowed: false, reason: 'allowlist_empty' };
  }

  const inSuper = hasSuperList && superAdminAllowlist.has(normalized);
  const inAdmin = hasAdminList && adminAllowlist.has(normalized);

  if (!inSuper && !inAdmin) {
    return { allowed: false, reason: 'email_not_allowlisted' };
  }

  // If SUPER_ADMIN_EMAIL_ALLOWLIST is not separately configured,
  // ADMIN_EMAIL_ALLOWLIST accounts are granted super-admin too (single-admin mode).
  const isSuperAdmin = hasSuperList ? inSuper : inAdmin;

  return {
    allowed: true,
    email: normalized,
    isSuperAdmin,
    role: isSuperAdmin ? 'super_admin' : 'university_admin',
  };
}

function authorizeGoogleProfile(profile, adminAllowlist, superAdminAllowlist) {
  const email = extractVerifiedGoogleEmail(profile);
  if (!email) {
    return { ok: false, reason: 'unverified_or_missing_email' };
  }

  const decision = isEmailAllowed(email, adminAllowlist, superAdminAllowlist);
  if (!decision.allowed) {
    return { ok: false, reason: decision.reason, email };
  }

  const picture =
    Array.isArray(profile.photos) && profile.photos[0] && profile.photos[0].value
      ? profile.photos[0].value
      : profile._json && profile._json.picture
        ? profile._json.picture
        : undefined;

  return {
    ok: true,
    user: {
      id: profile.id || email,
      email: decision.email,
      name: profile.displayName || decision.email,
      picture,
      provider: 'google',
      verified: true,
      role: decision.role,
      isSuperAdmin: decision.isSuperAdmin,
    },
  };
}

function signAdminToken(user, secret, ttlSec = 60) {
  const now = Math.floor(Date.now() / 1000);
  const payloadObj = {
    sub: user.email,
    email: user.email,
    name: user.name || user.email,
    role: user.role || (user.isSuperAdmin ? 'super_admin' : 'university_admin'),
    isSuperAdmin: Boolean(user.isSuperAdmin),
    provider: 'google',
    iat: now,
    exp: now + ttlSec,
  };
  const payload = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyAdminToken(token, secret) {
  try {
    if (!token || typeof token !== 'string' || !secret) return { ok: false };
    const dot = token.indexOf('.');
    if (dot <= 0) return { ok: false };
    const payload = token.slice(0, dot);
    const sig = token.slice(dot + 1);
    if (!payload || !sig) return { ok: false };

    const expected = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { ok: false };
    }

    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data.email || !data.exp || data.exp < Math.floor(Date.now() / 1000)) {
      return { ok: false };
    }
    return { ok: true, payload: data };
  } catch {
    return { ok: false };
  }
}

function isAdminPagePath(pathname) {
  return (
    pathname === '/university-admin' ||
    pathname.startsWith('/university-admin/') ||
    pathname === '/super-admin' ||
    pathname.startsWith('/super-admin/')
  );
}

function isSuperAdminOnlyPath(pathname) {
  return (
    pathname === '/super-admin' ||
    pathname.startsWith('/super-admin/') ||
    pathname === '/api/university-signups' ||
    pathname.startsWith('/api/university-signups/') ||
    pathname === '/api/approve-university' ||
    pathname === '/api/reject-university'
  );
}

function isAdminApiPath(pathname, method = 'GET') {
  const upperMethod = String(method || 'GET').toUpperCase();
  if (
    pathname === '/api/university-signups' ||
    pathname.startsWith('/api/university-signups/') ||
    pathname === '/api/approve-university' ||
    pathname === '/api/reject-university' ||
    pathname === '/api/update-transcript' ||
    pathname === '/api/blockchain/approve-badge' ||
    pathname === '/api/blockchain/mint-badge' ||
    pathname.startsWith('/api/curriculum/sync/') ||
    // Campus / department / course management (University Admin), all methods
    pathname === '/api/admin' ||
    pathname.startsWith('/api/admin/')
  ) {
    return true;
  }

  if (
    (pathname === '/api/curriculum/courses' || pathname.startsWith('/api/curriculum/courses/')) &&
    upperMethod !== 'GET' &&
    upperMethod !== 'HEAD'
  ) {
    return true;
  }

  return false;
}

function sanitizeReturnTo(raw, fallback = '/university-admin') {
  if (!raw || typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/')) return fallback;
  if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) return fallback;
  if (/[\r\n\0]/.test(trimmed)) return fallback;
  return trimmed;
}

module.exports = {
  ADMIN_COOKIE_NAME,
  ADMIN_TOKEN_HEADER,
  DEV_FALLBACK_SHARED_SECRET,
  DEV_FALLBACK_SESSION_SECRET,
  loadLocalEnvFiles,
  parseEmailAllowlist,
  extractVerifiedGoogleEmail,
  isEmailAllowed,
  authorizeGoogleProfile,
  signAdminToken,
  verifyAdminToken,
  isAdminPagePath,
  isSuperAdminOnlyPath,
  isAdminApiPath,
  sanitizeReturnTo,
};
