"use client"

import { useState, useEffect } from "react"
import Link from "next/link"
import { useWallet } from "@/contexts/wallet-context"
import { useAdminSession } from "@/hooks/use-admin-session"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Shield, Users, Award, Clock, CheckCircle, XCircle, Search, ArrowLeft, Eye, Check, X, Hash, BookOpen, Link2, AlertTriangle } from "lucide-react"
import { badgeService } from "@/lib/badge-service"
import { isApprovedLocallyOnly, type QueueBadgeRequest } from "@/lib/badge-chain-queue"
import { useToast } from "@/hooks/use-toast"

interface InstitutionStats {
  totalRequests: number
  pendingRequests: number
  approvedBadges: number
  rejectedRequests: number
  activeStudents: number
  totalCourses: number
}

export default function AdminDashboard() {
  const [searchTerm, setSearchTerm] = useState("")
  const [statusFilter, setStatusFilter] = useState<string>("all")
  const [badgeRequests, setBadgeRequests] = useState<QueueBadgeRequest[]>([])
  const [queueNotices, setQueueNotices] = useState<string[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const { accountAddress } = useWallet()
  const adminSession = useAdminSession()
  const { toast } = useToast()

  // Load badge requests on component mount
  const loadBadgeRequests = async () => {
    try {
      // Local storage.json requests merged with on-chain requests (read-only).
      const { requests, notices } = await badgeService.getBadgeQueue()
      setBadgeRequests(requests)
      setQueueNotices(notices)
    } catch (error) {
      console.error("Error loading badge requests:", error)
    }
  }

  useEffect(() => {
    loadBadgeRequests()
  }, [])


  // Approve badge request with blockchain integration
  const handleApproveBadge = async (queueEntry: QueueBadgeRequest) => {
    const requestId = queueEntry.id
    if (!adminSession.authenticated) {
      toast({
        title: "Admin Sign-In Required",
        description: "Please sign in with an allowlisted Google account to approve badges.",
        variant: "destructive"
      })
      return
    }

    const adminActor = accountAddress || adminSession.email || "google-admin"

    setIsLoading(true)
    try {
      console.log("🎓 STARTING BADGE APPROVAL PROCESS")
      console.log("Request ID:", requestId)
      console.log("Admin Actor:", adminActor)
      console.log("Admin Role:", adminSession.role)
      console.log("Timestamp:", new Date().toISOString())

      const result = await badgeService.approveBadgeRequest(requestId, adminActor, queueEntry)
      
      // Approve builds the approve transactions but does not sign or send them,
      // so the approval exists only in this app until it is approved on chain.
      console.log("✅ Badge request approved in the app (not yet approved on chain)")
      console.log("Badge Hash:", result.badgeHash)
      console.log("Verification Hash:", result.verificationHash)
      console.log("Unsigned transaction ID (not sent):", result.txId)

      toast({
        title: "Approved in the app",
        description: `Not yet approved on chain: no transaction was signed or sent. Badge hash: ${result.badgeHash.substring(0, 16)}...`,
      })
      await loadBadgeRequests()
    } catch (error) {
      console.error("❌ BADGE APPROVAL FAILED:", error)
      toast({
        title: "Badge Approval Failed",
        description: error instanceof Error ? error.message : "Unknown error occurred",
        variant: "destructive"
      })
    } finally {
      setIsLoading(false)
    }
  }



  // Calculate real statistics from badge requests
  const stats: InstitutionStats = {
    totalRequests: badgeRequests.length,
    pendingRequests: badgeRequests.filter((req) => req && req.status === "pending").length,
    approvedBadges: badgeRequests.filter((req) => req && req.status === "approved").length,
    rejectedRequests: badgeRequests.filter((req) => req && req.status === "rejected").length,
    activeStudents: new Set(badgeRequests.map(req => req.walletAddress || req.studentHash)).size,
    totalCourses: new Set(badgeRequests.map(req => req.courseId as string | undefined)).size,
  }

  const filteredRequests = badgeRequests.filter((request) => {
    if (!request) return false
    
    const matchesSearch = searchTerm === "" || [
      request.studentHash,
      request.walletAddress,
      request.courseId,
      request.courseName,
      request.onChainHash,
    ].some(field => typeof field === "string" && field.toLowerCase().includes(searchTerm.toLowerCase()))

    const matchesStatus = statusFilter === "all" || request.status === statusFilter

    return matchesSearch && matchesStatus
  })

  const getStatusIcon = (status: string) => {
    switch (status) {
      case "pending":
        return <Clock className="h-4 w-4 text-primary" />
      case "approved":
        return <CheckCircle className="h-4 w-4 text-green-500" />
      case "rejected":
        return <XCircle className="h-4 w-4 text-red-500" />
      default:
        return null
    }
  }

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "pending":
        return (
          <Badge variant="secondary" className="border border-primary/25 bg-secondary text-primary">
            Pending
          </Badge>
        )
      case "approved":
        return (
          <Badge variant="secondary" className="bg-green-100 text-green-800">
            Approved
          </Badge>
        )
      case "rejected":
        return (
          <Badge variant="secondary" className="bg-red-100 text-red-800">
            Rejected
          </Badge>
        )
      default:
        return null
    }
  }

  return (
    <div className="min-h-screen bg-background">

      <div className="container mx-auto px-4 py-8">
        {/* Dashboard Header */}
        <div className="mb-8">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-3xl font-bold text-foreground mb-2">Badge Management Dashboard</h2>
              <p className="text-muted-foreground">Review and approve student badge requests</p>
            </div>
            <div className="flex gap-3">
              <Link href="/university-admin/transcript">
                <Button size="lg" className="bg-primary hover:bg-primary/90">
                  <Users className="mr-2 h-5 w-5" />
                  Manage Students
                </Button>
              </Link>
              <Link href="/university-admin/academics">
                <Button size="lg" variant="outline">
                  <BookOpen className="mr-2 h-5 w-5" />
                  Campuses &amp; Courses
                </Button>
              </Link>
            </div>
          </div>
        </div>

        {/* Statistics Cards */}
        <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
          <Card className="border-border">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-medium text-muted-foreground flex items-center">
                <Clock className="h-4 w-4 mr-2" />
                Pending Requests
              </CardTitle>
              <div className="text-2xl font-bold text-foreground">{stats.pendingRequests}</div>
            </CardHeader>
          </Card>

          <Card className="border-border">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-medium text-muted-foreground flex items-center">
                <Award className="h-4 w-4 mr-2" />
                Approved Badges
              </CardTitle>
              <div className="text-2xl font-bold text-foreground">{stats.approvedBadges}</div>
            </CardHeader>
          </Card>

          <Card className="border-border">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-medium text-muted-foreground flex items-center">
                <Users className="h-4 w-4 mr-2" />
                Active Students
              </CardTitle>
              <div className="text-2xl font-bold text-foreground">{stats.activeStudents}</div>
            </CardHeader>
          </Card>

          <Card className="border-border">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-medium text-muted-foreground flex items-center">
                <XCircle className="h-4 w-4 mr-2" />
                Total Requests
              </CardTitle>
              <div className="text-2xl font-bold text-foreground">{stats.totalRequests}</div>
            </CardHeader>
          </Card>
        </div>


        {/* Main Content */}
        <div className="space-y-6">
            {/* Filters */}
            <Card className="border-border">
              <CardHeader>
                <CardTitle>Filter Requests</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex flex-col sm:flex-row gap-4">
                  <div className="flex-1">
                    <div className="relative">
                      <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                      <Input
                        placeholder="Search by student name, course ID, or course name..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="pl-10"
                      />
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      variant={statusFilter === "all" ? "default" : "outline"}
                      size="sm"
                      onClick={() => setStatusFilter("all")}
                    >
                      All
                    </Button>
                    <Button
                      variant={statusFilter === "pending" ? "default" : "outline"}
                      size="sm"
                      onClick={() => setStatusFilter("pending")}
                    >
                      Pending
                    </Button>
                    <Button
                      variant={statusFilter === "approved" ? "default" : "outline"}
                      size="sm"
                      onClick={() => setStatusFilter("approved")}
                    >
                      Approved
                    </Button>
                    <Button
                      variant={statusFilter === "rejected" ? "default" : "outline"}
                      size="sm"
                      onClick={() => setStatusFilter("rejected")}
                    >
                      Rejected
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Requests List */}
            <Card className="border-border">
              <CardHeader>
                <CardTitle>Badge Requests Queue</CardTitle>
                <CardDescription>
                  Review and process student badge requests ({filteredRequests.length} results). Includes requests stored locally and requests sent on chain from mC Wallet.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {queueNotices.length > 0 && (
                  <div role="status" className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                    {queueNotices.map((notice, i) => (
                      <div key={i} className="flex items-start gap-2">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                        <span>{notice}</span>
                      </div>
                    ))}
                  </div>
                )}
                <div className="space-y-4">
                  {filteredRequests.map((request) => (
                    <div key={request.id} className="border border-border rounded-lg p-4">
                      <div className="flex items-start justify-between">
                        <div className="space-y-2">
                          <div className="flex items-center space-x-2">
                            <h4 className="font-semibold">{request.courseName}</h4>
                            <Badge variant={request.status === 'pending' ? 'secondary' : request.status === 'approved' ? 'default' : 'destructive'}>
                              {request.status}
                            </Badge>
                            <Badge variant="outline" className="text-xs" data-testid="queue-source">
                              {request.source === 'chain' ? 'On-chain' : request.source === 'both' ? 'Local + on-chain' : 'Local'}
                            </Badge>
                            {isApprovedLocallyOnly(request) && (
                              <Badge variant="outline" className="text-xs border-amber-400 text-amber-800" data-testid="queue-not-on-chain">
                                Not yet approved on chain
                              </Badge>
                            )}
                          </div>
                          <div className="text-sm text-muted-foreground space-y-1">
                            <div className="flex items-center space-x-4">
                              <span>Course: {request.courseName || 'N/A'}</span>
                              <span>Request Date: {request.requestDate ? new Date(request.requestDate).toLocaleDateString() : 'N/A'}</span>
                            </div>
                            {request.blockchainHash && (
                              <div className="flex items-center space-x-2 text-green-600">
                                <CheckCircle className="h-3 w-3" />
                                <span className="font-mono text-xs">Badge Hash: {request.blockchainHash.substring(0, 16)}...</span>
                              </div>
                            )}
                            {request.onChainHash && (
                              <div className="flex flex-wrap items-center gap-x-2 text-xs">
                                <Link2 className="h-3 w-3" />
                                <span className="text-muted-foreground">Request hash:</span>
                                <span className="font-mono break-all">{request.onChainHash}</span>
                                {request.onChainRound ? <span className="text-muted-foreground">round {request.onChainRound}</span> : null}
                                {request.onChainTxId ? (
                                  <a
                                    className="text-primary underline"
                                    href={`https://lora.algokit.io/testnet/transaction/${request.onChainTxId}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                  >
                                    txn
                                  </a>
                                ) : null}
                              </div>
                            )}
                            <div className="flex items-center space-x-2">
                              <span className="text-xs text-muted-foreground">Wallet:</span>
                              <span className="font-mono text-xs">{request.walletAddress || request.studentHash || 'N/A'}</span>
                            </div>
                            {request.approvalDate && (
                              <div className="text-xs text-green-600">
                                Approved: {new Date(request.approvalDate).toLocaleDateString()} by {request.adminWallet?.substring(0, 8)}...
                              </div>
                            )}
                          </div>
                        </div>
                        {request.status === 'pending' && (
                          <div className="flex flex-col items-end gap-2">
                            <Button 
                              onClick={() => handleApproveBadge(request)}
                              disabled={isLoading || !adminSession.authenticated}
                              className="min-w-[120px]"
                            >
                              {isLoading ? "Approving..." : "Approve Badge"}
                            </Button>
                            {adminSession.authenticated && (
                              <span className="text-xs text-muted-foreground">
                                {adminSession.email} ({adminSession.isSuperAdmin ? 'Super Admin' : 'University Admin'})
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}

                  {filteredRequests.length === 0 && (
                    <div className="text-center py-8 text-muted-foreground">
                      <Award className="h-12 w-12 mx-auto mb-4 opacity-50" />
                      <p>No badge requests found matching your criteria.</p>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
        </div>
      </div>
    </div>
  )
}
