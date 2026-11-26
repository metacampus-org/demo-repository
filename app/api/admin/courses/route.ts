import { NextRequest } from 'next/server'
import { academicRoute, optionalQueryId, readJson } from '@/lib/academic-api'
import { parseId } from '@/lib/academic-structure'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** GET /api/admin/courses?departmentId=<id> — list (admin session required) */
export async function GET(request: NextRequest) {
  return academicRoute(request, (repo) => {
    const f = optionalQueryId(request, 'departmentId')
    return repo.listCourses(f === undefined ? undefined : parseId(f, 'departmentId'))
  })
}

/** POST /api/admin/courses — create (201) */
export async function POST(request: NextRequest) {
  return academicRoute(request, async (repo) => repo.createCourse(await readJson(request)), 201)
}
