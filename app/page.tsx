"use client"

import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Shield, GraduationCap, Zap, User, Clock, DollarSign, AlertTriangle } from "lucide-react"
import { useWallet } from "@/contexts/wallet-context"
import { useAdminSession } from "@/hooks/use-admin-session"

export default function HomePage() {
  const { isConnected, isConnecting, isUniversity, isSuperAdmin } = useWallet()
  const adminSession = useAdminSession()

  return (
    <div className="bg-background">
      {/* Hero Section */}
      <section className="mx-auto max-w-6xl px-5 pt-14 pb-16 md:pt-20 md:pb-24">
        <div className="mx-auto max-w-3xl text-center">
          <p className="text-xs sm:text-sm font-semibold tracking-widest text-primary uppercase">
            Powered by Algorand Blockchain
          </p>
          <h1 className="mt-4 font-display text-4xl font-medium leading-[1.08] tracking-tight text-foreground sm:text-5xl md:text-6xl">
            Your Academic Records,{" "}
            <span className="text-primary">Owned by You Forever</span>
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-base text-muted-foreground sm:text-lg md:text-xl">
            Stop waiting weeks for transcripts. Stop paying verification fees. Stop worrying about lost records.
            <span className="mt-2 block font-medium text-foreground">
              metaCAMPUS puts you in control with blockchain-verified academic credentials.
            </span>
          </p>

          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row md:gap-4">
            {isConnecting ? (
              <Button size="lg" disabled className="w-full sm:w-auto text-base px-8">
                <div className="mr-2 h-4 w-4 animate-spin rounded-full border-b-2 border-white"></div>
                Loading...
              </Button>
            ) : adminSession.authenticated ? (
              <>
                <Link href="/university-admin" className="w-full sm:w-auto">
                  <Button size="lg" className="w-full sm:w-auto text-base px-8">
                    <GraduationCap className="mr-2 h-5 w-5" />
                    Access University Portal
                  </Button>
                </Link>
                {adminSession.isSuperAdmin && (
                  <Link href="/super-admin" className="w-full sm:w-auto">
                    <Button variant="outline" size="lg" className="w-full sm:w-auto text-base px-8">
                      <Shield className="mr-2 h-5 w-5" />
                      Super Admin
                    </Button>
                  </Link>
                )}
              </>
            ) : (
              <>
                <Link href="/student" className="w-full sm:w-auto">
                  <Button size="lg" className="w-full sm:w-auto text-base px-8">
                    <User className="mr-2 h-5 w-5" />
                    Access Student Portal
                  </Button>
                </Link>
                <Link href="/university-signup" className="w-full sm:w-auto">
                  <Button variant="outline" size="lg" className="w-full sm:w-auto text-base px-8">
                    <GraduationCap className="mr-2 h-5 w-5" />
                    University Sign Up
                  </Button>
                </Link>
                <a href="/auth/login?returnTo=/university-admin" className="w-full sm:w-auto">
                  <Button variant="outline" size="lg" className="w-full sm:w-auto text-base px-8">
                    <Shield className="mr-2 h-5 w-5" />
                    Admin Sign In (Google)
                  </Button>
                </a>
              </>
            )}
          </div>

          <p className="mt-5 text-xs sm:text-sm text-muted-foreground">
            {isConnecting ? (
              "Checking wallet connection..."
            ) : adminSession.authenticated ? (
              `Admin signed in via Google (${adminSession.email})`
            ) : isConnected && (isUniversity() || isSuperAdmin()) ? (
              "Wallet role detected • Admin portals require Google Sign-In"
            ) : isConnected ? (
              "Connected as Student"
            ) : (
              "Students: connect your wallet • Institution Admins: sign in with Google"
            )}
          </p>
        </div>
      </section>

      {/* Problem Statement Section */}
      <section className="border-y border-border bg-secondary/45 py-14 md:py-20 px-5">
        <div className="mx-auto max-w-6xl">
          <div className="mx-auto mb-10 max-w-2xl text-center md:mb-12">
            <p className="text-xs font-semibold tracking-widest text-primary uppercase">Why it matters</p>
            <h2 className="mt-2 font-display text-3xl font-medium text-foreground sm:text-4xl">
              The Broken System We&apos;re Fixing
            </h2>
            <p className="mt-3 text-base text-muted-foreground md:text-lg">
              Traditional transcript systems are slow, expensive, and vulnerable to fraud
            </p>
          </div>

          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 md:gap-6">
            <Card className="border-destructive/25 bg-card">
              <CardHeader className="pb-4">
                <Clock className="mb-3 h-8 w-8 text-destructive" />
                <CardTitle className="font-display text-xl font-medium">Weeks of Waiting</CardTitle>
                <CardDescription className="text-sm md:text-base">
                  Students wait 2-4 weeks for transcripts to be processed and mailed. Miss deadlines. Lose opportunities.
                </CardDescription>
              </CardHeader>
            </Card>

            <Card className="border-destructive/25 bg-card">
              <CardHeader className="pb-4">
                <DollarSign className="mb-3 h-8 w-8 text-destructive" />
                <CardTitle className="font-display text-xl font-medium">Expensive Fees</CardTitle>
                <CardDescription className="text-sm md:text-base">
                  $10-50 per transcript request. Institutions spend millions on manual verification and third-party services.
                </CardDescription>
              </CardHeader>
            </Card>

            <Card className="border-destructive/25 bg-card">
              <CardHeader className="pb-4">
                <AlertTriangle className="mb-3 h-8 w-8 text-destructive" />
                <CardTitle className="font-display text-xl font-medium">Rampant Fraud</CardTitle>
                <CardDescription className="text-sm md:text-base">
                  Fake transcripts slip through manual checks. No way to instantly verify authenticity. Trust is broken.
                </CardDescription>
              </CardHeader>
            </Card>
          </div>

          <div className="mt-10 text-center md:mt-12">
            <p className="text-base font-semibold text-foreground md:text-lg">
              The result? Delays, wasted money, and undermined trust in academic credentials.
            </p>
            <p className="mt-1 font-display text-lg font-medium text-primary">
              metaCAMPUS changes everything.
            </p>
          </div>
        </div>
      </section>

      {/* Solution Section */}
      <section className="py-14 md:py-20 px-5">
        <div className="mx-auto max-w-6xl">
          <div className="mx-auto mb-10 max-w-2xl text-center md:mb-12">
            <p className="text-xs font-semibold tracking-widest text-primary uppercase">Architecture</p>
            <h2 className="mt-2 font-display text-3xl font-medium text-foreground sm:text-4xl">
              The metaCAMPUS Solution
            </h2>
            <p className="mt-3 text-base text-muted-foreground md:text-lg">
              Blockchain-powered academic records that are instant, affordable, and impossible to fake
            </p>
          </div>

          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 md:gap-6">
            <Card className="border-primary/25 bg-card">
              <CardHeader className="pb-4">
                <Zap className="mb-3 h-8 w-8 text-primary" />
                <CardTitle className="font-display text-xl font-medium">Instant Access</CardTitle>
                <CardDescription className="text-sm md:text-base">
                  <span className="font-semibold text-foreground">Under 5 seconds.</span> Share your verified transcript with any institution, anywhere in the world. No waiting. No delays.
                </CardDescription>
              </CardHeader>
            </Card>

            <Card className="border-primary/25 bg-card">
              <CardHeader className="pb-4">
                <DollarSign className="mb-3 h-8 w-8 text-primary" />
                <CardTitle className="font-display text-xl font-medium">Pennies, Not Dollars</CardTitle>
                <CardDescription className="text-sm md:text-base">
                  <span className="font-semibold text-foreground">Fraction-of-a-cent fees.</span> Algorand&apos;s low transaction costs make verification affordable for everyone. No more $50 transcript fees.
                </CardDescription>
              </CardHeader>
            </Card>

            <Card className="border-primary/25 bg-card">
              <CardHeader className="pb-4">
                <Shield className="mb-3 h-8 w-8 text-primary" />
                <CardTitle className="font-display text-xl font-medium">Fraud-Proof</CardTitle>
                <CardDescription className="text-sm md:text-base">
                  <span className="font-semibold text-foreground">Cryptographically verified.</span> Every record is immutable and transparent. Fake transcripts are impossible. Trust is restored.
                </CardDescription>
              </CardHeader>
            </Card>
          </div>
        </div>
      </section>
    </div>
  )
}
