/**
 * metaCAMPUS badge request queue: decode on-chain badge requests and merge
 * them with the local storage.json requests.
 *
 * Pure module (no network, no algosdk, no Node built-ins) so it runs in the
 * browser, in server routes, and in scripts/badges/check-chain-queue.mjs.
 *
 * On-chain layout (badge app, TEAL v6 in docs/BADGE_CONTRACT_DEPLOYMENT.md,
 * same bytes as the deployed TestNet program). Every key is a literal ASCII
 * prefix concatenated with app arg 1, the request hash. mC Wallet sends that
 * hash as ASCII hex text (48 characters today), not raw bytes.
 *
 *   create_badge_request <hash>   (any sender)
 *     "badge_request" + hash  -> bytes  = hash
 *     "timestamp"     + hash  -> uint   = LatestTimestamp (unix seconds)
 *     "total_requests"        -> uint   += 1
 *   approve_badge_request <hash>  (sender must be the app creator)
 *     "approved"      + hash  -> bytes  = "approved"
 *     "approved_at"   + hash  -> uint   = LatestTimestamp
 *   create_meta_badge <id>        (sender must be the app creator)
 *     "badge_data"    + id    -> bytes  = id
 *     "timestamp"     + id    -> uint
 *
 * The request sender is not in global state; it comes from the indexer
 * (the application call whose arg 0 is "create_badge_request" and arg 1 is
 * the hash).
 */

export const KEY_BADGE_REQUEST = "badge_request"
export const KEY_TIMESTAMP = "timestamp"
export const KEY_APPROVED = "approved"
export const KEY_APPROVED_AT = "approved_at"
export const METHOD_CREATE_BADGE_REQUEST = "create_badge_request"
export const METHOD_APPROVE_BADGE_REQUEST = "approve_badge_request"

/** Local record id used when an approve creates the record for a chain-only request. */
export const CHAIN_RECORD_ID_PREFIX = "chain-"

export type QueueSource = "local" | "chain" | "both"

/** algod global state entry (GET /v2/applications/{id} -> params["global-state"]). */
export interface TealKeyValue {
  key: string // base64
  value: { type: number; bytes?: string; uint?: number | bigint }
}

/** The subset of an indexer transaction this module reads. */
export interface IndexerTxn {
  id: string
  sender: string
  "confirmed-round"?: number
  "round-time"?: number
  "tx-type"?: string
  "application-transaction"?: {
    "application-id"?: number
    "application-args"?: string[] // base64
    "on-completion"?: string
  }
  "inner-txns"?: IndexerTxn[]
}

export interface ChainBadgeRequest {
  hash: string
  /** Unix seconds from timestamp<hash>. */
  requestedAt?: number
  approved: boolean
  /** Unix seconds from approved_at<hash>. */
  approvedAt?: number
  sender?: string
  txId?: string
  round?: number
}

export interface QueueBadgeRequest {
  id: string
  studentHash?: string
  walletAddress?: string
  courseName?: string
  requestDate?: string
  status: "pending" | "approved" | "rejected"
  adminWallet?: string
  approvalDate?: string
  blockchainHash?: string
  /** Hash from the badge app (create_badge_request arg 1). */
  onChainHash?: string
  onChainSender?: string
  onChainTxId?: string
  onChainRound?: number
  onChainApproved?: boolean
  source: QueueSource
  [extra: string]: unknown
}

export interface ChainQueueResult {
  appId: number | null
  requests: ChainBadgeRequest[]
  notices: string[]
}

// ---------------------------------------------------------------------------
// Byte helpers (browser + Node, no Buffer)

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"

export function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/[^A-Za-z0-9+/]/g, "")
  const out: number[] = []
  let buffer = 0
  let bits = 0
  for (const ch of clean) {
    buffer = (buffer << 6) | B64.indexOf(ch)
    bits += 6
    if (bits >= 8) {
      bits -= 8
      out.push((buffer >> bits) & 0xff)
    }
  }
  return new Uint8Array(out)
}

export function bytesToBase64(bytes: Uint8Array): string {
  let out = ""
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0)
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63]
    out += i + 1 < bytes.length ? B64[(n >> 6) & 63] : "="
    out += i + 2 < bytes.length ? B64[n & 63] : "="
  }
  return out
}

/** Latin-1 style byte -> char mapping, so non-UTF-8 bytes still round-trip. */
function bytesToText(bytes: Uint8Array): string {
  let s = ""
  for (const b of bytes) s += String.fromCharCode(b)
  return s
}

export function textToBytes(text: string): Uint8Array {
  return new TextEncoder().encode(text)
}

/** A request hash we can safely show and pass back as an app arg. */
export function isPrintableHash(hash: string): boolean {
  return /^[\x21-\x7e]{1,51}$/.test(hash)
}

