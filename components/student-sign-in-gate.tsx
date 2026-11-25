"use client"

import { KeyRound, ShieldCheck, Smartphone } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { useWallet } from "@/contexts/wallet-context"
import { McWalletDownloadQr } from "@/components/mc-wallet-download-qr"

/** Shown on /student when nobody is signed in (instead of redirecting to the home page). */
export function StudentSignInGate() {
  const { connectWallet } = useWallet()
  return (
    <div className="mx-auto max-w-5xl px-5 py-10 sm:py-16" data-testid="student-sign-in-gate">
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">Student Portal</p>
      <h1 className="mt-2 font-display text-3xl font-medium tracking-tight sm:text-4xl">Sign in with mC Wallet</h1>
      <p className="mt-3 max-w-2xl text-muted-foreground">
        mC Wallet keeps your post-quantum Algorand key on your iPhone. Scan the sign-in QR with the app to prove it is you. No
        password, and the key never leaves the device.
      </p>

      <Card className="mt-8">
        <CardContent className="grid gap-8 p-6 sm:grid-cols-[auto_1fr] sm:p-8">
          <McWalletDownloadQr size={156} />
          <div className="flex flex-col justify-center gap-5">
            <ol className="space-y-4 text-sm">
              <li className="flex gap-3">
                <Smartphone className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
                <span><span className="font-semibold">Install mC Wallet</span> by scanning the QR, then create your account in the app.</span>
              </li>
              <li className="flex gap-3">
                <KeyRound className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
                <span><span className="font-semibold">Start sign-in here.</span> We show a one-time QR that expires in 5 minutes.</span>
              </li>
              <li className="flex gap-3">
                <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
                <span><span className="font-semibold">Approve in the app.</span> mC Wallet signs with Falcon-1024 and this page signs you in.</span>
              </li>
            </ol>
            <div>
              <Button size="lg" onClick={() => connectWallet()} data-testid="start-mc-wallet-sign-in">
                <ShieldCheck className="h-4 w-4" /> Sign in with mC Wallet
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
