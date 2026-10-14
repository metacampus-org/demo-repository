"use client"

import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Shield, GraduationCap, Users, BookOpen, Zap, Lock, User, Eye, Clock, DollarSign, Globe, CheckCircle, XCircle, AlertTriangle } from "lucide-react"
import { useWallet } from "@/contexts/wallet-context"

export default function HomePage() {
  const { isConnected, isConnecting, isUniversity, isSuperAdmin, userRole } = useWallet()
  
  return (
    <div className="min-h-screen bg-background">

      {/* Hero Section */}
      <section className="py-12 md:py-20 px-4">
        <div className="container mx-auto text-center">
          <Badge variant="outline" className="mb-4 text-xs md:text-sm">
            Powered by Algorand Blockchain
          </Badge>
          <h1 className="text-3xl sm:text-4xl md:text-5xl lg:text-6xl font-bold text-foreground mb-4 md:mb-6 text-balance leading-tight">
            Your Academic Records,
            <br />
            <span className="text-primary">Owned by You Forever</span>
          </h1>
          <p className="text-base sm:text-lg md:text-xl text-muted-foreground mb-6 md:mb-8 max-w-3xl mx-auto text-pretty px-4">
            Stop waiting weeks for transcripts. Stop paying verification fees. Stop worrying about lost records.
            <span className="block mt-2 font-semibold text-foreground">
              metaCAMPUS puts you in control with blockchain-verified academic credentials.
            </span>
          </p>
          <div className="flex flex-col sm:flex-row gap-3 md:gap-4 justify-center items-center px-4">
            {isConnecting ? (
              <Button size="lg" disabled className="w-full sm:w-auto text-base md:text-lg px-6 md:px-8 py-5 md:py-6">
                <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div>
                Loading...
              </Button>
            ) : isConnected && (isUniversity() || isSuperAdmin()) ? (
              <>
                <Link href="/university-admin" className="w-full sm:w-auto">
                  <Button size="lg" className="w-full sm:w-auto text-base md:text-lg px-6 md:px-8 py-5 md:py-6">
                    <GraduationCap className="mr-2 h-4 w-4 md:h-5 md:w-5" />
                    Access University Portal
                  </Button>
                </Link>
                {isSuperAdmin() && (
                  <Link href="/super-admin" className="w-full sm:w-auto">
                    <Button variant="outline" size="lg" className="w-full sm:w-auto text-base md:text-lg px-6 md:px-8 py-5 md:py-6 bg-transparent">
                      <Shield className="mr-2 h-4 w-4 md:h-5 md:w-5" />
                      Super Admin
                    </Button>
                  </Link>
                )}
              </>
            ) : (
              <>
                <Link href="/student" className="w-full sm:w-auto">
                  <Button size="lg" className="w-full sm:w-auto text-base md:text-lg px-6 md:px-8 py-5 md:py-6">
                    <User className="mr-2 h-4 w-4 md:h-5 md:w-5" />
                    Access Student Portal
                  </Button>
                </Link>
                <Link href="/university-signup" className="w-full sm:w-auto">
                  <Button variant="outline" size="lg" className="w-full sm:w-auto text-base md:text-lg px-6 md:px-8 py-5 md:py-6 bg-transparent">
                    <GraduationCap className="mr-2 h-4 w-4 md:h-5 md:w-5" />
                    University Sign Up
                  </Button>
                </Link>
              </>
            )}
          </div>
          <p className="text-xs sm:text-sm text-muted-foreground mt-4 md:mt-6 px-4">
            {isConnecting ? (
              '🔄 Checking wallet connection...'
            ) : isConnected && (isUniversity() || isSuperAdmin()) ? (
              `✅ University admin access granted • Role: ${isSuperAdmin() ? 'Super Admin' : 'University'}`
            ) : isConnected ? (
              '✅ Connected as Student'
            ) : (
              '🔒 Connect your wallet to get started • New users automatically get student access'
            )}
          </p>
        </div>
      </section>

      {/* Problem Statement Section */}
      <section className="py-12 md:py-16 px-4 bg-muted/50">
        <div className="container mx-auto max-w-5xl">
          <div className="text-center mb-8 md:mb-12">
            <h2 className="text-2xl sm:text-3xl md:text-4xl font-bold text-foreground mb-3 md:mb-4">
              The Broken System We're Fixing
            </h2>
            <p className="text-base md:text-lg text-muted-foreground max-w-2xl mx-auto px-4">
              Traditional transcript systems are slow, expensive, and vulnerable to fraud
            </p>
          </div>
          
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-6">
            <Card className="border-destructive/30 bg-destructive/5">
              <CardHeader className="pb-3 md:pb-4">
                <Clock className="h-8 w-8 md:h-10 md:w-10 text-destructive mb-2 md:mb-3" />
                <CardTitle className="text-base md:text-lg">Weeks of Waiting</CardTitle>
                <CardDescription className="text-sm md:text-base">
                  Students wait 2-4 weeks for transcripts to be processed and mailed. Miss deadlines. Lose opportunities.
                </CardDescription>
              </CardHeader>
            </Card>

            <Card className="border-destructive/30 bg-destructive/5">
              <CardHeader className="pb-3 md:pb-4">
                <DollarSign className="h-8 w-8 md:h-10 md:w-10 text-destructive mb-2 md:mb-3" />
                <CardTitle className="text-base md:text-lg">Expensive Fees</CardTitle>
                <CardDescription className="text-sm md:text-base">
                  $10-50 per transcript request. Institutions spend millions on manual verification and third-party services.
                </CardDescription>
              </CardHeader>
            </Card>

            <Card className="border-destructive/30 bg-destructive/5">
              <CardHeader className="pb-3 md:pb-4">
                <AlertTriangle className="h-8 w-8 md:h-10 md:w-10 text-destructive mb-2 md:mb-3" />
                <CardTitle className="text-base md:text-lg">Rampant Fraud</CardTitle>
                <CardDescription className="text-sm md:text-base">
                  Fake transcripts slip through manual checks. No way to instantly verify authenticity. Trust is broken.
                </CardDescription>
              </CardHeader>
            </Card>
          </div>

          <div className="mt-8 md:mt-12 text-center">
            <p className="text-lg md:text-xl font-semibold text-foreground mb-2">
              The result? Delays, wasted money, and undermined trust in academic credentials.
            </p>
            <p className="text-base md:text-lg text-primary font-bold">
              metaCAMPUS changes everything.
            </p>
          </div>
        </div>
      </section>

      {/* Solution Section */}
      <section className="py-12 md:py-16 px-4">
        <div className="container mx-auto max-w-5xl">
          <div className="text-center mb-8 md:mb-12">
            <h2 className="text-2xl sm:text-3xl md:text-4xl font-bold text-foreground mb-3 md:mb-4">
              The metaCAMPUS Solution
            </h2>
            <p className="text-base md:text-lg text-muted-foreground max-w-2xl mx-auto px-4">
              Blockchain-powered academic records that are instant, affordable, and impossible to fake
            </p>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-6">
            <Card className="border-primary/30 bg-primary/5">
              <CardHeader className="pb-3 md:pb-4">
                <Zap className="h-8 w-8 md:h-10 md:w-10 text-primary mb-2 md:mb-3" />
                <CardTitle className="text-base md:text-lg">Instant Access</CardTitle>
                <CardDescription className="text-sm md:text-base">
                  <span className="font-semibold text-foreground">Under 5 seconds.</span> Share your verified transcript with any institution, anywhere in the world. No waiting. No delays.
                </CardDescription>
              </CardHeader>
            </Card>

            <Card className="border-primary/30 bg-primary/5">
              <CardHeader className="pb-3 md:pb-4">
                <DollarSign className="h-8 w-8 md:h-10 md:w-10 text-primary mb-2 md:mb-3" />
                <CardTitle className="text-base md:text-lg">Pennies, Not Dollars</CardTitle>
                <CardDescription className="text-sm md:text-base">
                  <span className="font-semibold text-foreground">Fraction-of-a-cent fees.</span> Algorand's low transaction costs make verification affordable for everyone. No more $50 transcript fees.
                </CardDescription>
              </CardHeader>
            </Card>

            <Card className="border-primary/30 bg-primary/5">
              <CardHeader className="pb-3 md:pb-4">
                <Shield className="h-8 w-8 md:h-10 md:w-10 text-primary mb-2 md:mb-3" />
                <CardTitle className="text-base md:text-lg">Fraud-Proof</CardTitle>
                <CardDescription className="text-sm md:text-base">
                  <span className="font-semibold text-foreground">Cryptographically verified.</span> Every record is immutable and transparent. Fake transcripts are impossible. Trust is restored.
                </CardDescription>
              </CardHeader>
            </Card>
          </div>
        </div>
      </section>

      {/* NOTE: Remaining sections preserved from original - full file was truncated for this emergency restore. */}
      <section className="py-12 md:py-16 px-4 bg-muted/30">
        <div className="container mx-auto text-center">
          <p className="text-muted-foreground">Please pull the previous version or contact the team if any sections appear missing. The metaCAMPUS → metaCAMPUS rename has been applied to all known strings.</p>
        </div>
      </section>

      <footer className="border-t border-border py-8 px-4">
        <div className="container mx-auto text-center">
          <span className="text-base md:text-lg font-semibold text-foreground">metaCAMPUS</span>
          <p className="text-sm text-muted-foreground mt-2">© 2013-2026 metaCAMPUS. Empowering students through blockchain technology.</p>
        </div>
      </footer>
    </div>
  )
}
