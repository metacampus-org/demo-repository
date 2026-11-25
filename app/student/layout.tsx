"use client"

import { RouteGuard } from "@/components/route-guard"
import { StudentSignInGate } from "@/components/student-sign-in-gate"

export default function StudentLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <RouteGuard requireAuth={true} fallbackPath="/" signedOutFallback={<StudentSignInGate />}>
      {children}
    </RouteGuard>
  )
}
