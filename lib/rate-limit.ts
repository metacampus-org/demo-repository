/**
 * Simple in-memory sliding-window rate limiter for metaCAMPUS API routes.
 *
 * Suitable for single-instance demo / staging. For multi-instance production,
 * swap the store for Redis / Upstash (@upstash/ratelimit).
 */

interface Bucket {
  timestamps: number[];
}

const store = new Map<string, Bucket>();

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetMs: number;
}

/**
 * @param key   - usually IP or wallet address
 * @param limit - max requests in the window
 * @param windowMs - window length in milliseconds
 */
export function rateLimit(
  key: string,
  limit: number = 60,
  windowMs: number = 60_000
): RateLimitResult {
  const now = Date.now();
  const bucket = store.get(key) || { timestamps: [] };

  // Drop timestamps outside the window
  bucket.timestamps = bucket.timestamps.filter((t) => now - t < windowMs);

  if (bucket.timestamps.length >= limit) {
    store.set(key, bucket);
    const oldest = bucket.timestamps[0] || now;
    return {
      allowed: false,
      remaining: 0,
      resetMs: windowMs - (now - oldest),
    };
  }

  bucket.timestamps.push(now);
  store.set(key, bucket);

  // Opportunistic cleanup to avoid unbounded growth
  if (store.size > 10_000) {
    for (const [k, b] of store) {
      if (b.timestamps.every((t) => now - t >= windowMs)) {
        store.delete(k);
      }
    }
  }

  return {
    allowed: true,
    remaining: limit - bucket.timestamps.length,
    resetMs: windowMs,
  };
}

/** Extract a best-effort client key from the request. */
export function clientKey(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  const realIp = request.headers.get('x-real-ip');
  if (realIp) return realIp;
  return 'unknown';
}

/**
 * Client IP for rate limiting that a caller cannot spoof.
 * On Vercel (VERCEL=1) the platform sets x-real-ip itself, so use only that.
 * Elsewhere, proxy headers are trusted only when TRUST_PROXY_HEADERS=true
 * (you run behind a proxy that overwrites them); otherwise every request
 * shares one bucket, which is safe for local dev.
 */
export function trustedClientIp(request: Request): string {
  const realIp = request.headers.get('x-real-ip')?.trim();
  if (process.env.VERCEL === '1') {
    return realIp || 'vercel-unknown';
  }
  if (process.env.TRUST_PROXY_HEADERS === 'true') {
    const forwarded = request.headers.get('x-forwarded-for');
    return realIp || (forwarded ? forwarded.split(',')[0].trim() : '') || 'proxy-unknown';
  }
  return 'untrusted-shared';
}
