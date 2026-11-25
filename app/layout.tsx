import type { Metadata } from "next"
import { Figtree, Newsreader } from "next/font/google"
import "./globals.css"
import { WalletProvider } from "@/contexts/wallet-context"
import { Header } from "@/components/header"
import { Toaster } from "@/components/ui/toaster"
import { Analytics } from '@vercel/analytics/next'
import { validateEnvironment, logValidationResults } from "@/lib/env-validation"

// Validate environment variables on app startup
if (typeof window === 'undefined') {
  const validationResult = validateEnvironment()
  logValidationResults(validationResult)
  
  if (!validationResult.isValid && process.env.NODE_ENV === 'development') {
    console.error('\n⚠️  The application may not function correctly with invalid environment configuration.')
    console.error('Please fix the errors above before continuing.\n')
  }
}

const figtree = Figtree({
  variable: "--font-figtree",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
})

const newsreader = Newsreader({
  variable: "--font-newsreader",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
})

export const metadata: Metadata = {
  title: "metaCAMPUS Badge Manager",
  description: "Blockchain-powered academic credential management",
  generator: 'v0.app',
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en" suppressHydrationWarning={true}>
      <body className={`${figtree.variable} ${newsreader.variable} antialiased`}>
        <WalletProvider>
          <div className="relative flex min-h-screen flex-col bg-background text-foreground">
            <Header />
            <main className="flex-1">{children}</main>
            <footer className="border-t border-border bg-card/70">
              <div className="mx-auto flex max-w-6xl flex-col gap-4 px-5 py-8 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="font-display text-lg font-medium text-foreground">metaCAMPUS</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    © 2013–2026 metaCAMPUS. Empowering students through decentralized credentials.
                  </p>
                </div>
                <p className="text-xs text-muted-foreground">
                  <a className="underline underline-offset-2 hover:text-primary" href="https://x.ai">Powered by xAI</a>
                </p>
              </div>
            </footer>
          </div>
          <Toaster />
          {process.env.NODE_ENV === 'production' && <Analytics />}
        </WalletProvider>
      </body>
    </html>
  )
}
