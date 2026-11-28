import type { NextRequest } from 'next/server';
import {
  getAuthSessionSecret,
  OAUTH_STATE_PURPOSE,
  bytesToBase64Url,
  signToken,
} from '@/lib/admin-session-sign';
import {
  OAUTH_STATE_COOKIE,
  OAUTH_STATE_PATH,
  OAUTH_STATE_TTL_SEC,
  buildGoogleAuthUrl,
  cookieOptions,
  getGoogleCredentials,
  redirectTo,
  requestOrigin,
  resolveRedirectUri,
  sanitizeReturnTo,
} from '@/lib/admin-google-auth';
import { notConfiguredPage } from '@/lib/admin-auth-pages';

export const dynamic = 'force-dynamic';

/** Start Google sign-in: set a signed, short-lived state cookie and redirect to Google. */
export async function GET(request: NextRequest) {
  const secret = getAuthSessionSecret();
  const creds = getGoogleCredentials();
  const redirectUri = resolveRedirectUri(requestOrigin(request));
  if (!secret || !creds || !redirectUri) return notConfiguredPage();

  const state = bytesToBase64Url(crypto.getRandomValues(new Uint8Array(32)));
  const returnTo = sanitizeReturnTo(request.nextUrl.searchParams.get('returnTo'));
  const stateToken = await signToken(
    { s: state, r: returnTo, exp: Math.floor(Date.now() / 1000) + OAUTH_STATE_TTL_SEC },
    secret,
    OAUTH_STATE_PURPOSE
  );

  const res = redirectTo(buildGoogleAuthUrl(creds.clientId, redirectUri, state));
  res.cookies.set(
    OAUTH_STATE_COOKIE,
    stateToken,
    cookieOptions(OAUTH_STATE_PATH, OAUTH_STATE_TTL_SEC)
  );
  return res;
}