// ---------------------------------------------------------------------------
// Decoding

/** Decode algod global state into chain requests keyed by hash. */
export function decodeBadgeGlobalState(globalState: TealKeyValue[] | undefined | null): Map<string, ChainBadgeRequest> {
  const bytesByKey = new Map<string, string>()
  const uintByKey = new Map<string, number>()
  for (const kv of globalState ?? []) {
    if (!kv || typeof kv.key !== "string" || !kv.value) continue
    const key = bytesToText(base64ToBytes(kv.key))
    if (kv.value.type === 1) {
      bytesByKey.set(key, bytesToText(base64ToBytes(kv.value.bytes ?? "")))
    } else if (kv.value.type === 2) {
      uintByKey.set(key, Number(kv.value.uint ?? 0))
    }
  }

  const out = new Map<string, ChainBadgeRequest>()
  for (const [key, value] of bytesByKey) {
    if (!key.startsWith(KEY_BADGE_REQUEST)) continue
    const hash = key.slice(KEY_BADGE_REQUEST.length)
    // The contract stores the hash as the value too; skip anything malformed.
    if (!hash || value !== hash || !isPrintableHash(hash)) continue
    const approvedFlag = bytesByKey.get(KEY_APPROVED + hash)
    out.set(hash, {
      hash,
      requestedAt: uintByKey.get(KEY_TIMESTAMP + hash),
      approved: approvedFlag === KEY_APPROVED,
      approvedAt: uintByKey.get(KEY_APPROVED_AT + hash),
    })
  }
  return out
}

function flattenTxns(txns: IndexerTxn[]): IndexerTxn[] {
  const out: IndexerTxn[] = []
  const walk = (list: IndexerTxn[] | undefined, parent?: IndexerTxn) => {
    for (const t of list ?? []) {
      // Inner txns have no id of their own on the indexer; keep the parent's.
      out.push(parent && !t.id ? { ...t, id: parent.id, "confirmed-round": parent["confirmed-round"], "round-time": parent["round-time"] } : t)
      walk(t["inner-txns"], parent ?? t)
    }
  }
  walk(txns)
  return out
}

export interface RequestTxnInfo {
  sender: string
  txId: string
  round?: number
  roundTime?: number
}

/**
 * Find the create_badge_request call for each hash. When the same hash was
 * submitted more than once, the earliest confirmed call wins (that is the one
 * that set badge_request<hash>; later calls only refresh timestamp<hash>).
 */
export function decodeRequestTxns(txns: IndexerTxn[] | undefined | null, appId: number): Map<string, RequestTxnInfo> {
  const out = new Map<string, RequestTxnInfo>()
  for (const t of flattenTxns(txns ?? [])) {
    const app = t["application-transaction"]
    if (!app || Number(app["application-id"]) !== appId) continue
    if (app["on-completion"] && app["on-completion"] !== "noop") continue
    const args = app["application-args"] ?? []
    if (args.length !== 2) continue
    if (bytesToText(base64ToBytes(args[0])) !== METHOD_CREATE_BADGE_REQUEST) continue
    const hash = bytesToText(base64ToBytes(args[1]))
    const info: RequestTxnInfo = {
      sender: t.sender,
      txId: t.id,
      round: t["confirmed-round"],
      roundTime: t["round-time"],
    }
    const prev = out.get(hash)
    if (!prev || (info.round ?? Infinity) < (prev.round ?? Infinity)) out.set(hash, info)
  }
  return out
}

/** Global state is the source of truth for which requests exist; the indexer fills sender/round/txid. */
export function buildChainRequests(
  globalState: TealKeyValue[] | undefined | null,
  txns: IndexerTxn[] | undefined | null,
  appId: number,
): ChainBadgeRequest[] {
  const fromState = decodeBadgeGlobalState(globalState)
  const fromTxns = decodeRequestTxns(txns, appId)
  const out: ChainBadgeRequest[] = []
  for (const req of fromState.values()) {
    const tx = fromTxns.get(req.hash)
    out.push({
      ...req,
      requestedAt: req.requestedAt ?? tx?.roundTime,
      sender: tx?.sender,
      txId: tx?.txId,
      round: tx?.round,
    })
  }
  // Oldest first, matching the local queue's append order.
  out.sort((a, b) => (a.requestedAt ?? 0) - (b.requestedAt ?? 0) || a.hash.localeCompare(b.hash))
  return out
}

// ---------------------------------------------------------------------------
// Merge

