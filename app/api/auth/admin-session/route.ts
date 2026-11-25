import { NextRequest, NextResponse } from 'next/server'
import { verifyAdminFromRequestParts } from '@/lib/admin-session-token'

/**
 * GET /api/auth/admin-session
 * Returns the current Google OAuth admin session (if valid) without exposing secrets.
 */
export async function GET(request: NextRequest) {
  const result = await verifyAdminFromRequestParts(
    request.headers,
    (name) => request.cookies.get(name)?.value
  )

  if (!result.ok) {
    return NextResponse.json({
      authenticated: false,
      reason: result.reason,
    })
  }

  return NextResponse.json({
    authenticated: true,
    email: result.session.email,
    name: result.session.name || result.session.email,
    role: result.session.role,
    isSuperAdmin: result.session.isSuperAdmin,
    provider: result.session.provider,
  })
}
