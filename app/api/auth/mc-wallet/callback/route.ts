import { NextRequest, NextResponse } from "next/server"
import { handleCallback, mcWalletDevLog, shortSid, type CallbackBody } from "@/lib/mc-wallet-auth"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * POST from the mC Wallet iOS app after the student approves a portal sign-in.
 * Body: { v, sid, nonce, address, publicKey (base64, 1793 B), salt (0–255), signature (base64) }
 */
export async function POST(request: NextRequest) {
  const from = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown"
  const ua = request.headers.get("user-agent") || "unknown"
  const log = (status: number, outcome: string, sid?: unknown) =>
    mcWalletDevLog(`callback POST from ${from} (${ua.slice(0, 60)}) sid ${shortSid(sid)} -> ${status} ${outcome}`)
  mcWalletDevLog(`callback POST received from ${from}`)
  let body: CallbackBody
  try {
    const parsed: unknown = await request.json()
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      log(400, "JSON object body required")
      return NextResponse.json({ success: false, error: "JSON object body required" }, { status: 400 })
    }
    body = parsed as CallbackBody
  } catch {
    log(400, "JSON body required")
    return NextResponse.json({ success: false, error: "JSON body required" }, { status: 400 })
  }
  try {
    const result = handleCallback(body)
    if (!result.ok) {
      log(result.status, result.error, body.sid)
      return NextResponse.json({ success: false, error: result.error }, { status: result.status })
    }
    log(200, "verified", body.sid)
    return NextResponse.json({ success: true, address: result.address, message: "Signed in. Return to the Badge Manager." })
  } catch (error) {
    console.error("mc-wallet callback error:", error)
    log(500, "internal error", body.sid)
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 })
  }
}
