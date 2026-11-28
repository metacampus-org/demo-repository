"use client"

import { useEffect } from "react"
import { usePathname } from "next/navigation"
import { useAdminSession } from "@/hooks/use-admin-session"

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const pathname = usePathname()
  const adminSession = useAdminSession()

  const sessionUnavailable = !adminSession.isLoading && adminSession.error === "unavailable"
  const needsLogin =
    !adminSession.isLoading &&
    !adminSession.authenticated &&
    adminSession.error !== "unavailable"

  useEffect(() => {
    if (needsLogin) {
      const target = pathname || "/university-admin"
      window.location.assign(`/auth/login?returnTo=${encodeURIComponent(target)}`)
    }
  }, [needsLogin, pathname])

  if (adminSession.isLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary mx-auto mb-4"></div>
          <p className="text-muted-foreground">Verifying admin session...</p>
        </div>
      </div>
    )
  }

  if (sessionUnavailable) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <div className="text-center space-y-3">
          <p className="text-muted-foreground">
            Couldn&apos;t verify your admin session. This may be temporary (for example a rate limit).
          </p>
          <button
            type="button"
            onClick={() => adminSession.refresh()}
            className="text-sm underline text-primary"
          >
            Try again
          </button>
        </div>
      </div>
    )
  }

  if (!adminSession.authenticated) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <div className="text-center space-y-3">
          <p className="text-muted-foreground">Redirecting to Google Admin Sign-In...</p>
          <a
            href={`/auth/login?returnTo=${encodeURIComponent(pathname || "/university-admin")}`}
            className="text-sm underline text-primary"
          >
            Sign in with Google
          </a>
        </div>
      </div>
    )
  }

  return <>{children}</>
}
