"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { QRCodeSVG } from "qrcode.react"
import { CheckCircle2, Loader2, QrCode, RefreshCw, ShieldCheck, Smartphone } from "lucide-react"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { useWallet } from "@/contexts/wallet-context"
import { McWalletDownloadQr } from "@/components/mc-wallet-download-qr"

type Phase = "starting" | "waiting" | "opened" | "verified" | "expired" | "error"

type SessionInfo = { sid: string; pollToken: string; deepLink: string; callback: string; expiresAt: number; origin: string; startedAt: number }

const POLL_MS = 2500
/** After this long with no callback, say we're still waiting for the phone and show where it must POST. */
export const MC_WALLET_STALL_MS = 20_000

function formatRemaining(ms: number) {
  const total = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`
}

/** Student sign-in with the mC Wallet iOS app: QR (desktop) or deep link (same phone), then poll. */
export function McWalletSignInDialog() {
  const { isMcWalletDialogOpen, setMcWalletDialogOpen, completeMcWalletSignIn } = useWallet()
  const [phase, setPhase] = useState<Phase>("starting")
  const [session, setSession] = useState<SessionInfo | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [error, setError] = useState<string | null>(null)
  const [signedAddress, setSignedAddress] = useState<string | null>(null)
  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const completeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const completeSignInRef = useRef(completeMcWalletSignIn)
  const activeSidRef = useRef<string | null>(null)
  const isDialogOpenRef = useRef(isMcWalletDialogOpen)
  const startAttemptRef = useRef(0)

  completeSignInRef.current = completeMcWalletSignIn
  isDialogOpenRef.current = isMcWalletDialogOpen

  const stopPolling = useCallback(() => {
    if (pollRef.current) clearTimeout(pollRef.current)
    pollRef.current = null
  }, [])

  const clearCompleteTimer = useCallback(() => {
    if (completeTimerRef.current) clearTimeout(completeTimerRef.current)
    completeTimerRef.current = null
  }, [])

  const start = useCallback(async () => {
    const attemptId = ++startAttemptRef.current
    stopPolling()
    clearCompleteTimer()
    activeSidRef.current = null
    setPhase("starting")
    setError(null)
    setSession(null)
    setSignedAddress(null)
    try {
      const res = await fetch("/api/auth/mc-wallet/session", { method: "POST" })
      const data = await res.json().catch(() => null)
      if (!isDialogOpenRef.current || startAttemptRef.current !== attemptId) return
      if (!res.ok || !data?.success) {
        throw new Error(data?.message || data?.error || `Could not start sign-in (HTTP ${res.status})`)
      }
      activeSidRef.current = data.sid
      setSession({
        sid: data.sid,
        pollToken: data.pollToken,
        deepLink: data.deepLink,
        callback: data.callback,
        expiresAt: data.expiresAt,
        origin: data.origin,
        startedAt: Date.now(),
      })
      setPhase("waiting")
    } catch (e) {
      if (!isDialogOpenRef.current || startAttemptRef.current !== attemptId) return
      setError(e instanceof Error ? e.message : "Could not start sign-in")
      setPhase("error")
    }
  }, [stopPolling, clearCompleteTimer])

  // New sign-in request each time the dialog opens.
  useEffect(() => {
    if (isMcWalletDialogOpen) start()
    else {
      startAttemptRef.current += 1
      activeSidRef.current = null
      stopPolling()
      clearCompleteTimer()
      setSession(null)
      setSignedAddress(null)
    }
    return () => {
      stopPolling()
      clearCompleteTimer()
    }
  }, [isMcWalletDialogOpen, start, stopPolling, clearCompleteTimer])

  const isPollingPhase = phase === "waiting" || phase === "opened"

  // Poll for the signed callback. Keep completeMcWalletSignIn in a ref and track activeSidRef
  // so re-renders or waiting/opened toggles never drop a verified one-time token in flight.
  useEffect(() => {
    if (!session || !isPollingPhase) return
    const sid = session.sid
    let cancelled = false
    const tick = async () => {
      try {
        const res = await fetch(
          `/api/auth/mc-wallet/session?sid=${encodeURIComponent(sid)}&poll=${encodeURIComponent(session.pollToken)}`,
          { cache: "no-store" }
        )
        const data = await res.json().catch(() => null)
        if (res.ok && data?.success !== false && data?.status === "verified" && data?.token) {
          if (activeSidRef.current !== sid) return
          activeSidRef.current = null
          stopPolling()
          setSignedAddress(data.address)
          setPhase("verified")
          clearCompleteTimer()
          completeTimerRef.current = setTimeout(() => {
            completeTimerRef.current = null
            completeSignInRef.current(data.address, data.token, data.expiresInSec)
          }, 900)
          return
        }
        if (cancelled || activeSidRef.current !== sid) return
        if (!res.ok || data?.success === false) {
          activeSidRef.current = null
          if (res.status === 404) {
            setPhase("expired")
            return
          }
          setError(data?.message || data?.error || `Sign-in check failed (HTTP ${res.status})`)
          setPhase("error")
          return
        }
        if (data?.status === "expired") {
          activeSidRef.current = null
          setPhase("expired")
          return
        }
      } catch {
        // transient network error: keep polling until expiry
      }
      if (!cancelled && activeSidRef.current === sid) pollRef.current = setTimeout(tick, POLL_MS)
    }
    pollRef.current = setTimeout(tick, POLL_MS)
    return () => {
      cancelled = true
      stopPolling()
    }
  }, [session, isPollingPhase, stopPolling, clearCompleteTimer])

  // Countdown
  useEffect(() => {
    if (!isMcWalletDialogOpen) return
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [isMcWalletDialogOpen])

  useEffect(() => {
    if (session && (phase === "waiting" || phase === "opened") && now > session.expiresAt) {
      activeSidRef.current = null
      setPhase("expired")
    }
  }, [now, session, phase])

  const openApp = () => {
    if (!session) return
    setPhase("opened")
    window.location.href = session.deepLink
  }

  const remaining = session ? formatRemaining(session.expiresAt - now) : "5:00"
  const stalled =
    !!session && (phase === "waiting" || phase === "opened") && now - session.startedAt >= MC_WALLET_STALL_MS
  const stallNotice = stalled && session ? (
    <div
      role="status"
      className="mx-auto mt-4 max-w-xl rounded-lg border border-amber-300 bg-amber-50 p-3 text-left text-xs text-amber-900"
      data-testid="mc-wallet-stalled"
    >
      <p className="font-semibold">Still waiting for the phone.</p>
      <p className="mt-1">
        No approval has reached this server yet. After you tap Approve, mC Wallet must be able to reach this callback URL
        from the phone (same Wi-Fi, and nothing blocking the port):
      </p>
      <p className="mt-1 break-all font-mono" data-testid="mc-wallet-stalled-callback">{session.callback}</p>
    </div>
  ) : null

  return (
    <Dialog open={isMcWalletDialogOpen} onOpenChange={setMcWalletDialogOpen}>
      <DialogContent className="flex max-h-[92vh] flex-col overflow-hidden sm:max-w-2xl" data-testid="mc-wallet-dialog" data-phase={phase}>
        <DialogHeader>
          <DialogTitle className="font-display text-2xl font-medium">Sign in with mC Wallet</DialogTitle>
          <DialogDescription>
            Your post-quantum (Falcon-1024) key stays in the app. mC Wallet signs a one-time request for this portal.
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto">
        {phase === "verified" ? (
          <div className="flex flex-col items-center gap-3 py-10 text-center" data-testid="mc-wallet-verified">
            <CheckCircle2 className="h-12 w-12 text-emerald-600" aria-hidden="true" />
            <p className="text-lg font-semibold">Signature verified</p>
            <p className="font-mono text-xs text-muted-foreground break-all">{signedAddress}</p>
          </div>
        ) : phase === "opened" ? (
          <div className="flex flex-col items-center gap-4 py-8 text-center" data-testid="mc-wallet-waiting">
            <div className="relative">
              <Smartphone className="h-14 w-14 text-primary" aria-hidden="true" />
              <Loader2 className="absolute -right-3 -top-2 h-6 w-6 animate-spin text-primary" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <p className="text-lg font-semibold">Waiting for mC Wallet…</p>
              <p className="text-sm text-muted-foreground">
                Approve the sign-in in the app. This page continues on its own once the signature is verified.
              </p>
            </div>
            <p className="rounded-full bg-secondary px-3 py-1 text-xs font-medium" aria-live="polite">
              Request expires in {remaining}
            </p>
            <Button variant="outline" size="sm" onClick={() => setPhase("waiting")}>
              <QrCode className="h-4 w-4" /> Show QR codes again
            </Button>
          </div>
        ) : (
          <div className="grid gap-6 sm:grid-cols-[1fr_auto_1fr] sm:items-start">
            <McWalletDownloadQr size={140} className="order-2 sm:order-1" />
            <div className="order-3 hidden h-full w-px bg-border sm:order-2 sm:block" aria-hidden="true" />
            <div className="order-1 flex flex-col items-center gap-3 text-center sm:order-3" data-testid="mc-wallet-signin-qr">
              <div className="flex h-[166px] w-[166px] items-center justify-center rounded-2xl border-2 border-primary/40 bg-white p-3 shadow-xs">
                {session && phase === "waiting" ? (
                  <QRCodeSVG value={session.deepLink} size={140} level="M" marginSize={0} title="Sign in with mC Wallet" />
                ) : phase === "expired" ? (
                  <Button size="sm" onClick={start}><RefreshCw className="h-4 w-4" /> New QR</Button>
                ) : phase === "error" ? (
                  <Button size="sm" variant="outline" onClick={start}><RefreshCw className="h-4 w-4" /> Retry</Button>
                ) : (
                  <Loader2 className="h-8 w-8 animate-spin text-primary" aria-label="Preparing sign-in" />
                )}
              </div>
              {session?.callback && phase === "waiting" && (
                <p
                  className="max-w-[18rem] break-all font-mono text-[11px] text-muted-foreground"
                  data-testid="mc-wallet-callback-url"
                >
                  Callback: {session.callback}
                </p>
              )}
              <div className="space-y-1">
                <p className="flex items-center justify-center gap-1.5 text-sm font-semibold">
                  <ShieldCheck className="h-4 w-4 text-primary" aria-hidden="true" />
                  Already have mC Wallet?
                </p>
                <p className="max-w-[16rem] text-xs text-muted-foreground">
                  In mC Wallet: <span className="font-medium text-foreground">Profile</span> › Scan Badge Manager QR, or scan with the iPhone Camera.
                </p>
              </div>
              {phase === "waiting" && (
                <p className="flex items-center gap-2 text-xs font-medium text-muted-foreground" aria-live="polite">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> Waiting for approval · expires in {remaining}
                </p>
              )}
              {phase === "expired" && <p className="text-xs text-destructive">This QR expired. Make a new one.</p>}
              {phase === "error" && <p className="text-xs text-destructive">{error}</p>}
              <Button className="w-full sm:w-auto" onClick={openApp} disabled={!session || phase !== "waiting"} data-testid="open-mc-wallet">
                <Smartphone className="h-4 w-4" /> Open mC Wallet on your phone
              </Button>
            </div>
          </div>
        )}
        {stallNotice}
        </div>

        <div className="mt-2 shrink-0 border-t border-border pt-3 text-center text-xs text-muted-foreground">
          University staff?{" "}
          <Link href="/university-admin" className="font-medium text-primary underline underline-offset-2" onClick={() => setMcWalletDialogOpen(false)}>
            Sign in to the University Portal
          </Link>
        </div>
      </DialogContent>
    </Dialog>
  )
}
