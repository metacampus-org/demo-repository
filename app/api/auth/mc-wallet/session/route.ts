import { NextRequest, NextResponse } from "next/server"
import {
  consumeSession,
  createSignInSession,
  getSession,
  issueSessionToken,
  pollTokenMatches,
  resolvePortalOrigin,
} from "@/lib/mc-wallet-auth"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** POST: start an mC Wallet sign-in. Returns the deep link for the QR and a private poll token. */
export async function POST(request: NextRequest) {
  try {
    const origin = resolvePortalOrigin(request.nextUrl.origin)
    const { session, deepLink, callback } = createSignInSession(origin)
    return NextResponse.json(
      {
        success: true,
        sid: session.sid,
        pollToken: session.pollToken,
        deepLink,
        callback,
        origin,
        expiresAt: session.expiresAt,
      },
      { headers: { "Cache-Control": "no-store" } }
    )
  } catch (error) {
    console.error("mc-wallet session POST error:", error)
    return NextResponse.json({ success: false, error: "Could not start mC Wallet sign-in" }, { status: 500 })
  }
}

/** GET ?sid=…&poll=…: browser polls until mC Wallet has signed. The token is handed out once. */
export async function GET(request: NextRequest) {
  const sid = request.nextUrl.searchParams.get("sid") || ""
  const poll = request.nextUrl.searchParams.get("poll")
  const session = getSession(sid)
  const headers = { "Cache-Control": "no-store" }
  if (!session) return NextResponse.json({ success: true, status: "expired" }, { headers })
  if (!pollTokenMatches(session, poll)) {
    return NextResponse.json({ success: false, error: "Unknown sign-in request" }, { status: 404, headers })
  }
  if (session.status === "verified" && session.address) {
    const { token, expiresInSec } = issueSessionToken(session.address)
    consumeSession(sid)
    return NextResponse.json(
      { success: true, status: "verified", address: session.address, token, expiresInSec, tokenType: "Bearer" },
      { headers }
    )
  }
  if (Date.now() > session.expiresAt) {
    consumeSession(sid)
    return NextResponse.json({ success: true, status: "expired" }, { headers })
  }
  return NextResponse.json({ success: true, status: "pending", expiresAt: session.expiresAt }, { headers })
}
