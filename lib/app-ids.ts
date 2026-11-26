/**
 * Resolve on-chain application IDs from environment variables only.
 *
 * There is no committed app id. A previously published TestNet id is not
 * valid config and must not be hard-coded as a fallback.
 *
 *   Auth / role app:  NEXT_PUBLIC_APP_ID
 *   Badge app:        NEXT_PUBLIC_BADGE_APP_ID
 *                     NEXT_PUBLIC_ALGORAND_APP_ID is a legacy alias for the
 *                     badge app only (used by lib/algorand.ts).
 *
 * Empty values and "0" count as unset.
 *
 * Each variable is read with a literal `process.env.NEXT_PUBLIC_*` expression.
 * Next.js only inlines NEXT_PUBLIC_* values into browser bundles when the
 * full name is written out; a computed `process.env[key]` is undefined in
 * client code. Do not refactor these into a lookup by name.
 */

const ENV_AUTH_APP_ID = process.env.NEXT_PUBLIC_APP_ID
const ENV_BADGE_APP_ID = process.env.NEXT_PUBLIC_BADGE_APP_ID
const ENV_ALGORAND_APP_ID = process.env.NEXT_PUBLIC_ALGORAND_APP_ID

function firstNonEmpty(
  entries: Array<[key: string, value: string | undefined]>,
): { key: string; value: string } | undefined {
  for (const [key, value] of entries) {
    if (value === undefined) continue
    const trimmed = value.trim()
    if (trimmed === "" || trimmed === "0") continue
    return { key, value: trimmed }
  }
  return undefined
}

function parseAppId(raw: string, key: string): number {
  const id = Number.parseInt(raw, 10)
  if (!Number.isFinite(id) || id <= 0) {
    throw new Error(`${key} must be a positive application id, not "${raw}".`)
  }
  return id
}

/** Auth / role application id, or undefined when unset. */
export function getAuthAppId(): number | undefined {
  const found = firstNonEmpty([["NEXT_PUBLIC_APP_ID", ENV_AUTH_APP_ID]])
  return found ? parseAppId(found.value, found.key) : undefined
}

/**
 * Auth / role application id, or a clear error naming the env var to set.
 */
export function requireAuthAppId(): number {
  const id = getAuthAppId()
  if (!id) {
    throw new Error(
      "Smart contract application ID is not configured. Set NEXT_PUBLIC_APP_ID in .env.local after deploy (see .env.example). Empty values and 0 count as unset.",
    )
  }
  return id
}

/**
 * Badge application id, or undefined when unset.
 * Reads NEXT_PUBLIC_BADGE_APP_ID first, then the legacy NEXT_PUBLIC_ALGORAND_APP_ID alias.
 */
export function getBadgeAppId(): number | undefined {
  const found = firstNonEmpty([
    ["NEXT_PUBLIC_BADGE_APP_ID", ENV_BADGE_APP_ID],
    ["NEXT_PUBLIC_ALGORAND_APP_ID", ENV_ALGORAND_APP_ID],
  ])
  return found ? parseAppId(found.value, found.key) : undefined
}

/**
 * Badge application id, or a clear error naming the env var to set.
 */
export function requireBadgeAppId(): number {
  const id = getBadgeAppId()
  if (!id) {
    throw new Error(
      "Badge application ID is not configured. Set NEXT_PUBLIC_BADGE_APP_ID in .env.local after deploy (see .env.example). NEXT_PUBLIC_ALGORAND_APP_ID is accepted as a legacy alias. Empty values and 0 count as unset.",
    )
  }
  return id
}
