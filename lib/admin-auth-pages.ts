/** Small HTML pages for the Next.js admin sign-in routes. Static text only. */

import { NextResponse } from 'next/server';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const CSS = `body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;
background:#eef4ff;color:#05070c;font-family:ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif}
.card{width:100%;max-width:440px;margin:1rem;background:#fff;border:1px solid #c5d6ec;border-radius:.75rem;
padding:2rem;text-align:center}.eyebrow{color:#1a5cff;font-size:.75rem;font-weight:600;letter-spacing:.08em}
h1{font-size:1.6rem;font-weight:500;margin:.5rem 0}p{color:#46607d;line-height:1.5}
.err{background:#fdf0ef;border:1px solid #f1c3c0;color:#c8231c;border-radius:.5rem;padding:.75rem;margin:1rem 0}
a.btn{display:inline-block;margin:.25rem;padding:.65rem 1.1rem;border-radius:.5rem;text-decoration:none;
font-weight:600;background:#1a5cff;color:#fff}a.alt{background:#fff;color:#1a5cff;border:1px solid #c5d6ec}button.btn{display:inline-block;margin:.25rem;padding:.65rem 1.1rem;border-radius:.5rem;border:0;font:inherit;font-weight:600;background:#1a5cff;color:#fff;cursor:pointer}`;

export interface AuthPage {
  status: number;
  heading: string;
  message?: string;
  subtitle?: string;
  actions: Array<{ href: string; label: string; secondary?: boolean }>;
  form?: { action: string; label: string };
}

export function renderAuthPage(page: AuthPage): NextResponse {
  const form = page.form
    ? `<form method="post" action="${escapeHtml(page.form.action)}" class="actions">
        <button type="submit" class="btn">${escapeHtml(page.form.label)}</button>
      </form>`
    : '';
  const buttons = page.actions
    .map(
      (a) =>
        `<a class="btn${a.secondary ? ' alt' : ''}" href="${escapeHtml(a.href)}">${escapeHtml(a.label)}</a>`
    )
    .join('');
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${escapeHtml(page.heading)} · metaCAMPUS</title><style>${CSS}</style></head><body><main class="card">
<div class="eyebrow">metaCAMPUS Institution Admin Portal</div><h1>${escapeHtml(page.heading)}</h1>
${page.subtitle ? `<p>${escapeHtml(page.subtitle)}</p>` : ''}
${page.message ? `<div class="err" role="alert">${escapeHtml(page.message)}</div>` : ''}
${form}${buttons}</main></body></html>`;
  return new NextResponse(html, {
    status: page.status,
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
  });
}

export const UNAUTHORIZED_MESSAGES: Record<string, string> = {
  email_not_allowlisted: 'Your Google account is not on the admin allowlist for this portal.',
  allowlist_empty: 'Admin login is disabled because no admin email allowlist is configured.',
  unverified_or_missing_email: 'A verified Google email address is required for the admin portal.',
  super_admin_required: 'Your account does not have Super Admin privileges.',
  state_mismatch: 'The sign-in attempt expired or did not match. Please try again.',
  oauth_error: 'Google authentication failed. Please try again.',
};

export function unauthorizedPage(reason: string): NextResponse {
  const known = Object.prototype.hasOwnProperty.call(UNAUTHORIZED_MESSAGES, reason);
  return renderAuthPage({
    status: 403,
    heading:
      reason === 'oauth_error' || reason === 'state_mismatch' ? 'Sign-in failed' : 'Access denied',
    message: known ? UNAUTHORIZED_MESSAGES[reason] : 'Access denied for this Google account.',
    actions: [
      { href: '/auth/google', label: 'Try another Google account' },
      { href: '/', label: 'Return to home', secondary: true },
    ],
  });
}

export function notConfiguredPage(): NextResponse {
  return renderAuthPage({
    status: 503,
    heading: 'Admin sign-in is not available',
    message: 'Admin sign-in is not configured on this deployment. Please contact the site owner.',
    actions: [{ href: '/', label: 'Return to home', secondary: true }],
  });
}

export function logoutConfirmPage(action = '/auth/logout'): NextResponse {
  return renderAuthPage({
    status: 200,
    heading: 'Sign out',
    subtitle: 'Sign out of the Institution Admin Portal on this device.',
    actions: [{ href: '/', label: 'Cancel', secondary: true }],
    form: { action, label: 'Sign out' },
  });
}

export function logoutRejectedPage(): NextResponse {
  return renderAuthPage({
    status: 403,
    heading: 'Sign-out could not be completed',
    message:
      'This sign-out request did not come from the admin portal. Please try again from this site.',
    actions: [
      { href: '/auth/logout', label: 'Try again' },
      { href: '/', label: 'Return to home', secondary: true },
    ],
  });
}
