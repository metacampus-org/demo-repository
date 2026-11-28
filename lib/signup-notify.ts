/**
 * University sign-up notification email (server-side only).
 *
 * Sends the interested party's contact details to the addresses in
 * SIGNUP_NOTIFY_TO through the Resend HTTP API. Call it only after the
 * Cloudflare Turnstile check has passed.
 *
 * Env (set in Vercel, never in git):
 *   RESEND_API_KEY      Resend API key
 *   SIGNUP_NOTIFY_TO    comma-separated recipient list
 *   SIGNUP_NOTIFY_FROM  sender on a domain verified in Resend,
 *                       e.g. "metaCAMPUS <signup@metacampus.org>"
 */

const RESEND_URL = 'https://api.resend.com/emails';
// Kept well under Vercel Hobby's 10 s function limit (Turnstile check gets 3 s).
const SEND_TIMEOUT_MS = 4_000;
const MAX_FIELD_LENGTH = 500;
export const MAX_VERIFICATION_DOCUMENTS = 10;
const EMAIL_RE = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;

export interface SignupNotification {
  institutionName: string;
  contactName: string;
  contactTitle: string;
  contactEmail: string;
  contactPhone?: string | null;
  institutionWebsite: string;
  verificationDocuments?: string[];
  requestId?: string | null;
  stored: boolean;
}

export type NotifyResult =
  | { status: 'sent'; id?: string }
  | { status: 'not_configured' }
  | { status: 'failed'; reason: string };

/** Escape text for safe use inside an HTML email body. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Trim, cap length and drop control characters (stops header injection in the subject). */
export function cleanField(value: string | null | undefined): string {
  if (!value) return '';
  return value
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .trim()
    .slice(0, MAX_FIELD_LENGTH);
}

export function parseRecipients(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((r) => r.trim())
    .filter((r) => EMAIL_RE.test(r));
}

export function buildSignupEmail(n: SignupNotification): {
  subject: string;
  text: string;
  html: string;
} {
  const docs = (n.verificationDocuments || [])
    .slice(0, MAX_VERIFICATION_DOCUMENTS)
    .map(cleanField)
    .filter(Boolean);
  const rows: [string, string][] = [
    ['Institution', cleanField(n.institutionName)],
    ['Contact name', cleanField(n.contactName)],
    ['Title', cleanField(n.contactTitle)],
    ['Email', cleanField(n.contactEmail)],
    ['Phone', cleanField(n.contactPhone) || '(not given)'],
    ['Website', cleanField(n.institutionWebsite)],
    ['Request ID', n.requestId ? cleanField(n.requestId) : '(not stored: read-only demo)'],
  ];

  const subject = `metaCAMPUS university sign-up: ${cleanField(n.institutionName).slice(0, 120)}`;

  const text = [
    'A new university sign-up passed the CAPTCHA check.',
    '',
    ...rows.map(([k, v]) => `${k}: ${v}`),
    ...(docs.length ? ['', 'Verification documents:', ...docs.map((d) => `- ${d}`)] : []),
  ].join('\n');

  const html = [
    '<p>A new university sign-up passed the CAPTCHA check.</p>',
    '<table cellpadding="4" style="border-collapse:collapse">',
    ...rows.map(
      ([k, v]) => `<tr><th align="left">${escapeHtml(k)}</th><td>${escapeHtml(v)}</td></tr>`
    ),
    '</table>',
    ...(docs.length
      ? [
          '<p><strong>Verification documents:</strong></p><ul>',
          ...docs.map((d) => `<li>${escapeHtml(d)}</li>`),
          '</ul>',
        ]
      : []),
  ].join('\n');

  return { subject, text, html };
}

// Read-only cooldown: one email per contact address per window, plus an
// hourly cap per instance. In-memory, so best effort on serverless.
const COOLDOWN_MS = 24 * 60 * 60_000;
const HOURLY_CAP = 20;
const recentByEmail = new Map<string, number>();
let hourWindowStart = 0;
let hourCount = 0;

export type CooldownResult = 'ok' | 'duplicate' | 'capped';

/** Cooldown key: lower-cased, with any +tag dropped from the local part. */
export function cooldownKey(contactEmail: string): string {
  const email = contactEmail.trim().toLowerCase();
  const at = email.lastIndexOf('@');
  if (at <= 0) return email;
  return email.slice(0, at).replace(/\+.*$/, '') + email.slice(at);
}

function rollHourWindow(now: number): void {
  if (now - hourWindowStart >= 60 * 60_000) {
    hourWindowStart = now;
    hourCount = 0;
  }
}

/**
 * Check and reserve in one synchronous step, before any await, so concurrent
 * requests cannot all pass the check. On 'ok' the address and one hourly slot
 * are held; call releaseNotifySlot() if the send then fails.
 */
export function reserveNotifySlot(contactEmail: string, now = Date.now()): CooldownResult {
  for (const [key, t] of recentByEmail) {
    if (now - t >= COOLDOWN_MS) recentByEmail.delete(key);
  }
  const key = cooldownKey(contactEmail);
  const last = recentByEmail.get(key);
  if (last !== undefined && now - last < COOLDOWN_MS) return 'duplicate';
  rollHourWindow(now);
  if (hourCount >= HOURLY_CAP) return 'capped';
  recentByEmail.set(key, now);
  hourCount += 1;
  return 'ok';
}

/** Undo a reservation after a failed send, so the person can retry. */
export function releaseNotifySlot(contactEmail: string, reservedAt: number): void {
  const key = cooldownKey(contactEmail);
  if (recentByEmail.get(key) === reservedAt) recentByEmail.delete(key);
  // Only give the slot back if the hourly window has not rolled since.
  if (reservedAt >= hourWindowStart && hourCount > 0) hourCount -= 1;
}

/** Test helper. */
export function resetNotifyCooldown(): void {
  recentByEmail.clear();
  hourWindowStart = 0;
  hourCount = 0;
}

export async function sendSignupNotification(n: SignupNotification): Promise<NotifyResult> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.SIGNUP_NOTIFY_FROM?.trim();
  const to = parseRecipients(process.env.SIGNUP_NOTIFY_TO);
  if (!apiKey || !from || to.length === 0) return { status: 'not_configured' };

  const { subject, text, html } = buildSignupEmail(n);
  const replyTo = cleanField(n.contactEmail);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS);
  try {
    const res = await fetch(RESEND_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to,
        subject,
        text,
        html,
        ...(EMAIL_RE.test(replyTo) ? { reply_to: replyTo } : {}),
      }),
      signal: controller.signal,
    });
    if (!res.ok) return { status: 'failed', reason: `resend_http_${res.status}` };
    const data = (await res.json().catch(() => null)) as { id?: string } | null;
    return { status: 'sent', id: data?.id };
  } catch (error) {
    const reason = error instanceof Error && error.name === 'AbortError' ? 'timeout' : 'network';
    return { status: 'failed', reason };
  } finally {
    clearTimeout(timer);
  }
}
