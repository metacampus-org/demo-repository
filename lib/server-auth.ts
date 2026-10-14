/**
 * Server-side authorization helpers for metaCAMPUS API routes (Phase 2)
 *
 * Design principles:
 * - Never trust a client-supplied wallet address alone for privileged actions.
 * - Prefer on-chain role checks via algorandClient.getUserRole / getSuperAdminAddress.
 * - Optional: require a signed challenge (nonce) for stronger proof of wallet ownership.
 * - These helpers are intentionally lightweight so they can be adopted incrementally.
 */

import { NextRequest, NextResponse } from 'next/server'
import { algorandClient } from '@/lib/algorand-client'

export type AuthResult =
  | { ok: true; address: string; role: number; isSuperAdmin: boolean }
  | { ok: false; response: NextResponse }

/**
 * Extract a claimed wallet address from the request.
 * Accepts (in order):
 *   1. Header `x-wallet-address`
 *   2. JSON body field `walletAddress` / `approverWallet` / `universityAddress`
 *   3. Query param `wallet`
 */
export async function extractClaimedAddress(request: NextRequest): Promise<string | null> {
  const header = request.headers.get('x-wallet-address')
  if (header && header.length === 58) return header

  try {
    // Clone so callers can still read the body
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
 * Returns a ready-to-return NextResponse on failure.
 */
export async function requireSuperAdmin(request: NextRequest): Promise<AuthResult> {
  const address = await extractClaimedAddress(request)
  if (!address) {
    return {
      ok: false,
      response: NextResponse.json(
        { success: false, error: 'Wallet address required (header x-wallet-address or body)' },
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

    // Also confirm the address is opted in / has a role when possible
    let role = -1
    try {
      role = await algorandClient.getUserRole(address)
    } catch {
      // non-fatal – super-admin check is authoritative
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
        { success: false, error: 'Wallet address required (header x-wallet-address or body)' },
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
 * Optional stronger proof: require a signed nonce.
 * Header: x-wallet-signature (base64 of signed message)
 * Header: x-wallet-nonce (the nonce that was signed)
 *
 * Message format expected: `metaCAMPUS:auth:${nonce}`
 * This is a scaffold – full ed25519 verification against Algorand address
 * should be completed when moving to production sessions.
 */
export function requireSignedChallenge(request: NextRequest): { ok: true } | { ok: false; response: NextResponse } {
  const signature = request.headers.get('x-wallet-signature')
  const nonce = request.headers.get('x-wallet-nonce')

  // Soft mode for now: if headers are absent we allow (so existing clients keep working).
  // Set REQUIRE_SIGNED_CHALLENGE=true to enforce.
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
          error: 'Signed challenge required (headers x-wallet-signature, x-wallet-nonce)',
        },
        { status: 401 }
      ),
    }
  }

  // TODO: verify ed25519 signature of `metaCAMPUS:auth:${nonce}` against the claimed address
  // using algosdk or tweetnacl. Placeholder acceptance while the client-side signing flow is built.
  return { ok: true }
}
