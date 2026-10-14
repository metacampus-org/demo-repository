import { NextRequest, NextResponse } from 'next/server'
import { getSQLiteService } from '@/lib/sqlite-service'
import { requireSuperAdmin, requireSignedChallenge } from '@/lib/server-auth'

/**
 * GET /api/university-signups
 * Lists university signup requests. Super-admin only (Phase 2).
 *
 * Auth:
 * - Header `x-wallet-address` (or body/query wallet) must match on-chain super admin
 * - Optional: set REQUIRE_SIGNED_CHALLENGE=true to also require x-wallet-signature + x-wallet-nonce
 */
export async function GET(request: NextRequest) {
  try {
    // Soft signed-challenge gate (enforced only when env flag is set)
    const challenge = requireSignedChallenge(request)
    if (!challenge.ok) return challenge.response

    // Hard super-admin check via on-chain state
    const auth = await requireSuperAdmin(request)
    if (!auth.ok) return auth.response

    const { searchParams } = new URL(request.url)
    const statusFilter = searchParams.get('status') as 'pending' | 'approved' | 'rejected' | null

    if (statusFilter && !['pending', 'approved', 'rejected'].includes(statusFilter)) {
      return NextResponse.json(
        {
          success: false,
          error: 'Invalid status filter. Must be one of: pending, approved, rejected',
        },
        { status: 400 }
      )
    }

    const sqliteService = getSQLiteService()

    let signups
    try {
      signups = sqliteService.getPendingSignups(statusFilter || undefined)
    } catch (error) {
      console.error('Error fetching signup requests:', error)
      return NextResponse.json(
        { success: false, error: 'Failed to fetch signup requests' },
        { status: 500 }
      )
    }

    const formattedSignups = signups.map((signup) => ({
      id: signup.id,
      walletAddress: signup.walletAddress,
      institutionName: signup.institutionName,
      contactEmail: signup.contactEmail,
      institutionWebsite: signup.institutionWebsite,
      verificationDocuments: signup.verificationDocuments || [],
      status: signup.status,
      submittedAt: signup.submittedAt,
      reviewedAt: signup.reviewedAt || null,
      reviewedBy: signup.reviewedBy || null,
      rejectionReason: signup.rejectionReason || null,
    }))

    return NextResponse.json({
      success: true,
      signups: formattedSignups,
      count: formattedSignups.length,
      filter: statusFilter || 'all',
      authenticatedAs: auth.address,
    })
  } catch (error) {
    console.error('Error in university-signups API:', error)
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    )
  }
}
