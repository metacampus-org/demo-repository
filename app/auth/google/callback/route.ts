import type { NextRequest } from 'next/server';
import {
  ADMIN_COOKIE_NAME,
  OAUTH_STATE_COOKIE,
  OAUTH_STATE_PATH,
  clearCookie,
  cookieOptions,
  decideAdminEmail,
  fetchGoogleProfile,
  getGoogleCredentials,
  redirectTo,
  requestOrigin,
  resolveRedirectUri,
  sanitizeReturnTo,
  sessionTtlSec,
  signAdminSession,
} from '@/lib/admin-google-auth';
import {
  OAUTH_STATE_PURPOSE,
  constantTimeEqual,
  getAuthSessionSecret,
  verifyToken,
} from '@/lib/admin-session-sign';
import { notConfiguredPage } from '@/lib/admin-auth-pages';

export const dynamic = 'force-dynamic';

const encoder = new TextEncoder();

function failure(reason: string) {
  const res = redirectTo(`/auth/unauthorized?reason=${encodeURIComponent(reason)}`);
  clearCookie(res, OAUTH_STATE_COOKIE, OAUTH_STATE_PATH);
  clearCookie(res, ADMIN_COOKIE_NAME, '/');
  return res;
}

export async function GET(request: NextRequest) {
  const secret = getAuthSessionSecret();
  const creds = getGoogleCredentials();
  const redirectUri = resolveRedirectUri(requestOrigin(request));
  if (!secret || !creds || !redirectUri) return notConfiguredPage();

  const params = request.nextUrl.searchParams;
  if (params.get('error')) return failure('oauth_error');

  // The state in the URL must match the signed, unexpired state cookie we set at /auth/google.
  const stored = await verifyToken<{ s?: unknown; r?: unknown; exp: number }>(
    request.cookies.get(OAUTH_STATE_COOKIE)?.value,
    secret,
    OAUTH_STATE_PURPOSE
  );
  const state = params.get('state') || '';
  if (
    !stored ||
    typeof stored.s !== 'string' ||
    !state ||
    !constantTimeEqual(encoder.encode(state), encoder.encode(stored.s))
  ) {
    return failure('state_mismatch');
  }

  const code = params.get('code');
  if (!code) return failure('oauth_error');

  let profile;
  try {
    profile = await fetchGoogleProfile(code, redirectUri, creds);
  } catch (err) {
    console.error(
      '[admin-auth] Google sign-in failed:',
      err instanceof Error ? err.message : 'error'
    );
    return failure('oauth_error');
  }

  if (!profile.emailVerified) return failure('unverified_or_missing_email');
  const decision = decideAdminEmail(profile.email);
  if (!decision.allowed) return failure(decision.reason);

  const token = await signAdminSession(
    {
      sub: profile.sub,
      email: decision.email,
      name: profile.name,
      isSuperAdmin: decision.isSuperAdmin,
    },
    secret
  );
  const res = redirectTo(sanitizeReturnTo(stored.r));
  clearCookie(res, OAUTH_STATE_COOKIE, OAUTH_STATE_PATH);
  res.cookies.set(ADMIN_COOKIE_NAME, token, cookieOptions('/', sessionTtlSec()));
  return res;
}
