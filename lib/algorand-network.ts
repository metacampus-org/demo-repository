/**
 * Shared Algorand endpoint resolution.
 *
 * lib/algorand.ts historically hardcoded public TestNet
 * (https://testnet-api.4160.nodely.dev:443). That remains the default when no
 * network env is set, so existing TestNet deployments keep working.
 *
 * Override with:
 *   NEXT_PUBLIC_NETWORK=localnet|testnet
 *   NEXT_PUBLIC_ALGOD_SERVER / NEXT_PUBLIC_ALGOD_PORT / NEXT_PUBLIC_ALGOD_TOKEN
 *   NEXT_PUBLIC_INDEXER_SERVER / NEXT_PUBLIC_INDEXER_PORT / NEXT_PUBLIC_INDEXER_TOKEN
 *
 * NEXT_PUBLIC_ALGOD_URL and NEXT_PUBLIC_INDEXER_URL are accepted as aliases of
 * the SERVER variables (lib/algorand-client.ts used the URL names).
 *
 * NEXT_PUBLIC_ALGORAND_NETWORK is accepted as an alias of NEXT_PUBLIC_NETWORK.
 */

export type AlgorandNetworkName = "localnet" | "testnet" | "mainnet" | string

export type AlgodConnection = {
  server: string
  port: string | number
  token: string
  network: AlgorandNetworkName
}

export const TESTNET_ALGOD_SERVER = "https://testnet-api.4160.nodely.dev"
export const TESTNET_ALGOD_PORT = 443
export const TESTNET_ALGOD_TOKEN = ""

/** AlgoKit LocalNet defaults. Confirm with `algokit localnet status`. */
export const LOCALNET_ALGOD_SERVER = "http://localhost:4001"
export const LOCALNET_ALGOD_PORT = 4001
export const LOCALNET_INDEXER_SERVER = "http://localhost:8980"
export const LOCALNET_INDEXER_PORT = 8980
export const LOCALNET_KMD_SERVER = "http://localhost:4002"
export const LOCALNET_KMD_PORT = 4002
/** Well-known AlgoKit LocalNet dev token (64 letter a's), not a production secret. */
export const LOCALNET_API_TOKEN =
  "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"

/** Historical default for lib/algorand-client.ts when no env is set. */
export const LEGACY_CLIENT_ALGOD_SERVER = "http://localhost:8080"
export const LEGACY_CLIENT_INDEXER_SERVER = "http://localhost:8980"

export function getConfiguredNetwork(): AlgorandNetworkName {
  const raw =
    process.env.NEXT_PUBLIC_NETWORK ||
    process.env.NEXT_PUBLIC_ALGORAND_NETWORK ||
    ""
  return raw.trim().toLowerCase()
}

function firstEnv(...keys: string[]): string | undefined {
  for (const key of keys) {
    const value = process.env[key]
    if (value !== undefined && value !== "") {
      return value
    }
  }
  return undefined
}

function portValue(
  raw: string | undefined,
  fallback: string | number,
): string | number {
  if (raw === undefined || raw === "") {
    return fallback
  }
  const asNumber = Number.parseInt(raw, 10)
  return Number.isFinite(asNumber) ? asNumber : raw
}

/**
 * Resolve algod connection parameters.
 *
 * @param fallback When no server/network env is set: "testnet" preserves
 *   lib/algorand.ts behavior; "legacy-client" preserves lib/algorand-client.ts
 *   (localhost:8080, empty token).
 */
export function resolveAlgodConfig(
  fallback: "testnet" | "legacy-client" = "testnet",
): AlgodConnection {
  const network = getConfiguredNetwork()
  const server = firstEnv("NEXT_PUBLIC_ALGOD_SERVER", "NEXT_PUBLIC_ALGOD_URL")
  const portRaw = firstEnv("NEXT_PUBLIC_ALGOD_PORT")
  const tokenEnv = process.env.NEXT_PUBLIC_ALGOD_TOKEN

  if (server) {
    const defaultPort = network === "localnet" ? LOCALNET_ALGOD_PORT : fallback === "testnet" ? TESTNET_ALGOD_PORT : ""
    const defaultToken =
      network === "localnet" ? LOCALNET_API_TOKEN : fallback === "testnet" ? TESTNET_ALGOD_TOKEN : ""
    return {
      server,
      port: portValue(portRaw, defaultPort),
      token: tokenEnv !== undefined ? tokenEnv : defaultToken,
      network: network || (fallback === "testnet" ? "testnet" : "unknown"),
    }
  }

  if (network === "localnet") {
    return {
      server: LOCALNET_ALGOD_SERVER,
      port: portValue(portRaw, LOCALNET_ALGOD_PORT),
      token: tokenEnv !== undefined && tokenEnv !== "" ? tokenEnv : LOCALNET_API_TOKEN,
      network: "localnet",
    }
  }

  if (fallback === "legacy-client") {
    return {
      server: LEGACY_CLIENT_ALGOD_SERVER,
      port: portValue(portRaw, ""),
      token: tokenEnv !== undefined ? tokenEnv : "",
      network: network || "unknown",
    }
  }

  // Exact historical TestNet defaults from lib/algorand.ts
  return {
    server: TESTNET_ALGOD_SERVER,
    port: portValue(portRaw, TESTNET_ALGOD_PORT),
    token: tokenEnv !== undefined ? tokenEnv : TESTNET_ALGOD_TOKEN,
    network: network || "testnet",
  }
}

export function resolveIndexerConfig(
  fallback: "testnet" | "legacy-client" | "localnet" = "legacy-client",
): AlgodConnection {
  const network = getConfiguredNetwork()
  const server = firstEnv("NEXT_PUBLIC_INDEXER_SERVER", "NEXT_PUBLIC_INDEXER_URL")
  const portRaw = firstEnv("NEXT_PUBLIC_INDEXER_PORT")
  const tokenEnv = process.env.NEXT_PUBLIC_INDEXER_TOKEN

  if (server) {
    const defaultPort = network === "localnet" ? LOCALNET_INDEXER_PORT : fallback === "localnet" ? LOCALNET_INDEXER_PORT : ""
    const defaultToken = network === "localnet" || fallback === "localnet" ? LOCALNET_API_TOKEN : ""
    return {
      server,
      port: portValue(portRaw, defaultPort),
      token: tokenEnv !== undefined ? tokenEnv : defaultToken,
      network: network || "unknown",
    }
  }

  if (network === "localnet" || fallback === "localnet") {
    return {
      server: LOCALNET_INDEXER_SERVER,
      port: portValue(portRaw, LOCALNET_INDEXER_PORT),
      token: tokenEnv !== undefined && tokenEnv !== "" ? tokenEnv : LOCALNET_API_TOKEN,
      network: "localnet",
    }
  }

  // Historical algorand-client.ts default (no TestNet indexer was wired in algorand.ts).
  return {
    server: LEGACY_CLIENT_INDEXER_SERVER,
    port: portValue(portRaw, ""),
    token: tokenEnv !== undefined ? tokenEnv : "",
    network: network || "unknown",
  }
}
