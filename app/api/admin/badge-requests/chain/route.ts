import { NextRequest, NextResponse } from 'next/server'
import { requireAdminSession } from '@/lib/server-auth'
import { getBadgeAppId } from '@/lib/app-ids'
import { readChainBadgeRequests } from '@/lib/badge-chain-reader'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * GET /api/admin/badge-requests/chain — badge requests read from the badge app
 * on chain (algod global state + indexer). Read-only: no transactions, no
 * storage writes. Admin session required (also gated by middleware.ts and the
 * metacampus-auth proxy for /api/admin/*). Always 200 with notices when the
 * chain can't be read, so the Badge Manager page never breaks.
 */
export async function GET(request: NextRequest) {
  const auth = await requireAdminSession(request)
  if (!auth.ok) return auth.response

  let appId: number | null = null
  const notices: string[] = []
  try {
    appId = getBadgeAppId() ?? null
  } catch (error) {
    notices.push(`On-chain badge requests are not shown: ${error instanceof Error ? error.message : String(error)}`)
  }

  const result = appId
    ? await readChainBadgeRequests(appId)
    : notices.length
      ? { appId: null, requests: [], notices }
      : await readChainBadgeRequests(null)

  return NextResponse.json(
    { success: true, ...result },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
