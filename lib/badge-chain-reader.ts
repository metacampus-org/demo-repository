/**
 * Server-side, read-only reader for badge requests on the badge app.
 *
 * Reads algod global state (which requests exist, timestamps, approved flags)
 * and the indexer (who sent each create_badge_request, round, txid). It never
 * builds, signs or sends a transaction and never writes storage.
 *
 * Fails soft: every problem becomes a notice and the caller still gets
 * whatever could be read (possibly nothing).
 */
import { resolveAlgodConfig, resolveIndexerConfig, getConfiguredNetwork } from "./algorand-network"
import { buildChainRequests, type ChainQueueResult, type IndexerTxn, type TealKeyValue } from "./badge-chain-queue"

/** Public TestNet indexer, same provider as the default algod in lib/algorand-network.ts. */
export const TESTNET_INDEXER_SERVER = "https://testnet-idx.4160.nodely.dev"

const TIMEOUT_MS = 8000
const INDEXER_PAGE_LIMIT = 1000
const INDEXER_MAX_PAGES = 10

type Endpoint = { base: string; token: string; tokenHeader: string }

function baseUrl(server: string, port: string | number): string {
  const trimmed = server.replace(/\/+$/, "")
  if (port === "" || port === undefined || port === null) return trimmed
  try {
    const u = new URL(trimmed)
    if (u.port) return trimmed
    const p = String(port)
    if ((u.protocol === "https:" && p === "443") || (u.protocol === "http:" && p === "80")) return trimmed
    u.port = p
    return u.toString().replace(/\/+$/, "")
  } catch {
    return trimmed
  }
}

export function chainEndpoints(): { algod: Endpoint; indexer: Endpoint } {
  const algodCfg = resolveAlgodConfig("testnet")
  const algod: Endpoint = {
    base: baseUrl(algodCfg.server, algodCfg.port),
    token: algodCfg.token,
    tokenHeader: "X-Algo-API-Token",
  }

  // resolveIndexerConfig() falls back to a localhost indexer when nothing is
  // set. The page's algod default is public TestNet, so pair it with the
  // public TestNet indexer unless an indexer or LocalNet is configured.
  const explicitIndexer = process.env.NEXT_PUBLIC_INDEXER_SERVER || process.env.NEXT_PUBLIC_INDEXER_URL
  const network = getConfiguredNetwork()
  let indexer: Endpoint
  if (explicitIndexer || network === "localnet") {
    const cfg = resolveIndexerConfig("legacy-client")
    indexer = { base: baseUrl(cfg.server, cfg.port), token: cfg.token, tokenHeader: "X-Indexer-API-Token" }
  } else {
    indexer = { base: TESTNET_INDEXER_SERVER, token: "", tokenHeader: "X-Indexer-API-Token" }
  }
  return { algod, indexer }
}

async function getJson(ep: Endpoint, path: string, fetchImpl: typeof fetch): Promise<any> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const headers: Record<string, string> = { Accept: "application/json" }
    if (ep.token) headers[ep.tokenHeader] = ep.token
    const res = await fetchImpl(`${ep.base}${path}`, { headers, signal: controller.signal, cache: "no-store" })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return await res.json()
  } finally {
    clearTimeout(timer)
  }
}

function describe(error: unknown): string {
  if (error instanceof Error) return error.name === "AbortError" ? "timed out" : error.message
  return String(error)
}

export async function readChainBadgeRequests(
  appId: number | null | undefined,
  options: { fetchImpl?: typeof fetch; endpoints?: { algod: Endpoint; indexer: Endpoint } } = {},
): Promise<ChainQueueResult> {
  const notices: string[] = []
  if (!appId) {
    return {
      appId: null,
      requests: [],
      notices: ["On-chain badge requests are not shown: NEXT_PUBLIC_BADGE_APP_ID is not set."],
    }
  }
  const fetchImpl = options.fetchImpl ?? fetch
  const { algod, indexer } = options.endpoints ?? chainEndpoints()

  let globalState: TealKeyValue[] = []
  try {
    const app = await getJson(algod, `/v2/applications/${appId}`, fetchImpl)
    globalState = app?.params?.["global-state"] ?? []
  } catch (error) {
    return {
      appId,
      requests: [],
      notices: [`On-chain badge requests could not be loaded (algod: ${describe(error)}). Showing local requests only.`],
    }
  }

  const txns: IndexerTxn[] = []
  try {
    let next: string | undefined
    for (let page = 0; page < INDEXER_MAX_PAGES; page++) {
      const qs = new URLSearchParams({ "application-id": String(appId), "tx-type": "appl", limit: String(INDEXER_PAGE_LIMIT) })
      if (next) qs.set("next", next)
      const body = await getJson(indexer, `/v2/transactions?${qs.toString()}`, fetchImpl)
      const list: IndexerTxn[] = body?.transactions ?? []
      txns.push(...list)
      next = body?.["next-token"]
      if (!next || list.length < INDEXER_PAGE_LIMIT) break
    }
  } catch (error) {
    notices.push(`Sender and round for on-chain requests are unavailable (indexer: ${describe(error)}).`)
  }

  const requests = buildChainRequests(globalState, txns, appId)
  if (requests.length > 0 && txns.length > 0 && requests.some((r) => !r.sender)) {
    notices.push("Some on-chain requests have no matching indexer transaction yet; sender is unknown for those.")
  }
  return { appId, requests, notices }
}
