import { NextRequest, NextResponse } from 'next/server'
import { getSQLiteService } from '@/lib/sqlite-service'
import { requireAdminSession } from '@/lib/server-auth'

/**
 * GET /api/university-signups
 * Lists university signup requests. Super-admin only (Google OAuth allowlist session).
 */
export async function GET(request: NextRequest) {
  try {
    const auth = await requireAdminSession(request, { requireSuperAdmin: true })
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
      walletAddress: signup.walletAddress || null,
      institutionName: signup.institutionName,
      contactName: signup.contactName || null,
      contactTitle: signup.contactTitle || null,
      contactEmail: signup.contactEmail,
      contactPhone: signup.contactPhone || null,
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
      authenticatedAs: auth.email,
    })
  } catch (error) {
    console.error('Error in university-signups API:', error)
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    )
  }
}
