/**
 * Server-only: mC Wallet (Falcon-1024) sign-in for the Student Portal.
 *
 * Flow
 *  1. Browser POSTs /api/auth/mc-wallet/session. The server creates a one-time
 *     session { sid, nonce } bound to the portal origin and returns a deep link
 *     mcwallet://auth?v=1&sid=…&nonce=…&callback=<origin>/api/auth/mc-wallet/callback
 *     plus a private pollToken (never in the QR).
 *  2. mC Wallet (iOS) rebuilds the exact message below from the deep link,
 *     signs it with its Falcon-1024 key, and POSTs
 *     { v, sid, nonce, address, publicKey, salt, signature } to the callback.
 *  3. The server checks the address is SHA-512/256("PQA" ‖ "f1" ‖ salt ‖ pk)
 *     (native Falcon account), verifies the compressed deterministic Falcon-1024
 *     signature, and marks the session verified.
 *  4. The browser polls GET /api/auth/mc-wallet/session?sid=…&poll=… and gets
 *     an HMAC Bearer token (same format lib/server-auth.ts accepts) exactly once.
 *
 * Storage is an in-memory Map on globalThis: fine for `next dev` / `next start`
 * on one machine, NOT for multi-instance serverless. Swap for Redis/SQLite there.
 */
import os from "os"
import { createHash, createHmac, randomBytes, timingSafeEqual } from "crypto"
import algosdk from "algosdk"
import { verifyCompressed } from "falcon-1024"

export const MC_WALLET_PROTOCOL_VERSION = "1"
export const MC_WALLET_SESSION_TTL_MS = 5 * 60 * 1000
export const FALCON_PUBLIC_KEY_SIZE = 1793
export const FALCON_SIGNATURE_MAX_SIZE = 1423
const SESSION_TOKEN_TTL_SEC = parseInt(process.env.AUTH_SESSION_TTL_SEC || "3600", 10)

export type McWalletSessionStatus = "pending" | "verified"

export interface McWalletSession {
  sid: string
  nonce: string
  pollToken: string
  origin: string
  createdAt: number
  expiresAt: number
  status: McWalletSessionStatus
  address?: string
}

type Store = Map<string, McWalletSession>
const globalStore = globalThis as unknown as { __mcWalletSessions?: Store }
function store(): Store {
  if (!globalStore.__mcWalletSessions) globalStore.__mcWalletSessions = new Map()
  return globalStore.__mcWalletSessions
}

function prune(now = Date.now()) {
  for (const [sid, s] of store()) {
    // Keep verified sessions a little past expiry so the browser can still collect its token.
    if (now > s.expiresAt + (s.status === "verified" ? 60_000 : 0)) store().delete(sid)
  }
}

/** Normalised origin (scheme://host[:port]); matches what mC Wallet derives from the callback URL. */
export function normalizeOrigin(raw: string): string {
  return new URL(raw).origin
}

/** The exact UTF-8 text mC Wallet signs. Must stay byte-identical to PortalSignIn.swift. */
export function buildSignInMessage(origin: string, sid: string, nonce: string): string {
  return [
    `metaCAMPUS mC Wallet sign-in v${MC_WALLET_PROTOCOL_VERSION}`,
    `origin: ${origin}`,
    `session: ${sid}`,
    `nonce: ${nonce}`,
  ].join("\n")
}

export class ServerMisconfiguredError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ServerMisconfiguredError"
  }
}

const SKIPPED_INTERFACE_RE =
  /^(lo\d*|docker\d*|br-[0-9a-f]+|veth[0-9a-f]+|virbr\d*|vboxnet\d*|vmnet\d*|tun\d*|tap\d*|wg\d*|tailscale\d*|utun\d*)$/i

function isPrivateLanIpv4(addr: string): boolean {
  if (addr.startsWith("192.168.") || addr.startsWith("10.")) return true
  const parts = addr.split(".").map(Number)
  return parts.length === 4 && parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31
}

export function findFirstLanIpv4(): string | null {
  const nets = os.networkInterfaces()
  const candidates: string[] = []

  for (const [name, addrs] of Object.entries(nets)) {
    if (!addrs || SKIPPED_INTERFACE_RE.test(name)) continue
    for (const entry of addrs) {
      const family = typeof entry.family === "string" ? entry.family : entry.family === 4 ? "IPv4" : ""
      if (family !== "IPv4") continue
      if (entry.internal) continue
      if (entry.address.startsWith("169.254.")) continue
      candidates.push(entry.address)
    }
  }

  if (candidates.length === 0) return null
  return candidates.find(isPrivateLanIpv4) ?? candidates[0]
}

