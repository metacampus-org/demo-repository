import { NextRequest, NextResponse } from "next/server"
import {
  assertSessionSecretConfigured,
  callbackBaseUrlSource,
  consumeSession,
  createSignInSession,
  getSession,
  issueSessionToken,
  mcWalletDevLog,
  pollTokenMatches,
  resolveCallbackBaseUrl,
  ServerMisconfiguredError,
  shortSid,
} from "@/lib/mc-wallet-auth"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** POST: start an mC Wallet sign-in. Returns the deep link for the QR and a private poll token. */
export async function POST(_request: NextRequest) {
  const headers = { "Cache-Control": "no-store" }
  try {
    const origin = resolveCallbackBaseUrl()
    const { session, deepLink, callback } = createSignInSession(origin)
    mcWalletDevLog(`sign-in ${shortSid(session.sid)} started; QR callback URL: ${callback} (from ${callbackBaseUrlSource()})`)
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
      { headers }
    )
  } catch (error) {
    console.error("mc-wallet session POST error:", error)
    if (error instanceof ServerMisconfiguredError) {
      return NextResponse.json(
        { success: false, error: "server_misconfigured", message: error.message },
        { status: 500, headers }
      )
    }
    return NextResponse.json(
      {
        success: false,
        error: "internal_error",
        message: error instanceof Error ? error.message : "Could not start mC Wallet sign-in",
      },
      { status: 500, headers }
    )
  }
}

/** GET ?sid=…&poll=…: browser polls until mC Wallet has signed. The token is handed out once. */
export async function GET(request: NextRequest) {
  const headers = { "Cache-Control": "no-store" }
  try {
    assertSessionSecretConfigured()

    const sid = request.nextUrl.searchParams.get("sid") || ""
    const poll = request.nextUrl.searchParams.get("poll")
    const session = getSession(sid)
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
  } catch (error) {
    console.error("mc-wallet session GET error:", error)
    if (error instanceof ServerMisconfiguredError) {
      return NextResponse.json(
        { success: false, error: "server_misconfigured", message: error.message },
        { status: 500, headers }
      )
    }
    return NextResponse.json(
      {
        success: false,
        error: "internal_error",
        message: error instanceof Error ? error.message : "Failed to check mC Wallet sign-in session",
      },
      { status: 500, headers }
    )
  }
}
