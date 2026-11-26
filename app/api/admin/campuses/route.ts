import { NextRequest } from 'next/server'
import { academicRoute, optionalQueryId, readJson } from '@/lib/academic-api'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** GET /api/admin/campuses — list (admin session required) */
export async function GET(request: NextRequest) {
  return academicRoute(request, (repo) => {
    return repo.listCampuses()
  })
}

/** POST /api/admin/campuses — create (201) */
export async function POST(request: NextRequest) {
  return academicRoute(request, async (repo) => repo.createCampus(await readJson(request)), 201)
}