/**
 * Resolves the reachable callback base URL (scheme://host[:port]) embedded in the mC Wallet QR deep link.
 * - Uses MC_WALLET_CALLBACK_BASE_URL (or legacy NEXT_PUBLIC_PORTAL_URL) when set.
 * - In development/test when unset, falls back to the host's first non-internal LAN IPv4 + Next.js port
 *   (process.env.PORT || 3000). This must be the Next.js app, not the admin Google auth proxy (AUTH_PORT / 3001).
 * - In production, requires MC_WALLET_CALLBACK_BASE_URL and never falls back to localhost.
 */
export function resolveCallbackBaseUrl(): string {
  const configured =
    process.env.MC_WALLET_CALLBACK_BASE_URL?.trim() ||
    process.env.NEXT_PUBLIC_PORTAL_URL?.trim()

  if (configured) {
    return normalizeOrigin(configured)
  }

  if (process.env.NODE_ENV === "production") {
    throw new ServerMisconfiguredError("MC_WALLET_CALLBACK_BASE_URL is not set")
  }

  const lanIp = findFirstLanIpv4()
  if (!lanIp) {
    throw new ServerMisconfiguredError(
      "Could not detect a non-internal LAN IPv4 address; set MC_WALLET_CALLBACK_BASE_URL"
    )
  }

  const port = process.env.PORT?.trim() || "3000"
  return `http://${lanIp}:${port}`
}

/** Where resolveCallbackBaseUrl() got its value, for dev diagnostics. */
export function callbackBaseUrlSource(): "MC_WALLET_CALLBACK_BASE_URL" | "NEXT_PUBLIC_PORTAL_URL" | "LAN auto-detect" {
  if (process.env.MC_WALLET_CALLBACK_BASE_URL?.trim()) return "MC_WALLET_CALLBACK_BASE_URL"
  if (process.env.NEXT_PUBLIC_PORTAL_URL?.trim()) return "NEXT_PUBLIC_PORTAL_URL"
  return "LAN auto-detect"
}

/**
 * Dev-only diagnostics for QR sign-in (never logs in production, never logs
 * signatures, keys, poll tokens or session tokens). Only the first 8 chars of a sid.
 */
export function mcWalletDevLog(message: string): void {
  if (process.env.NODE_ENV === "production") return
  console.log(`[mc-wallet] ${message}`)
}

export function shortSid(sid: unknown): string {
  return typeof sid === "string" && sid ? `${sid.slice(0, 8)}…` : "(none)"
}

export function resolvePortalOrigin(_requestOrigin?: string): string {
  return resolveCallbackBaseUrl()
}

export function createSignInSession(origin: string) {
  prune()
  const now = Date.now()
  const session: McWalletSession = {
    sid: randomBytes(16).toString("hex"),
    nonce: randomBytes(24).toString("hex"),
    pollToken: randomBytes(24).toString("base64url"),
    origin,
    createdAt: now,
    expiresAt: now + MC_WALLET_SESSION_TTL_MS,
    status: "pending",
  }
  store().set(session.sid, session)
  const callback = `${origin}/api/auth/mc-wallet/callback`
  const params = new URLSearchParams({
    v: MC_WALLET_PROTOCOL_VERSION,
    sid: session.sid,
    nonce: session.nonce,
    callback,
  })
  return { session, callback, deepLink: `mcwallet://auth?${params.toString()}` }
}

export function getSession(sid: string): McWalletSession | undefined {
  prune()
  return store().get(sid)
}

