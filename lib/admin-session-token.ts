/**
 * Edge- and Node-compatible verification of signed admin tokens/cookies
 * (Google OAuth + email allowlist). Two issuers share one payload shape:
 *   - the Next.js routes under app/auth (AUTH_SESSION_SECRET, domain-separated HMAC), and
 *   - the optional local Express proxy metacampus-auth (ADMIN_AUTH_SHARED_SECRET),
 *     accepted only when AUTH_SERVER_URL is set and VERCEL is unset.
 *
 * Uses Web Crypto API (crypto.subtle) so it works in both Next.js Edge middleware
 * and Node.js API Route Handlers.
 */

import {
  ADMIN_SESSION_PURPOSE,
  MIN_SECRET_LENGTH,
  getAuthSessionSecret,
  hasValidSignature,
} from '@/lib/admin-session-sign'

export const ADMIN_COOKIE_NAME = 'mc_admin_session'
export const ADMIN_TOKEN_HEADER = 'x-metacampus-admin-token'

export interface AdminSessionPayload {
  sub: string
  email: string
  name?: string
  role: 'super_admin' | 'university_admin'
  isSuperAdmin: boolean
  provider: 'google'
  iat: number
  exp: number
}

export type AdminSessionResult =
  | { ok: true; session: AdminSessionPayload }
  | { ok: false; reason: string }

function base64UrlToBytes(input: string): Uint8Array<ArrayBuffer> {
  const base64 = input.replace(/-/g, '+').replace(/_/g, '/')
  const padLen = (4 - (base64.length % 4)) % 4
  const padded = base64 + '='.repeat(padLen)
  const binary = atob(padded)
  const bytes = new Uint8Array(new ArrayBuffer(binary.length))
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

/** The Express proxy is used only for local development, and only when
 *  AUTH_SERVER_URL is set explicitly. It is never used on Vercel. */
export function useExpressAuthProxy(): boolean {
  return Boolean(process.env.AUTH_SERVER_URL?.trim()) && !process.env.VERCEL
}

/** Legacy HMAC secret from metacampus-auth. Returned only on the Express proxy
 *  path, and only when the secret is at least 32 characters. Otherwise null
 *  (fail closed). There is no fallback secret. */
export function getAdminSharedSecret(): string | null {
  if (!useExpressAuthProxy()) return null
  const secret = process.env.ADMIN_AUTH_SHARED_SECRET?.trim()
  return secret && secret.length >= MIN_SECRET_LENGTH ? secret : null
}

function parseAllowlist(raw: string | undefined): Set<string> {
  if (!raw) return new Set()
  return new Set(
    raw
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  )
}

function hasAnyAllowlist(): boolean {
  return (
    parseAllowlist(process.env.ADMIN_EMAIL_ALLOWLIST).size > 0 ||
    parseAllowlist(process.env.SUPER_ADMIN_EMAIL_ALLOWLIST).size > 0
  )
}

/**
 * If Next.js env also configures ADMIN_EMAIL_ALLOWLIST / SUPER_ADMIN_EMAIL_ALLOWLIST,
 * enforce it here too. If neither is set in Next.js env, rely on the HMAC-signed
 * assertion from metacampus-auth (which already enforced its allowlist).
 */
function checkNextAllowlist(payload: AdminSessionPayload): {
  allowed: boolean
  isSuperAdmin: boolean
} {
  const adminList = parseAllowlist(process.env.ADMIN_EMAIL_ALLOWLIST)
  const superList = parseAllowlist(process.env.SUPER_ADMIN_EMAIL_ALLOWLIST)

  if (adminList.size === 0 && superList.size === 0) {
    return { allowed: true, isSuperAdmin: Boolean(payload.isSuperAdmin) }
  }

  const email = payload.email.trim().toLowerCase()
  const inSuper = superList.size > 0 && superList.has(email)
  const inAdmin = adminList.size > 0 && adminList.has(email)

  if (!inSuper && !inAdmin) {
    return { allowed: false, isSuperAdmin: false }
  }

  const isSuperAdmin = superList.size > 0 ? inSuper : inAdmin
  return { allowed: true, isSuperAdmin }
}

export async function verifyAdminTokenString(token: string): Promise<AdminSessionResult> {
  try {
    if (!token || typeof token !== 'string') {
      return { ok: false, reason: 'missing_token' }
    }

    const nativeSecret = getAuthSessionSecret()
    const legacySecret = getAdminSharedSecret()
    if (!nativeSecret && !legacySecret) {
      return { ok: false, reason: 'server_secret_not_configured' }
    }

    const dot = token.indexOf('.')
    if (dot <= 0) {
      return { ok: false, reason: 'malformed_token' }
    }

    const payloadB64 = token.slice(0, dot)
    const sigB64 = token.slice(dot + 1)
    if (!payloadB64 || !sigB64) {
      return { ok: false, reason: 'malformed_token' }
    }

    const signedByNext =
      nativeSecret !== null &&
      (await hasValidSignature(payloadB64, sigB64, nativeSecret, ADMIN_SESSION_PURPOSE))
    const validSig =
      signedByNext ||
      (legacySecret !== null && (await hasValidSignature(payloadB64, sigB64, legacySecret, '')))
    if (!validSig) {
      return { ok: false, reason: 'invalid_signature' }
    }

    const decoded = new TextDecoder().decode(base64UrlToBytes(payloadB64))
    const data = JSON.parse(decoded) as Partial<AdminSessionPayload>

    if (
      !data ||
      typeof data.email !== 'string' ||
      !data.email ||
      typeof data.exp !== 'number' ||
      data.provider !== 'google'
    ) {
      return { ok: false, reason: 'invalid_claims' }
    }

    const nowSec = Math.floor(Date.now() / 1000)
    if (data.exp < nowSec) {
      return { ok: false, reason: 'token_expired' }
    }

    const session: AdminSessionPayload = {
      sub: data.sub || data.email,
      email: data.email.trim().toLowerCase(),
      name: typeof data.name === 'string' ? data.name : data.email,
      role: data.isSuperAdmin ? 'super_admin' : 'university_admin',
      isSuperAdmin: Boolean(data.isSuperAdmin),
      provider: 'google',
      iat: typeof data.iat === 'number' ? data.iat : nowSec,
      exp: data.exp,
    }

    // Sessions minted by the Next.js routes are always re-checked against the allowlists,
    // and rejected when both are empty (the legacy proxy path keeps its old behaviour).
    if (signedByNext && !hasAnyAllowlist()) {
      return { ok: false, reason: 'allowlist_empty' }
    }

    const allowCheck = checkNextAllowlist(session)
    if (!allowCheck.allowed) {
      return { ok: false, reason: 'email_not_allowlisted' }
    }

    session.isSuperAdmin = allowCheck.isSuperAdmin
    session.role = allowCheck.isSuperAdmin ? 'super_admin' : 'university_admin'

    return { ok: true, session }
  } catch {
    return { ok: false, reason: 'verification_error' }
  }
}

export async function verifyAdminFromRequestParts(
  headers: Headers,
  getCookie: (name: string) => string | undefined
): Promise<AdminSessionResult> {
  const headerToken = headers.get(ADMIN_TOKEN_HEADER)?.trim()
  if (headerToken) {
    const res = await verifyAdminTokenString(headerToken)
    if (res.ok) return res
    // If an explicit proxy header was present and invalid, fail closed.
    return res
  }

  const cookieToken = getCookie(ADMIN_COOKIE_NAME)?.trim()
  if (cookieToken) {
    return verifyAdminTokenString(cookieToken)
  }

  return { ok: false, reason: 'no_admin_session' }
}
