"use client"

import React, { createContext, useContext, useState, useEffect, ReactNode, useCallback } from 'react'
import { PeraWalletConnect } from '@perawallet/connect'
import { algorandClient } from '@/lib/algorand-client'
import { toast } from '@/hooks/use-toast'
import { MC_WALLET_SESSION_STORAGE_KEY } from '@/lib/mc-wallet-config'
import { McWalletSignInDialog } from '@/components/mc-wallet-sign-in-dialog'

/**
 * Wallet / identity context.
 *
 * Students sign in with the mC Wallet iOS app (Falcon-1024, QR or deep link;
 * see lib/mc-wallet-auth.ts). That proves the address but gives the browser no
 * way to sign transactions, so Pera Wallet stays available ONLY for the pages
 * that still sign in the browser: university signup (opt-in) and super admin
 * (assignUniversityRole). Those pages call `connectPeraWallet`.
 */
export type WalletProvider = 'mc-wallet' | 'pera'

interface WalletContextType {
  isConnected: boolean
  isConnecting: boolean
  /** True until the saved mC Wallet / Pera session has been checked on load. */
  isRestoring: boolean
  accountAddress: string | null
  walletProvider: WalletProvider | null
  /** Bearer token from mC Wallet sign-in (lib/server-auth accepts it). */
  sessionToken: string | null
  userRole: number | null // 0 = student, 1 = university
  /** Student default: opens the mC Wallet sign-in dialog. */
  connectWallet: () => Promise<void>
  /** Pera Wallet, kept only for pages that sign transactions in the browser. */
  connectPeraWallet: () => Promise<void>
  completeMcWalletSignIn: (address: string, token: string, expiresInSec: number) => void
  isMcWalletDialogOpen: boolean
  setMcWalletDialogOpen: (open: boolean) => void
  disconnectWallet: () => Promise<void>
  optInToContract: () => Promise<void>
  checkUserRole: (address: string) => Promise<number>
  refreshRole: () => Promise<void>
  isStudent: () => boolean
  isUniversity: () => boolean
  isSuperAdmin: () => boolean
  signTransactions: (txns: any[]) => Promise<Uint8Array[]>
}

const WalletContext = createContext<WalletContextType | undefined>(undefined)

interface WalletProviderProps {
  children: ReactNode
}

type StoredMcWalletSession = { address: string; token: string; exp: number }

