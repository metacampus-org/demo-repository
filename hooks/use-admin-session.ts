"use client"

import { useEffect, useState, useCallback } from "react"

export interface AdminSessionState {
  authenticated: boolean
  isLoading: boolean
  email: string | null
  name: string | null
  role: "super_admin" | "university_admin" | null
  isSuperAdmin: boolean
  refresh: () => Promise<void>
}

export function useAdminSession(): AdminSessionState {
  const [authenticated, setAuthenticated] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const [email, setEmail] = useState<string | null>(null)
  const [name, setName] = useState<string | null>(null)
  const [role, setRole] = useState<"super_admin" | "university_admin" | null>(null)
  const [isSuperAdmin, setIsSuperAdmin] = useState(false)

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/admin-session", {
        credentials: "include",
        cache: "no-store",
      })
      if (!res.ok) {
        setAuthenticated(false)
        setEmail(null)
        setName(null)
        setRole(null)
        setIsSuperAdmin(false)
        return
      }
      const data = await res.json()
      if (data.authenticated) {
        setAuthenticated(true)
        setEmail(data.email || null)
        setName(data.name || data.email || null)
        setRole(data.role || null)
        setIsSuperAdmin(Boolean(data.isSuperAdmin))
      } else {
        setAuthenticated(false)
        setEmail(null)
        setName(null)
        setRole(null)
        setIsSuperAdmin(false)
      }
    } catch {
      setAuthenticated(false)
      setEmail(null)
      setName(null)
      setRole(null)
      setIsSuperAdmin(false)
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    refresh()
  }, [refresh])

  return {
    authenticated,
    isLoading,
    email,
    name,
    role,
    isSuperAdmin,
    refresh,
  }
}
