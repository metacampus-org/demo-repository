import { NextRequest, NextResponse } from "next/server"
import { handleCallback, type CallbackBody } from "@/lib/mc-wallet-auth"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * POST from the mC Wallet iOS app after the student approves a portal sign-in.
 * Body: { v, sid, nonce, address, publicKey (base64, 1793 B), salt (0–255), signature (base64) }
 */
export async function POST(request: NextRequest) {
  let body: CallbackBody
  try {
    const parsed: unknown = await request.json()
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json({ success: false, error: "JSON object body required" }, { status: 400 })
    }
    body = parsed as CallbackBody
  } catch {
    return NextResponse.json({ success: false, error: "JSON body required" }, { status: 400 })
  }
  try {
    const result = handleCallback(body)
    if (!result.ok) return NextResponse.json({ success: false, error: result.error }, { status: result.status })
    return NextResponse.json({ success: true, address: result.address, message: "Signed in. Return to the Badge Manager." })
  } catch (error) {
    console.error("mc-wallet callback error:", error)
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 })
  }
}
