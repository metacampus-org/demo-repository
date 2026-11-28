import type { NextRequest } from 'next/server';
import { ADMIN_COOKIE_NAME, verifyAdminTokenString } from '@/lib/admin-session-token';
import { getAuthSessionSecret } from '@/lib/admin-session-sign';
import {
  getGoogleCredentials,
  redirectTo,
  requestOrigin,
  resolveRedirectUri,
  sanitizeReturnTo,
} from '@/lib/admin-google-auth';
import { notConfiguredPage, renderAuthPage } from '@/lib/admin-auth-pages';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const returnTo = sanitizeReturnTo(request.nextUrl.searchParams.get('returnTo'));

  const token = request.cookies.get(ADMIN_COOKIE_NAME)?.value;
  if (token && (await verifyAdminTokenString(token)).ok) {
    return redirectTo(returnTo);
  }

  if (
    !getAuthSessionSecret() ||
    !getGoogleCredentials() ||
    !resolveRedirectUri(requestOrigin(request))
  ) {
    return notConfiguredPage();
  }

  return renderAuthPage({
    status: 200,
    heading: 'Sign in to manage badges',
    subtitle:
      'Sign in with an allowlisted Google account to use University Admin or Super Admin tools.',
    actions: [
      {
        href: `/auth/google?returnTo=${encodeURIComponent(returnTo)}`,
        label: 'Sign in with Google',
      },
      { href: '/', label: 'Return to home', secondary: true },
    ],
  });
}
