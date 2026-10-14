import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'

/**
 * Basic Phase-1 middleware
 *
 * - Adds security headers
 * - Blocks obvious abuse patterns on /api/* (very large bodies are handled per-route)
 * - Ready to be extended with rate-limiting (Upstash, etc.)
 */
export function middleware(request: NextRequest) {
  const response = NextResponse.next()

  // Security headers
  response.headers.set('X-Content-Type-Options', 'nosniff')
  response.headers.set('X-Frame-Options', 'DENY')
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin')
  response.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')

  // Simple request-size guard for API routes (additional to per-route checks)
  if (request.nextUrl.pathname.startsWith('/api/')) {
    const contentLength = request.headers.get('content-length')
    if (contentLength && parseInt(contentLength, 10) > 5 * 1024 * 1024) {
      return NextResponse.json(
        { success: false, error: 'Request body too large' },
        { status: 413 }
      )
    }
  }

  return response
}

export const config = {
  matcher: [
    /*
     * Match all request paths except static assets and Next.js internals.
     */
    '/((?!_next/static|_next/image|favicon.ico).*)',
  ],
}
