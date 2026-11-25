/**
 * Edge- and Node-compatible verification of signed admin tokens/cookies
 * issued by metacampus-auth (Google OAuth + email allowlist).
 *
 * Uses Web Crypto API (crypto.subtle) so it works in both Next.js Edge middleware
 * and Node.js API Route Handlers.
 */

export const ADMIN_COOKIE_NAME = 'mc_admin_session'
export const ADMIN_TOKEN_HEADER = 'x-metacampus-admin-token'

const DEV_FALLBACK_SHARED_SECRET = 'dev-only-insecure-admin-shared-secret-change-me'
let warnedMissingSecret = false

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

export function getAdminSharedSecret(): string | null {
  const secret = process.env.ADMIN_AUTH_SHARED_SECRET?.trim()
  if (secret) return secret

  if (process.env.NODE_ENV === 'production') {
    return null
  }

  if (!warnedMissingSecret) {
    warnedMissingSecret = true
    console.warn(
      '[admin-auth] ADMIN_AUTH_SHARED_SECRET not set; using dev-only fallback secret.'
    )
  }
  return DEV_FALLBACK_SHARED_SECRET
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

    const secret = getAdminSharedSecret()
    if (!secret) {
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

    const encoder = new TextEncoder()
    const key = await crypto.subtle.importKey(
      'raw',
      encoder.encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify']
    )

    const sigBytes = base64UrlToBytes(sigB64)
    const payloadBytes = encoder.encode(payloadB64)
    const validSig = await crypto.subtle.verify('HMAC', key, sigBytes, payloadBytes)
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
