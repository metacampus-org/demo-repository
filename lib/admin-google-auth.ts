/**
 * Google admin sign-in for the Next.js app (replaces the Express metacampus-auth proxy
 * on Vercel). Stopgap until Institutional SSO through the mC Badge Manager App.
 *
 * Stateless: the session is a signed cookie (see lib/admin-session-sign.ts), the OAuth
 * state is a short-lived signed cookie. Nothing is kept in memory or on disk.
 *
 * Env: AUTH_SESSION_SECRET (32+ chars), GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET,
 * ADMIN_EMAIL_ALLOWLIST / SUPER_ADMIN_EMAIL_ALLOWLIST, AUTH_ALLOWED_ORIGINS or
 * GOOGLE_CALLBACK_URL, and optionally ADMIN_SESSION_TTL_SEC / AUTH_COOKIE_SECURE.
 */

import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { ADMIN_COOKIE_NAME, type AdminSessionPayload } from '@/lib/admin-session-token';
import { ADMIN_SESSION_PURPOSE, signToken } from '@/lib/admin-session-sign';

export const OAUTH_STATE_COOKIE = 'mc_admin_oauth_state';
export const OAUTH_STATE_PATH = '/auth/google';
export const OAUTH_STATE_TTL_SEC = 600;
export const CALLBACK_PATH = '/auth/google/callback';
export const DEFAULT_RETURN_TO = '/university-admin';
/** Long returnTo values overflow the signed state cookie and fail the callback. */
export const MAX_RETURN_TO_LENGTH = 512;

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_USERINFO_URL = 'https://openidconnect.googleapis.com/v1/userinfo';
const GOOGLE_TIMEOUT_MS = 5_000;