export function consumeSession(sid: string) {
  store().delete(sid)
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

export function pollTokenMatches(session: McWalletSession, provided: string | null): boolean {
  return !!provided && safeEqual(session.pollToken, provided)
}

/** Algorand address of a native Falcon-1024 account: SHA-512/256("PQA" ‖ "f1" ‖ salt ‖ pk). */
export function falconAddress(publicKey: Uint8Array, salt: number): string {
  const digest = createHash("sha512-256")
    .update(Buffer.from("PQA", "utf8"))
    .update(Buffer.from("f1", "utf8"))
    .update(Buffer.from([salt]))
    .update(publicKey)
    .digest()
  return algosdk.encodeAddress(new Uint8Array(digest))
}

export function verifyFalconSignature(publicKey: Uint8Array, signature: Uint8Array, message: Uint8Array): boolean {
  try {
    return verifyCompressed(publicKey, signature, message) === true
  } catch {
    // falcon-1024 throws VerificationError on any malformed or invalid signature.
    return false
  }
}

export type CallbackBody = {
  v?: string
  sid?: string
  nonce?: string
  origin?: string
  address?: string
  publicKey?: string
  salt?: number
  signature?: string
}

export type CallbackResult =
  | { ok: true; address: string }
  | { ok: false; status: number; error: string }

function decodeBase64(value: unknown): Uint8Array | null {
  if (typeof value !== "string" || !/^[A-Za-z0-9+/_-]+={0,2}$/.test(value)) return null
  const bytes = Buffer.from(value.replace(/-/g, "+").replace(/_/g, "/"), "base64")
  return bytes.length ? new Uint8Array(bytes) : null
}

/** Validates a signed callback from mC Wallet and marks the session verified. */
export function handleCallback(body: CallbackBody): CallbackResult {
  if (body.v !== MC_WALLET_PROTOCOL_VERSION) return { ok: false, status: 400, error: "Unsupported protocol version" }
  if (!body.sid || !body.nonce) return { ok: false, status: 400, error: "sid and nonce required" }
  if (typeof body.address !== "string" || !algosdk.isValidAddress(body.address)) {
    return { ok: false, status: 400, error: "Valid Algorand address required" }
  }
  if (!Number.isInteger(body.salt) || (body.salt as number) < 0 || (body.salt as number) > 255) {
    return { ok: false, status: 400, error: "salt must be an integer 0–255" }
  }
  const publicKey = decodeBase64(body.publicKey)
  const signature = decodeBase64(body.signature)
  if (!publicKey || publicKey.length !== FALCON_PUBLIC_KEY_SIZE) {
    return { ok: false, status: 400, error: `publicKey must be ${FALCON_PUBLIC_KEY_SIZE} bytes (base64)` }
  }
  if (!signature || signature.length > FALCON_SIGNATURE_MAX_SIZE) {
    return { ok: false, status: 400, error: "signature missing or too long" }
  }

  const session = getSession(body.sid)
  if (!session || Date.now() > session.expiresAt) return { ok: false, status: 410, error: "Sign-in request expired. Scan a new QR." }
  if (session.status !== "pending") return { ok: false, status: 409, error: "Sign-in request already used" }
  if (!safeEqual(session.nonce, body.nonce)) return { ok: false, status: 401, error: "Nonce mismatch" }
  if (typeof body.origin === "string" && body.origin.trim()) {
    let providedOrigin: string
    try {
      providedOrigin = normalizeOrigin(body.origin.trim())
    } catch {
      return { ok: false, status: 400, error: "Invalid callback origin" }
    }
    if (!safeEqual(session.origin, providedOrigin)) {
      return { ok: false, status: 401, error: "Origin mismatch" }
    }
  }

  // Native Falcon accounts only: the address must be derived from this exact public key.
  if (falconAddress(publicKey, body.salt as number) !== body.address) {
    return { ok: false, status: 401, error: "Address is not the native Falcon address of this public key" }
  }

  const message = new TextEncoder().encode(buildSignInMessage(session.origin, session.sid, session.nonce))
  if (!verifyFalconSignature(publicKey, signature, message)) {
    return { ok: false, status: 401, error: "Invalid Falcon-1024 signature" }
  }

  session.status = "verified"
  session.address = body.address
  return { ok: true, address: body.address }
}

export function getSessionSecret(): string {
  const secret = process.env.AUTH_SESSION_SECRET || process.env.STORAGE_INTERNAL_KEY
  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      throw new ServerMisconfiguredError("AUTH_SESSION_SECRET is not set")
    }
    return "dev-only-insecure-secret-change-me"
  }
  return secret
}

export function assertSessionSecretConfigured(): void {
  getSessionSecret()
}

/** Same token format as app/api/auth/challenge and lib/server-auth.verifySessionToken. */
export function issueSessionToken(address: string): { token: string; expiresInSec: number } {
  const exp = Math.floor(Date.now() / 1000) + SESSION_TOKEN_TTL_SEC
  const payload = Buffer.from(JSON.stringify({ sub: address, exp, amr: "mc-wallet-falcon1024" })).toString("base64url")
  const sig = createHmac("sha256", getSessionSecret()).update(payload).digest("base64url")
  return { token: `${payload}.${sig}`, expiresInSec: SESSION_TOKEN_TTL_SEC }
}
