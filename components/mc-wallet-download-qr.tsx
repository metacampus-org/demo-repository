"use client"

import { QRCodeSVG } from "qrcode.react"
import { Download } from "lucide-react"
import { MC_WALLET_DOWNLOAD_IS_PLACEHOLDER, MC_WALLET_DOWNLOAD_URL } from "@/lib/mc-wallet-config"
import { cn } from "@/lib/utils"

/** "Get mC Wallet" QR. Points at NEXT_PUBLIC_MC_WALLET_DOWNLOAD_URL (placeholder until a TestFlight/App Store link exists). */
export function McWalletDownloadQr({ size = 148, className }: { size?: number; className?: string }) {
  return (
    <div className={cn("flex flex-col items-center gap-3 text-center", className)} data-testid="mc-wallet-download-qr">
      <div className="rounded-2xl border border-border bg-white p-3 shadow-xs">
        <QRCodeSVG value={MC_WALLET_DOWNLOAD_URL} size={size} level="M" marginSize={0} title="Download mC Wallet" />
      </div>
      <div className="space-y-1">
        <p className="flex items-center justify-center gap-1.5 text-sm font-semibold text-foreground">
          <Download className="h-4 w-4 text-primary" aria-hidden="true" />
          Get mC Wallet
        </p>
        {MC_WALLET_DOWNLOAD_IS_PLACEHOLDER ? (
          <p className="max-w-[15rem] text-xs text-muted-foreground">
            <span className="rounded-full bg-secondary px-2 py-0.5 font-medium text-foreground">Placeholder</span>{" "}
            No App Store or TestFlight link yet. Set NEXT_PUBLIC_MC_WALLET_DOWNLOAD_URL.
          </p>
        ) : (
          <p className="max-w-[15rem] text-xs text-muted-foreground">Scan with your iPhone camera to install.</p>
        )}
      </div>
    </div>
  )
}