export function getGoogleCredentials(): { clientId: string; clientSecret: string } | null {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

function parseList(raw: string | undefined): Set<string> {
  return new Set(
    (raw || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );
}

export type AllowDecision =
  | { allowed: true; email: string; isSuperAdmin: boolean }
  | {
      allowed: false;
      reason: 'unverified_or_missing_email' | 'allowlist_empty' | 'email_not_allowlisted';
    };

/** Same rules as metacampus-auth: fails closed when both lists are empty; with only
 *  ADMIN_EMAIL_ALLOWLIST set, those accounts are super admins too (single-admin mode). */
export function decideAdminEmail(email: unknown): AllowDecision {
  const normalized = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (!normalized) return { allowed: false, reason: 'unverified_or_missing_email' };
  const admins = parseList(process.env.ADMIN_EMAIL_ALLOWLIST);
  const supers = parseList(process.env.SUPER_ADMIN_EMAIL_ALLOWLIST);
  if (admins.size === 0 && supers.size === 0) return { allowed: false, reason: 'allowlist_empty' };
  const inSuper = supers.size > 0 && supers.has(normalized);
  const inAdmin = admins.size > 0 && admins.has(normalized);
  if (!inSuper && !inAdmin) return { allowed: false, reason: 'email_not_allowlisted' };
  return { allowed: true, email: normalized, isSuperAdmin: supers.size > 0 ? inSuper : inAdmin };
}

/** Only same-site ASCII paths: no scheme, host, backslash, control characters,
 *  or non-ASCII (which cannot go in a Location ByteString and would 500).
 *  Paths longer than MAX_RETURN_TO_LENGTH fall back to the default. */
export function sanitizeReturnTo(raw: unknown, fallback = DEFAULT_RETURN_TO): string {
  if (typeof raw !== 'string') return fallback;
  const value = raw.trim();
  if (!value.startsWith('/') || value.startsWith('//')) return fallback;
  if (value.length > MAX_RETURN_TO_LENGTH) return fallback;
  if (/[^\x20-\x7e]/.test(value) || value.includes('\\')) return fallback;
  return value;
}

/** Keep Location as a ByteString without re-encoding already-escaped URLs
 *  (encodeURI would turn %3A into %253A and break the Google redirect_uri).
 *  Non-ASCII is percent-encoded once; anything still unsafe falls back.
 *  Allows same-site relative paths and absolute http(s) URLs. */
export function safeRedirectLocation(location: string, fallback = DEFAULT_RETURN_TO): string {
  try {
    let value = location;
    if (/[^\x20-\x7e]/.test(value)) {
      value = encodeURI(value);
    }
    if (/[^\x20-\x7e]/.test(value)) return fallback;
    if (value.startsWith('/') && !value.startsWith('//')) return value;
    const url = new URL(value);
    if (url.protocol === 'https:' || url.protocol === 'http:') return value;
    return fallback;
  } catch {
    return fallback;
  }
}

function allowedOrigins(): Set<string> {
  const allowed = new Set<string>();
  for (const item of (process.env.AUTH_ALLOWED_ORIGINS || '').split(',')) {
    try {
      if (item.trim()) allowed.add(new URL(item.trim()).origin);
    } catch {
      // ignore malformed entries
    }
  }
  return allowed;
}

/** True for a same-origin logout POST: Sec-Fetch-Site is same-origin, or Origin
 *  matches this request's origin or an entry in AUTH_ALLOWED_ORIGINS. A present
 *  Origin or Sec-Fetch-Site that fails the check is a rejection. */
export function isTrustedLogoutPost(request: NextRequest): boolean {
  const originHeader = request.headers.get('origin');
  const fetchSite = (request.headers.get('sec-fetch-site') || '').toLowerCase();

  if (fetchSite && fetchSite !== 'same-origin') return false;

  if (originHeader) {
    try {
      const origin = new URL(originHeader).origin;
      const ok = origin === request.nextUrl.origin || allowedOrigins().has(origin);
      if (!ok) return false;
    } catch {
      return false;
    }
  }

  return Boolean(originHeader) || fetchSite === 'same-origin';
}

/**
 * Redirect URI sent to Google. Never built from an unchecked Host header:
 *  - AUTH_ALLOWED_ORIGINS (comma-separated origins): the request origin must be in the list.
 *  - otherwise GOOGLE_CALLBACK_URL, used exactly as configured.
 * Returns null when neither is configured or the origin is not allowed.
 */
export function resolveRedirectUri(requestOrigin: string): string | null {
  const allowed = new Set<string>();
  for (const item of (process.env.AUTH_ALLOWED_ORIGINS || '').split(',')) {
    try {
      if (item.trim()) allowed.add(new URL(item.trim()).origin);
    } catch {
      // ignore malformed entries
    }
  }
  if (allowed.size > 0) {
    return allowed.has(requestOrigin) ? `${requestOrigin}${CALLBACK_PATH}` : null;
  }
  const configured = process.env.GOOGLE_CALLBACK_URL?.trim();
  if (!configured) return null;
  try {
    const url = new URL(configured);
    const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function cookieSecure(): boolean {
  const flag = process.env.AUTH_COOKIE_SECURE;
  return flag !== undefined && flag !== ''
    ? flag === 'true'
    : process.env.NODE_ENV === 'production';
}

export function sessionTtlSec(): number {
  const n = Number(process.env.ADMIN_SESSION_TTL_SEC);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 86_400;
}

export function cookieOptions(path: string, maxAge: number) {
  return {
    httpOnly: true,
    secure: cookieSecure(),
    sameSite: 'lax' as const,
    path,
    maxAge,
  };
}

export function clearCookie(res: NextResponse, name: string, path: string): void {
  res.cookies.set(name, '', { ...cookieOptions(path, 0), expires: new Date(0) });
}

/** Relative-Location redirect: the app never echoes the Host header into a redirect.
 *  Location is percent-encoded so non-ASCII cannot throw a ByteString error. */
export function redirectTo(location: string, status = 302): NextResponse {
  const res = new NextResponse(null, {
    status,
    headers: { Location: safeRedirectLocation(location) },
  });
  res.headers.set('Cache-Control', 'no-store');
  return res;
}

export async function signAdminSession(
  user: { sub: string; email: string; name?: string; isSuperAdmin: boolean },
  secret: string
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const payload: AdminSessionPayload = {
    sub: user.sub || user.email,
    email: user.email,
    name: user.name || user.email,
    role: user.isSuperAdmin ? 'super_admin' : 'university_admin',
    isSuperAdmin: user.isSuperAdmin,
    provider: 'google',
    iat: now,
    exp: now + sessionTtlSec(),
  };
  return signToken({ ...payload }, secret, ADMIN_SESSION_PURPOSE);
}

export function buildGoogleAuthUrl(clientId: string, redirectUri: string, state: string): string {
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    prompt: 'select_account',
  });
  return `${GOOGLE_AUTH_URL}?${params.toString()}`;
}

export interface GoogleProfile {
  sub: string;
  email: string | null;
  emailVerified: boolean;
  name?: string;
}

/** Exchange the authorization code and read the userinfo. Throws on any Google failure. */
export async function fetchGoogleProfile(
  code: string,
  redirectUri: string,
  creds: { clientId: string; clientSecret: string }
): Promise<GoogleProfile> {
  const tokenRes = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: creds.clientId,
      client_secret: creds.clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    }),
    signal: AbortSignal.timeout(GOOGLE_TIMEOUT_MS),
    cache: 'no-store',
  });
  if (!tokenRes.ok) throw new Error(`google token exchange failed (${tokenRes.status})`);
  const tokens = (await tokenRes.json()) as { access_token?: unknown };
  if (typeof tokens.access_token !== 'string' || !tokens.access_token) {
    throw new Error('google token response had no access token');
  }
  const infoRes = await fetch(GOOGLE_USERINFO_URL, {
    headers: { authorization: `Bearer ${tokens.access_token}` },
    signal: AbortSignal.timeout(GOOGLE_TIMEOUT_MS),
    cache: 'no-store',
  });
  if (!infoRes.ok) throw new Error(`google userinfo failed (${infoRes.status})`);
  const info = (await infoRes.json()) as Record<string, unknown>;
  return {
    sub: typeof info.sub === 'string' ? info.sub : '',
    email: typeof info.email === 'string' ? info.email : null,
    emailVerified: info.email_verified === true || info.email_verified === 'true',
    name: typeof info.name === 'string' ? info.name : undefined,
  };
}

export function requestOrigin(request: NextRequest): string {
  return request.nextUrl.origin;
}

export { ADMIN_COOKIE_NAME };
