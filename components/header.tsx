"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { Shield, GraduationCap, User, Wifi, WifiOff, LogOut } from "lucide-react"
import { useWallet } from "@/contexts/wallet-context"
import { useAdminSession } from "@/hooks/use-admin-session"
import { WalletButton } from "@/components/wallet-button"
import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"

export function Header() {
  const pathname = usePathname()
  const { userRole, isConnected, isSuperAdmin, accountAddress } = useWallet()
  const adminSession = useAdminSession()

  // Get role display information
  const getRoleInfo = () => {
    if (!isConnected) return null
    
    if (isSuperAdmin()) {
      return { label: "Super Admin", variant: "destructive" as const }
    }
    
    switch (userRole) {
      case 1:
        return { label: "University Admin", variant: "default" as const }
      case 0:
        return { label: "Student", variant: "secondary" as const }
      default:
        return null
    }
  }

  const roleInfo = getRoleInfo()

  // Determine which navigation links to show based on admin Google session and wallet role
  const getNavLinks = () => {
    const links: { href: string; label: string; icon: any }[] = []

    if (adminSession.authenticated) {
      links.push({ href: "/university-admin", label: "University Portal", icon: GraduationCap })
      if (adminSession.isSuperAdmin) {
        links.push({ href: "/super-admin", label: "Super Admin", icon: Shield })
      }
      if (isConnected && userRole === 0) {
        links.push({ href: "/student", label: "Student Portal", icon: User })
      }
      return links
    }

    if (!isConnected) {
      return [
        { href: "/student", label: "Student Portal", icon: User },
        { href: "/university-admin", label: "University Portal", icon: GraduationCap },
      ]
    }

    // Students see only student portal
    if (userRole === 0) {
      links.push({ href: "/student", label: "Student Portal", icon: User })
    }

    return links
  }

  const navLinks = getNavLinks()

  // Format wallet address for display
  const formatWalletAddress = (address: string) => {
    return `${address.substring(0, 6)}...${address.substring(address.length - 4)}`
  }

  return (
    <header className="sticky top-0 z-50 border-b border-border/80 bg-background/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-3">
        <div className="flex items-center justify-start">
          <Link href="/" className="flex items-center gap-3">
            <span className="brand-mark" aria-hidden="true">m</span>
            <span className="hidden font-display text-xl font-medium tracking-tight text-foreground sm:inline">
              metaCAMPUS
            </span>
          </Link>
        </div>

        <nav className="flex flex-1 items-center justify-center gap-6">
          {navLinks.map((link) => {
            const Icon = link.icon
            return (
              <Link
                key={link.href}
                href={link.href}
                className={cn(
                  "flex min-h-10 items-center gap-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground",
                  pathname === link.href && "font-semibold text-foreground"
                )}
              >
                <Icon className="h-4 w-4" />
                <span className="hidden sm:inline">{link.label}</span>
              </Link>
            )
          })}
          
          {/* Show university signup link for unauthenticated users */}
          {!isConnected && (
            <Link
              href="/university-signup"
              className={cn(
                "flex min-h-10 items-center gap-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground",
                pathname === "/university-signup" && "font-semibold text-foreground"
              )}
            >
              <GraduationCap className="h-4 w-4" />
              <span className="hidden sm:inline">University Signup</span>
            </Link>
          )}
        </nav>

        <div className="flex items-center justify-end gap-3">
          {/* Connection Status Indicator */}
          <div className="hidden md:flex items-center gap-2">
            {isConnected ? (
              <>
                <div className="flex items-center gap-1">
                  <Wifi className="h-3 w-3 text-emerald-600" />
                  <span className="text-xs font-medium text-emerald-700">Connected</span>
                </div>
                <span className="font-mono text-xs text-muted-foreground">
                  {formatWalletAddress(accountAddress || "")}
                </span>
                {roleInfo && (
                  <Badge variant={roleInfo.variant}>
                    {roleInfo.label}
                  </Badge>
                )}
              </>
            ) : (
              <div className="flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1">
                <WifiOff className="h-3 w-3 text-muted-foreground" />
                <span className="text-xs font-medium text-muted-foreground">
                  Not Connected
                </span>
              </div>
            )}
          </div>
          
          {/* Mobile Connection Status */}
          <div className="md:hidden flex items-center">
            {isConnected ? (
              <div className="flex items-center gap-1">
                <Wifi className="h-3 w-3 text-emerald-600" />
                {roleInfo && (
                  <Badge variant={roleInfo.variant} className="text-xs">
                    {roleInfo.label}
                  </Badge>
                )}
              </div>
            ) : (
              <WifiOff className="h-3 w-3 text-muted-foreground" />
            )}
          </div>
          
          {adminSession.authenticated && (
            <div className="flex items-center gap-2">
              <Badge variant="default" className="hidden lg:inline-flex">
                {adminSession.email}
              </Badge>
              <form action="/auth/logout" method="post">
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-2.5 py-1 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Admin Sign Out</span>
                </button>
              </form>
            </div>
          )}
          <WalletButton />
        </div>
      </div>
    </header>
  )
}
