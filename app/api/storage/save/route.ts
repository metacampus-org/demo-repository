import { NextRequest, NextResponse } from 'next/server'
import { mkdir, writeFile } from 'fs/promises'
import { join } from 'path'

/**
 * POST /api/storage/save
 *
 * SECURITY (Phase 1 lockdown):
 * - Requires header `x-metacampus-internal-key` matching STORAGE_INTERNAL_KEY env var.
 * - Completely disabled in production unless the key is configured.
 * - Localhost-only fallback when no key is set (dev only).
 * - 2 MB payload size limit.
 * Prefer the SQLite service for any production data path.
 */
export async function POST(request: NextRequest) {
  const isProduction = process.env.NODE_ENV === 'production'
  const requiredKey = process.env.STORAGE_INTERNAL_KEY

  // Production gate: refuse unless a key is configured
  if (isProduction && !requiredKey) {
    return NextResponse.json(
      { success: false, error: 'Storage write endpoint is disabled in production' },
      { status: 403 }
    )
  }

  // Shared-secret check
  if (requiredKey) {
    const provided = request.headers.get('x-metacampus-internal-key')
    if (provided !== requiredKey) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized' },
        { status: 401 }
      )
    }
  } else {
    // Dev fallback – only allow localhost
    const host = request.headers.get('host') || ''
    if (!host.includes('localhost') && !host.includes('127.0.0.1')) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized – set STORAGE_INTERNAL_KEY' },
        { status: 401 }
      )
    }
  }

  try {
    const data = await request.json()

    // Size guard
    const serialized = JSON.stringify(data)
    if (serialized.length > 2 * 1024 * 1024) {
      return NextResponse.json(
        { success: false, error: 'Payload too large (max 2 MB)' },
        { status: 413 }
      )
    }

    const dataDir = join(process.cwd(), 'data')
    // A fresh clone has no data/ folder; create it instead of failing with 500.
    await mkdir(dataDir, { recursive: true })
    const filePath = join(dataDir, 'storage.json')
    await writeFile(filePath, JSON.stringify(data, null, 2))

    return NextResponse.json({
      success: true,
      message: 'Data saved to storage.json successfully',
    })
  } catch (error) {
    console.error('Error saving to storage.json:', error)
    return NextResponse.json(
      { success: false, error: 'Failed to save data' },
      { status: 500 }
    )
  }
}
