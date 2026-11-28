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
const SEND_TIMEOUT_MS = 8_000;
const MAX_FIELD_LENGTH = 500;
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
  const docs = (n.verificationDocuments || []).map(cleanField).filter(Boolean);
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
