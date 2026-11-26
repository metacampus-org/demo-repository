import { NextRequest, NextResponse } from 'next/server'
import { requireAdminSession } from '@/lib/server-auth'
import { getSQLiteService } from '@/lib/sqlite-service'
import { AcademicError, AcademicStructureRepo } from '@/lib/academic-structure'

/**
 * Shared wrapper for /api/admin/{campuses,departments,courses} routes.
 * - 401 unless a valid metacampus-auth Google admin session is present
 *   (signed x-metacampus-admin-token header or mc_admin_session cookie).
 * - AcademicError → its status (400 / 404 / 409); anything else → 500.
 */
export async function academicRoute(
  request: NextRequest,
  handler: (repo: AcademicStructureRepo) => unknown | Promise<unknown>,
  successStatus = 200
): Promise<NextResponse> {
  const auth = await requireAdminSession(request)
  if (!auth.ok) return auth.response

  try {
    const repo = getSQLiteService().getAcademicRepo()
    const data = await handler(repo)
    if (successStatus === 204) return new NextResponse(null, { status: 204 })
    return NextResponse.json({ success: true, data }, { status: successStatus })
  } catch (error) {
    if (error instanceof AcademicError) {
      return NextResponse.json(
        { success: false, error: error.message, ...(error.details || {}) },
        { status: error.status }
      )
    }
    console.error('[academic-api] unexpected error:', error)
    return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 })
  }
}

/** Parse a JSON body; invalid JSON → 400. */
export async function readJson(request: NextRequest): Promise<unknown> {
  try {
    return await request.json()
  } catch {
    throw new AcademicError(400, 'Request body must be valid JSON')
  }
}

/** Optional positive-integer query param; empty/missing → undefined. */
export function optionalQueryId(request: NextRequest, name: string): string | undefined {
  const v = request.nextUrl.searchParams.get(name)
  return v === null || v === '' ? undefined : v
}
