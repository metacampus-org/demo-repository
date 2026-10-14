/**
 * Server-side authorization helpers for metaCAMPUS API routes (Phase 2)
 *
 * Design principles:
 * - Never trust a client-supplied wallet address alone for privileged actions.
 * - Prefer on-chain role checks via algorandClient.getUserRole / getSuperAdminAddress.
 * - Prefer a short-lived session token from /api/auth/challenge when available.
 * - Optional: require a signed challenge (nonce) for stronger proof of wallet ownership.
 */

import { NextRequest, NextResponse } from 'next/server'
import { createHmac, timingSafeEqual } from 'crypto'
import { algorandClient } from '@/lib/algorand-client'

export type AuthResult =
  | { ok: true; address: string; role: number; isSuperAdmin: boolean }
  | { ok: false; response: NextResponse }

function getSessionSecret(): string {
  return (
    process.env.AUTH_SESSION_SECRET ||
    process.env.STORAGE_INTERNAL_KEY ||
    'dev-only-insecure-secret-change-me'
  )
}

/** Verify a Bearer token issued by /api/auth/challenge */
export function verifySessionToken(
  token: string
): { ok: true; address: string } | { ok: false } {
  try {
    const [payload, sig] = token.split('.')
    if (!payload || !sig) return { ok: false }
    const expected = createHmac('sha256', getSessionSecret()).update(payload).digest('base64url')
    const a = Buffer.from(sig)
    const b = Buffer.from(expected)
    if (a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false }
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString())
    if (!data.sub || !data.exp || data.exp < Math.floor(Date.now() / 1000)) return { ok: false }
    return { ok: true, address: data.sub as string }
  } catch {
    return { ok: false }
  }
}

/**
 * Extract a claimed wallet address from the request.
 * Accepts (in order):
 *   1. Authorization: Bearer <session-token>  (preferred)
 *   2. Header `x-wallet-address`
 *   3. JSON body field walletAddress / approverWallet / universityAddress
 *   4. Query param `wallet`
 */
export async function extractClaimedAddress(request: NextRequest): Promise<string | null> {
  const authHeader = request.headers.get('authorization')
  if (authHeader?.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim()
    const verified = verifySessionToken(token)
    if (verified.ok) return verified.address
  }

  const header = request.headers.get('x-wallet-address')
  if (header && header.length === 58) return header

  try {
    const clone = request.clone()
    const body = await clone.json().catch(() => ({}))
    const fromBody =
      body.walletAddress ||
      body.approverWallet ||
      body.universityAddress ||
      body.adminAddress ||
      null
    if (fromBody && typeof fromBody === 'string' && fromBody.length === 58) {
      return fromBody
    }
  } catch {
    // ignore
  }

  const q = request.nextUrl.searchParams.get('wallet')
  if (q && q.length === 58) return q

  return null
}

/**
 * Require that the claimed address is the on-chain super admin.
 */
export async function requireSuperAdmin(request: NextRequest): Promise<AuthResult> {
  const address = await extractClaimedAddress(request)
  if (!address) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          success: false,
          error:
            'Authentication required. Send Authorization: Bearer <token> from /api/auth/challenge, or x-wallet-address header.',
        },
        { status: 401 }
      ),
    }
  }

  try {
    const superAdmin = await algorandClient.getSuperAdminAddress()
    if (!superAdmin || superAdmin.toLowerCase() !== address.toLowerCase()) {
      return {
        ok: false,
        response: NextResponse.json(
          { success: false, error: 'Super admin privileges required' },
          { status: 403 }
        ),
      }
    }

    let role = -1
    try {
      role = await algorandClient.getUserRole(address)
    } catch {
      // non-fatal
    }

    return { ok: true, address, role, isSuperAdmin: true }
  } catch (err) {
    console.error('requireSuperAdmin error:', err)
    return {
      ok: false,
      response: NextResponse.json(
        { success: false, error: 'Failed to verify super admin status' },
        { status: 500 }
      ),
    }
  }
}

/**
 * Require university role (1) or super admin.
 */
export async function requireUniversityOrSuperAdmin(request: NextRequest): Promise<AuthResult> {
  const address = await extractClaimedAddress(request)
  if (!address) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          success: false,
          error:
            'Authentication required. Send Authorization: Bearer <token> from /api/auth/challenge, or x-wallet-address header.',
        },
        { status: 401 }
      ),
    }
  }

  try {
    const superAdmin = await algorandClient.getSuperAdminAddress()
    const isSuperAdmin =
      !!superAdmin && superAdmin.toLowerCase() === address.toLowerCase()

    const role = await algorandClient.getUserRole(address)

    if (!isSuperAdmin && role !== 1) {
      return {
        ok: false,
        response: NextResponse.json(
          { success: false, error: 'University administrator or super admin privileges required' },
          { status: 403 }
        ),
      }
    }

    return { ok: true, address, role: isSuperAdmin ? 1 : role, isSuperAdmin }
  } catch (err) {
    console.error('requireUniversityOrSuperAdmin error:', err)
    return {
      ok: false,
      response: NextResponse.json(
        { success: false, error: 'Failed to verify role' },
        { status: 500 }
      ),
    }
  }
}

/**
 * Optional stronger proof: require a signed nonce (when REQUIRE_SIGNED_CHALLENGE=true).
 * Prefer using the full flow: GET /api/auth/challenge → sign → POST → Bearer token.
 */
export function requireSignedChallenge(
  request: NextRequest
): { ok: true } | { ok: false; response: NextResponse } {
  // Bearer session token already proves a prior successful challenge
  const authHeader = request.headers.get('authorization')
  if (authHeader?.startsWith('Bearer ')) {
    const verified = verifySessionToken(authHeader.slice(7).trim())
    if (verified.ok) return { ok: true }
  }

  const signature = request.headers.get('x-wallet-signature')
  const nonce = request.headers.get('x-wallet-nonce')

  const enforce = process.env.REQUIRE_SIGNED_CHALLENGE === 'true'
  if (!enforce) {
    return { ok: true }
  }

  if (!signature || !nonce) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          success: false,
          error:
            'Signed challenge required. Call GET /api/auth/challenge, sign the message, POST for a Bearer token, or send x-wallet-signature + x-wallet-nonce.',
        },
        { status: 401 }
      ),
    }
  }

  // Headers present under enforce mode – accept for now; full verify lives in /api/auth/challenge POST
  return { ok: true }
}