/** The chain hash a local record refers to, if any. */
export function localChainHash(local: Record<string, any>): string | undefined {
  const candidates = [local?.onChainHash, local?.requestHash]
  for (const c of candidates) if (typeof c === "string" && c) return c
  if (typeof local?.id === "string" && local.id.startsWith(CHAIN_RECORD_ID_PREFIX)) {
    return local.id.slice(CHAIN_RECORD_ID_PREFIX.length)
  }
  return undefined
}

function isoFromUnix(seconds?: number): string | undefined {
  return typeof seconds === "number" && seconds > 0 ? new Date(seconds * 1000).toISOString() : undefined
}

export const CHAIN_ONLY_COURSE_LABEL = "On-chain badge request"

/** A queue entry for a chain request that has no local record yet. */
export function chainOnlyEntry(chain: ChainBadgeRequest): QueueBadgeRequest {
  return {
    id: CHAIN_RECORD_ID_PREFIX + chain.hash,
    studentHash: chain.sender,
    walletAddress: chain.sender,
    courseName: CHAIN_ONLY_COURSE_LABEL,
    requestDate: isoFromUnix(chain.requestedAt),
    status: chain.approved ? "approved" : "pending",
    approvalDate: chain.approved ? isoFromUnix(chain.approvedAt) : undefined,
    onChainHash: chain.hash,
    onChainSender: chain.sender,
    onChainTxId: chain.txId,
    onChainRound: chain.round,
    onChainApproved: chain.approved,
    source: "chain",
  }
}

/**
 * Merge local storage requests with chain requests, deduped by hash.
 * - A local record matches a chain request when its onChainHash / requestHash,
 *   its "chain-<hash>" id, or its plain id equals the hash.
 * - Local fields win; chain fills sender / date gaps and the on-chain fields.
 * - Status is approved when either side says approved; otherwise the local
 *   status (pending / rejected) or pending for chain-only entries.
 * Order: local records in their stored order, then chain-only requests oldest first.
 */
export function mergeBadgeQueue(localRequests: any[] | undefined | null, chainRequests: ChainBadgeRequest[] | undefined | null): QueueBadgeRequest[] {
  const chainByHash = new Map<string, ChainBadgeRequest>()
  for (const c of chainRequests ?? []) if (c?.hash && !chainByHash.has(c.hash)) chainByHash.set(c.hash, c)
  const used = new Set<string>()
  const seenLocal = new Set<string>()
  const out: QueueBadgeRequest[] = []

  for (const local of localRequests ?? []) {
    if (!local || typeof local !== "object") continue
    const hash = localChainHash(local) ?? (chainByHash.has(local.id) ? local.id : undefined)
    // Two local records for one hash: keep the first, skip the duplicate.
    const dedupeKey = hash ? `h:${hash}` : `id:${local.id}`
    if (seenLocal.has(dedupeKey)) continue
    seenLocal.add(dedupeKey)

    const chain = hash ? chainByHash.get(hash) : undefined
    if (!chain) {
      out.push({ ...local, status: local.status ?? "pending", source: "local", onChainHash: hash ?? local.onChainHash })
      continue
    }
    used.add(chain.hash)
    const approved = local.status === "approved" || chain.approved
    out.push({
      ...local,
      studentHash: local.studentHash || chain.sender,
      walletAddress: local.walletAddress || chain.sender,
      requestDate: local.requestDate || isoFromUnix(chain.requestedAt),
      approvalDate: local.approvalDate || (approved ? isoFromUnix(chain.approvedAt) : undefined),
      status: approved ? "approved" : local.status ?? "pending",
      onChainHash: chain.hash,
      onChainSender: chain.sender,
      onChainTxId: chain.txId,
      onChainRound: chain.round,
      onChainApproved: chain.approved,
      source: "both",
    })
  }

  for (const chain of chainByHash.values()) {
    if (!used.has(chain.hash)) out.push(chainOnlyEntry(chain))
  }
  return out
}

/**
 * True when a row is approved in local storage but the badge contract has no
 * approved<hash> for it yet. Badge Manager Approve does not sign or send, so
 * today every local approval of an on-chain request is in this state.
 */
export function isApprovedLocallyOnly(row: Pick<QueueBadgeRequest, "status" | "source" | "onChainApproved"> | null | undefined): boolean {
  if (!row || row.status !== "approved") return false
  if (row.source !== "chain" && row.source !== "both") return false
  return row.onChainApproved !== true
}

/**
 * App args for approve_badge_request. Arg 1 must be the same bytes the
 * request was created with, so approved<hash> lines up with badge_request<hash>:
 * the chain hash for chain requests, the local id otherwise (unchanged).
 */
export function approveBadgeRequestArgs(requestRef: string): Uint8Array[] {
  return [textToBytes(METHOD_APPROVE_BADGE_REQUEST), textToBytes(requestRef)]
}