function readMcWalletSession(): StoredMcWalletSession | null {
  try {
    const raw = localStorage.getItem(MC_WALLET_SESSION_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as StoredMcWalletSession
    if (!parsed.address || !parsed.token || !parsed.exp || parsed.exp <= Date.now()) {
      localStorage.removeItem(MC_WALLET_SESSION_STORAGE_KEY)
      return null
    }
    return parsed
  } catch {
    return null
  }
}

const PERA_ONLY_MESSAGE =
  "This step signs a transaction in the browser. Students signed in with mC Wallet sign transactions in the app; university and super admin actions still use Pera Wallet for now."

export function WalletProvider({ children }: WalletProviderProps) {
  const [peraWallet, setPeraWallet] = useState<PeraWalletConnect | null>(null)
  const [accountAddress, setAccountAddress] = useState<string | null>(null)
  const [walletProvider, setWalletProvider] = useState<WalletProvider | null>(null)
  const [sessionToken, setSessionToken] = useState<string | null>(null)
  const [userRole, setUserRole] = useState<number | null>(null)
  const [isConnecting, setIsConnecting] = useState(false)
  const [isInitialized, setIsInitialized] = useState(false)
  const [isMcWalletDialogOpen, setMcWalletDialogOpen] = useState(false)

  const isConnected = !!accountAddress

  // Check user role from smart contract
  const checkUserRole = useCallback(async (address: string): Promise<number> => {
    try {
      const role = await algorandClient.getUserRole(address)
      if (role === -1) {
        // Not opted in: new users are students.
        setUserRole(0)
        localStorage.setItem("metacampus_user_role", "0")
        return 0
      }
      setUserRole(role)
      localStorage.setItem("metacampus_user_role", role.toString())
      return role
    } catch (error) {
      console.error("❌ Error checking user role:", error)
      setUserRole(0)
      localStorage.setItem("metacampus_user_role", "0")
      return 0
    }
  }, [])

  /** Use the cached role right away, then confirm it against the contract in the background. */
  const adoptAddress = useCallback((address: string) => {
    setAccountAddress(address)
    localStorage.setItem("metacampus_wallet_address", address)
    const savedRole = localStorage.getItem("metacampus_user_role")
    setUserRole(savedRole !== null ? parseInt(savedRole) : 0)
    algorandClient.getUserRole(address).then(currentRole => {
      const role = currentRole === -1 ? 0 : currentRole
      setUserRole(role)
      localStorage.setItem("metacampus_user_role", role.toString())
    }).catch(roleError => {
      console.warn("Could not verify role from contract:", roleError)
    })
  }, [])

  // Restore an mC Wallet session first, then a Pera session - only once
  useEffect(() => {
    if (isInitialized) return

    const init = async () => {
      try {
        const peraWalletInstance = new PeraWalletConnect({ shouldShowSignTxnToast: false })
        setPeraWallet(peraWalletInstance)

        const mc = readMcWalletSession()
        if (mc) {
          setWalletProvider('mc-wallet')
          setSessionToken(mc.token)
          adoptAddress(mc.address)
          console.log("✅ Restored mC Wallet session")
          return
        }

        try {
          const accounts = await peraWalletInstance.reconnectSession()
          if (accounts.length > 0) {
            setWalletProvider('pera')
            adoptAddress(accounts[0])
            console.log("✅ Restored Pera Wallet session (admin transaction signing)")
          }
        } catch {
          localStorage.removeItem("metacampus_wallet_address")
          localStorage.removeItem("metacampus_user_role")
        }
      } catch (error) {
        console.error("❌ Error initializing wallet session:", error)
      } finally {
        setIsInitialized(true)
      }
    }

    init()
  }, [isInitialized, adoptAddress])

  // Student default: sign in with mC Wallet (QR / deep link).
  const connectWallet = useCallback(async () => {
    if (isConnected && accountAddress) {
      toast({ title: "Already Signed In", description: "You are already signed in." })
      return
    }
    setMcWalletDialogOpen(true)
  }, [isConnected, accountAddress])

  const completeMcWalletSignIn = useCallback((address: string, token: string, expiresInSec: number) => {
    const exp = Date.now() + expiresInSec * 1000
    localStorage.setItem(MC_WALLET_SESSION_STORAGE_KEY, JSON.stringify({ address, token, exp }))
    setWalletProvider('mc-wallet')
    setSessionToken(token)
    adoptAddress(address)
    setMcWalletDialogOpen(false)
    toast({ title: "Signed in with mC Wallet", description: "Your Falcon-1024 signature was verified." })
  }, [adoptAddress])

  // Pera Wallet: only for pages that still sign transactions in the browser.
  const connectPeraWallet = async () => {
    if (!peraWallet) {
      toast({
        title: "Connection Error",
        description: "Wallet connection is not ready. Please refresh the page.",
        variant: "destructive",
      })
      return
    }
    if (isConnected && accountAddress) {
      toast({ title: "Already Connected", description: "Disconnect first to switch wallets." })
      return
    }

    try {
      setIsConnecting(true)
      setMcWalletDialogOpen(false)
      const accounts = await peraWallet.connect()
      if (accounts.length > 0) {
        const address = accounts[0]
        setWalletProvider('pera')
        setAccountAddress(address)
        localStorage.setItem("metacampus_wallet_address", address)
        toast({ title: "Connected Successfully", description: "Pera Wallet is connected for transaction signing." })
        try {
          const isOptedIn = await algorandClient.isOptedIn(address)
          if (!isOptedIn) {
            console.log("🔄 User not opted in")
            // Don't auto opt-in, let user do it manually
            toast({
              title: "Action Required",
              description: "Please opt-in to the metaCAMPUS smart contract to continue.",
              variant: "default",
            })
          } else {
            await checkUserRole(address)
          }
        } catch (error) {
          console.warn("Could not check opt-in status (node may be offline):", error)
          setUserRole(0)
          localStorage.setItem("metacampus_user_role", "0")
        }
      }
    } catch (error) {
      console.error("❌ Error during Pera connection:", error)
      let errorMessage = "Failed to connect wallet. Please try again."
      if (error instanceof Error) {
        if (error.message.includes('User rejected')) errorMessage = "Connection was cancelled. Please try again when ready."
        else if (error.message.includes('No wallet')) errorMessage = "No compatible wallet app found. Please install one and try again."
      }
      toast({ title: "Connection Failed", description: errorMessage, variant: "destructive" })
    } finally {
      setIsConnecting(false)
    }
  }

  const disconnectWallet = async () => {
    try {
      if (walletProvider === 'pera' && peraWallet) {
        await peraWallet.disconnect()
      }
      localStorage.removeItem(MC_WALLET_SESSION_STORAGE_KEY)
      localStorage.removeItem("metacampus_wallet_address")
      localStorage.removeItem("metacampus_user_role")
      setAccountAddress(null)
      setUserRole(null)
      setSessionToken(null)
      setWalletProvider(null)
      toast({ title: "Signed Out", description: "You have been signed out of metaCAMPUS." })
      setTimeout(() => {
        if (typeof window !== 'undefined') window.location.href = '/'
      }, 500)
    } catch (error) {
      console.error("❌ Error during wallet disconnect:", error)
      toast({ title: "Disconnect Failed", description: "Failed to disconnect wallet. Please try again.", variant: "destructive" })
    }
  }

  // Opt into smart contract (Pera only: the browser signs the transaction)
  const optInToContract = async () => {
    const currentAddress = accountAddress || localStorage.getItem("metacampus_wallet_address")

    if (walletProvider !== 'pera' || !peraWallet || !currentAddress) {
      toast({
        title: "Opt-in Needs Pera Wallet",
        description: walletProvider === 'mc-wallet' ? PERA_ONLY_MESSAGE : "Please connect Pera Wallet first.",
        variant: "destructive",
      })
      return
    }

    try {
      const isOptedIn = await algorandClient.isOptedIn(currentAddress)
      if (isOptedIn) {
        toast({ title: "Already Opted In", description: "You are already opted into the smart contract." })
        return
      }
      const optInTxn = await algorandClient.optInToApp(currentAddress)
      // Pera Wallet expects transactions in format: [[{ txn }]]
      const signedTxnArray = await peraWallet.signTransaction([[{ txn: optInTxn }]])
      const { txId } = await algorandClient.submitAndWait(signedTxnArray[0])
      toast({ title: "Opt-in Successful", description: `Transaction confirmed: ${txId.substring(0, 8)}...` })
      await checkUserRole(currentAddress)
    } catch (error) {
      console.error("❌ Error during opt-in:", error)
      let errorMessage = "Failed to opt into smart contract."
      if (error instanceof Error) {
        if (error.message.includes('has already opted in')) {
          toast({ title: "Already Opted In", description: "You are already opted into the smart contract." })
          setUserRole(0)
          localStorage.setItem("metacampus_user_role", "0")
          setTimeout(async () => { await checkUserRole(currentAddress) }, 2000)
          return
        }
        if (error.message.includes('User rejected')) errorMessage = "Transaction was cancelled."
        else if (error.message.includes('insufficient funds')) errorMessage = "Insufficient ALGO balance. Please add funds to your wallet."
        else if (error.message.includes('connect to the server') || error.message.includes('Load failed')) {
          errorMessage = "Cannot connect to Algorand node. Please check your network connection."
        }
      }
      toast({ title: "Opt-in Failed", description: errorMessage, variant: "destructive" })
    }
  }

  const refreshRole = async () => {
    if (!accountAddress) return
    try {
      const previousRole = userRole
      const role = await checkUserRole(accountAddress)
      if (previousRole !== null && previousRole !== role) {
        const roleLabels: Record<number, string> = { 0: "Student", 1: "University Administrator" }
        toast({ title: "Role Updated", description: `Your role has been updated to ${roleLabels[role] || 'Unknown'}.` })
      }
    } catch (error) {
      console.error("❌ Error refreshing role:", error)
    }
  }

  const isStudent = (): boolean => userRole === 0
  const isUniversity = (): boolean => userRole === 1
  const isSuperAdmin = (): boolean => {
    if (!accountAddress) return false
    return process.env.NEXT_PUBLIC_SUPER_ADMIN_WALLET === accountAddress
  }

  // Sign transactions in the browser (Pera only)
  const signTransactions = async (txns: any[]): Promise<Uint8Array[]> => {
    if (walletProvider !== 'pera' || !peraWallet) throw new Error(PERA_ONLY_MESSAGE)
    if (!isConnected) throw new Error('Wallet not connected')
    const txnsToSign = txns.map(txn => [{ txn }])
    return await peraWallet.signTransaction(txnsToSign)
  }

  return (
    <WalletContext.Provider
      value={{
        isConnected,
        isConnecting,
        isRestoring: !isInitialized,
        accountAddress,
        walletProvider,
        sessionToken,
        userRole,
        connectWallet,
        connectPeraWallet,
        completeMcWalletSignIn,
        isMcWalletDialogOpen,
        setMcWalletDialogOpen,
        disconnectWallet,
        optInToContract,
        checkUserRole,
        refreshRole,
        isStudent,
        isUniversity,
        isSuperAdmin,
        signTransactions,
      }}
    >
      {children}
      <McWalletSignInDialog />
    </WalletContext.Provider>
  )
}

export function useWallet() {
  const context = useContext(WalletContext)
  if (context === undefined) {
    throw new Error('useWallet must be used within a WalletProvider')
  }
  return context
}
