import { NextRequest, NextResponse } from 'next/server'
import { readFile } from 'fs/promises'
import { join } from 'path'

/**
 * GET /api/storage/load
 *
 * SECURITY (Phase 1 lockdown):
 * - Requires header `x-metacampus-internal-key` matching STORAGE_INTERNAL_KEY env var.
 * - Completely disabled in production unless the key is configured.
 * - Localhost-only fallback when no key is set (dev only).
 */
export async function GET(request: NextRequest) {
  const isProduction = process.env.NODE_ENV === 'production'
  const requiredKey = process.env.STORAGE_INTERNAL_KEY

  if (isProduction && !requiredKey) {
    return NextResponse.json(
      { success: false, error: 'Storage load endpoint is disabled in production' },
      { status: 403 }
    )
  }

  if (requiredKey) {
    const provided = request.headers.get('x-metacampus-internal-key')
    if (provided !== requiredKey) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized' },
        { status: 401 }
      )
    }
  } else {
    const host = request.headers.get('host') || ''
    if (!host.includes('localhost') && !host.includes('127.0.0.1')) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized – set STORAGE_INTERNAL_KEY' },
        { status: 401 }
      )
    }
  }

  try {
    const filePath = join(process.cwd(), 'data', 'storage.json')
    const fileContent = await readFile(filePath, 'utf-8')
    const data = JSON.parse(fileContent)

    return NextResponse.json(data)
  } catch (error) {
    console.error('Error loading from storage.json:', error)
    return NextResponse.json(
      { success: false, error: 'Failed to load data' },
      { status: 404 }
    )
  }
}
