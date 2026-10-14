import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { rateLimit, clientKey } from '@/lib/rate-limit'

/**
 * Phase 1 + Phase 2 middleware
 *
 * - Security headers
 * - Request size guard on /api/*
 * - In-memory rate limiting on /api/* (60 req/min per IP by default)
 */
export function middleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname

  // Rate-limit API routes
  if (pathname.startsWith('/api/')) {
    const key = clientKey(request)
    // Stricter limit on privileged / mutating endpoints
    const isPrivileged =
      pathname.startsWith('/api/approve-university') ||
      pathname.startsWith('/api/reject-university') ||
      pathname.startsWith('/api/university-signups') ||
      pathname.startsWith('/api/storage/') ||
      pathname.startsWith('/api/update-transcript') ||
      pathname.startsWith('/api/auth/')

    const limit = isPrivileged ? 20 : 60
    const result = rateLimit(key, limit, 60_000)

    if (!result.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: 'Too many requests. Please try again later.',
          retryAfterMs: result.resetMs,
        },
        {
          status: 429,
          headers: {
            'Retry-After': String(Math.ceil(result.resetMs / 1000)),
            'X-RateLimit-Remaining': '0',
          },
        }
      )
    }

    // Simple request-size guard
    const contentLength = request.headers.get('content-length')
    if (contentLength && parseInt(contentLength, 10) > 5 * 1024 * 1024) {
      return NextResponse.json(
        { success: false, error: 'Request body too large' },
        { status: 413 }
      )
    }
  }

  const response = NextResponse.next()

  // Security headers
  response.headers.set('X-Content-Type-Options', 'nosniff')
  response.headers.set('X-Frame-Options', 'DENY')
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin')
  response.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')

  return response
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico).*)',
  ],
}
