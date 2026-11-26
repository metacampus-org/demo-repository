import { NextRequest } from 'next/server'
import { academicRoute, readJson } from '@/lib/academic-api'
import { parseId } from '@/lib/academic-structure'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

/** GET /api/admin/departments/:id */
export async function GET(request: NextRequest, { params }: Ctx) {
  const { id } = await params
  return academicRoute(request, (repo) => repo.getDepartment(parseId(id)))
}

/** PATCH /api/admin/departments/:id — partial update */
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { id } = await params
  return academicRoute(request, async (repo) => repo.updateDepartment(parseId(id), await readJson(request)))
}

export const PUT = PATCH

// No DELETE handler: deletes are not offered yet, so Next.js answers DELETE with 405.
