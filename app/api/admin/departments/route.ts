import { NextRequest } from 'next/server'
import { academicRoute, optionalQueryId, readJson } from '@/lib/academic-api'
import { parseId } from '@/lib/academic-structure'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** GET /api/admin/departments?campusId=<id> — list (admin session required) */
export async function GET(request: NextRequest) {
  return academicRoute(request, (repo) => {
    const f = optionalQueryId(request, 'campusId')
    return repo.listDepartments(f === undefined ? undefined : parseId(f, 'campusId'))
  })
}

/** POST /api/admin/departments — create (201) */
export async function POST(request: NextRequest) {
  return academicRoute(request, async (repo) => repo.createDepartment(await readJson(request)), 201)
}
