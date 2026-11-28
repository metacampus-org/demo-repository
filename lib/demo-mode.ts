/**
 * DEMO_READ_ONLY: run the app as a public, read-only demo (for example on Vercel,
 * where the disk is read-only). Off unless DEMO_READ_ONLY=true.
 *
 * When on, middleware answers every write to /api/* with 503 and `readOnly: true`,
 * except the sign-in and verify routes below, which never write to disk.
 * Edge-safe: no Node imports, so middleware can use it.
 */

export const DEMO_READ_ONLY_MESSAGE =
  'This is a read-only demo of metaCAMPUS. Saving and editing are turned off.'

export function isDemoReadOnly(): boolean {
  return (process.env.DEMO_READ_ONLY || '').trim().toLowerCase() === 'true'
}

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

/** Write-method API routes that stay open in read-only mode (they keep no state on disk). */
const ALLOWED_WRITE_PREFIXES = [
  '/api/auth/',
  '/api/blockchain/verify-badge',
  '/api/curriculum/validate/',
]

export function isBlockedInReadOnly(pathname: string, method: string): boolean {
  if (!pathname.startsWith('/api/')) return false
  if (READ_METHODS.has(method.toUpperCase())) return false
  return !ALLOWED_WRITE_PREFIXES.some((p) => pathname === p.replace(/\/$/, '') || pathname.startsWith(p))
}
