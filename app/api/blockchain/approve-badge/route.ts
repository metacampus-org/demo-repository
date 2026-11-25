import { type NextRequest, NextResponse } from "next/server"
import { requireAdminSession } from "@/lib/server-auth"

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAdminSession(request)
    if (!auth.ok) return auth.response

    const { requestId, adminAddress } = await request.json()
    const actor = adminAddress || auth.email

    if (!requestId) {
      return NextResponse.json({ error: "Request ID is required" }, { status: 400 })
    }

    // Generate mock transaction ID for demo
    const txId = `approve-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`

    return NextResponse.json({
      success: true,
      txId,
      approvedBy: actor,
      message: "Badge request approved on blockchain",
    })
  } catch (error) {
    console.error("Error approving badge request:", error)
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Failed to approve badge request",
        success: false,
      },
      { status: 500 },
    )
  }
}
