export const EDU_EMAIL_ERROR =
  'Only official .edu email addresses are accepted (e.g., admin@university.edu).'

/**
 * Strict validation that an email address is syntactically valid and its domain
 * ends with `.edu` (case-insensitive).
 */
export function isValidEduEmail(email: string): boolean {
  if (typeof email !== 'string') return false
  const trimmed = email.trim()
  if (!trimmed || trimmed.length > 254) return false

  const parts = trimmed.split('@')
  if (parts.length !== 2) return false

  const [local, domain] = parts
  if (!local || local.length > 64 || /\s/.test(local)) return false

  // Valid hostname labels ending strictly in .edu (case-insensitive)
  return /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.edu$/i.test(
    domain
  )
}
