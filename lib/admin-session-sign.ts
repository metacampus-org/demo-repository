/**
 * Stateless signed tokens for the Next.js Google admin sign-in.
 *
 * Token format: base64url(JSON payload) + "." + base64url(HMAC-SHA256).
 * The HMAC covers `${purpose}.${payloadB64}`, so a token minted for one purpose
 * (admin session, OAuth state) or by the wallet session code, which signs the bare
 * payload with the same AUTH_SESSION_SECRET, never verifies as another.
 *
 * Web Crypto only, so it runs in edge middleware and in Node route handlers.
 * No fallback secret: a missing or short AUTH_SESSION_SECRET means no token is
 * issued or accepted.
 */

export const MIN_SECRET_LENGTH = 32;
export const ADMIN_SESSION_PURPOSE = 'mc-admin-session-v1';
export const OAUTH_STATE_PURPOSE = 'mc-admin-oauth-state-v1';

const encoder = new TextEncoder();

/** AUTH_SESSION_SECRET if set and at least 32 characters, else null (fail closed). */
export function getAuthSessionSecret(): string | null {
  const secret = process.env.AUTH_SESSION_SECRET?.trim();
  return secret && secret.length >= MIN_SECRET_LENGTH ? secret : null;
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64UrlToBytes(input: string): Uint8Array<ArrayBuffer> {
  const base64 = input.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Compare two byte arrays without an early exit on the first difference. */
export function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  let diff = a.length ^ b.length;
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

async function hmac(secret: string, message: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(message)));
}

/** True when sigB64 is the HMAC of `${purpose}.${payloadB64}` (or of payloadB64 alone if purpose is ''). */
export async function hasValidSignature(
  payloadB64: string,
  sigB64: string,
  secret: string,
  purpose: string
): Promise<boolean> {
  try {
    const expected = await hmac(secret, purpose ? `${purpose}.${payloadB64}` : payloadB64);
    return constantTimeEqual(expected, base64UrlToBytes(sigB64));
  } catch {
    return false;
  }
}

export async function signToken(
  payload: Record<string, unknown>,
  secret: string,
  purpose: string
): Promise<string> {
  const payloadB64 = bytesToBase64Url(encoder.encode(JSON.stringify(payload)));
  const sig = await hmac(secret, `${purpose}.${payloadB64}`);
  return `${payloadB64}.${bytesToBase64Url(sig)}`;
}

/** Verify signature and `exp` (epoch seconds). Returns the payload or null. */
export async function verifyToken<T extends { exp?: unknown }>(
  token: string | undefined,
  secret: string | null,
  purpose: string
): Promise<T | null> {
  try {
    if (!token || !secret || secret.length < MIN_SECRET_LENGTH) return null;
    const dot = token.indexOf('.');
    if (dot <= 0) return null;
    const payloadB64 = token.slice(0, dot);
    const sigB64 = token.slice(dot + 1);
    if (!sigB64 || !(await hasValidSignature(payloadB64, sigB64, secret, purpose))) return null;
    const data = JSON.parse(new TextDecoder().decode(base64UrlToBytes(payloadB64))) as T;
    if (!data || typeof data.exp !== 'number' || data.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return data;
  } catch {
    return null;
  }
}
