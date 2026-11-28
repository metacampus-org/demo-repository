import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { rateLimit, clientKey } from '@/lib/rate-limit'
import { useExpressAuthProxy, verifyAdminFromRequestParts } from '@/lib/admin-session-token'
import { sanitizeReturnTo } from '@/lib/admin-google-auth'
import { DEMO_READ_ONLY_MESSAGE, isBlockedInReadOnly, isDemoReadOnly } from '@/lib/demo-mode'

function isAdminPagePath(pathname: string): boolean {
  return (
    pathname === '/university-admin' ||
    pathname.startsWith('/university-admin/') ||
    pathname === '/super-admin' ||
    pathname.startsWith('/super-admin/')
  )
}

function isSuperAdminOnlyPath(pathname: string): boolean {
  return (
    pathname === '/super-admin' ||
    pathname.startsWith('/super-admin/') ||
    pathname === '/api/university-signups' ||
    pathname.startsWith('/api/university-signups/') ||
    pathname === '/api/approve-university' ||
    pathname === '/api/reject-university'
  )
}

function isPrivilegedAdminApiPath(pathname: string, method: string): boolean {
  const upperMethod = method.toUpperCase()
  if (
    pathname === '/api/university-signups' ||
    pathname.startsWith('/api/university-signups/') ||
    pathname === '/api/approve-university' ||
    pathname === '/api/reject-university' ||
    pathname === '/api/update-transcript' ||
    pathname === '/api/blockchain/approve-badge' ||
    pathname === '/api/blockchain/mint-badge' ||
    pathname.startsWith('/api/curriculum/sync/') ||
    // Campus / department / course management (University Admin), all methods
    pathname === '/api/admin' ||
    pathname.startsWith('/api/admin/')
  ) {
    return true
  }

  if (
    (pathname === '/api/curriculum/courses' || pathname.startsWith('/api/curriculum/courses/')) &&
    upperMethod !== 'GET' &&
    upperMethod !== 'HEAD'
  ) {
    return true
  }

  return false
}

/**
 * Sign-in is handled by the Next.js routes under /auth (app/auth), which work on Vercel.
 * The Express proxy (metacampus-auth) is used only for local development, and only when
 * AUTH_SERVER_URL is set explicitly. It is never used on Vercel.
 */
function buildAuthRedirectUrl(request: NextRequest, pathSuffix: string): URL {
  if (useExpressAuthProxy()) {
    const configured = process.env.AUTH_SERVER_URL!.trim().replace(/\/$/, '')
    return new URL(`${configured}${pathSuffix}`)
  }
  return new URL(pathSuffix, request.url)
}

/**
 * Middleware:
 * - Rate limiting + request size guard on /api/*
 * - Defense-in-depth admin auth gate on /university-admin*, /super-admin*, and privileged admin APIs
 * - Security headers
 */
export async function middleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname

  // Rate-limit API routes
  if (pathname.startsWith('/api/')) {
    const key = clientKey(request)
    const isPrivileged =
      pathname.startsWith('/api/approve-university') ||
      pathname.startsWith('/api/reject-university') ||
      pathname.startsWith('/api/university-signups') ||
      pathname.startsWith('/api/storage/') ||
      pathname.startsWith('/api/update-transcript') ||
      pathname.startsWith('/api/blockchain/approve-badge') ||
      pathname.startsWith('/api/blockchain/mint-badge') ||
      (pathname.startsWith('/api/auth/') &&
        // The browser polls mC Wallet sign-in status every few seconds; keep it on the general limit.
        !(pathname === '/api/auth/mc-wallet/session' && request.method === 'GET'))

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

    const contentLength = request.headers.get('content-length')
    if (contentLength && parseInt(contentLength, 10) > 5 * 1024 * 1024) {
      return NextResponse.json(
        { success: false, error: 'Request body too large' },
        { status: 413 }
      )
    }

    // Public read-only demo: refuse writes before auth, so nothing touches the read-only disk.
    if (isDemoReadOnly() && isBlockedInReadOnly(pathname, request.method)) {
      return NextResponse.json(
        { success: false, readOnly: true, error: DEMO_READ_ONLY_MESSAGE },
        { status: 503, headers: { 'Retry-After': '86400' } }
      )
    }

    if (isPrivilegedAdminApiPath(pathname, request.method)) {
      const adminAuth = await verifyAdminFromRequestParts(
        request.headers,
        (name) => request.cookies.get(name)?.value
      )
      if (!adminAuth.ok) {
        return NextResponse.json(
          {
            success: false,
            error: 'Admin authentication required. Sign in with Google at /auth/login.',
            reason: adminAuth.reason,
          },
          { status: 401 }
        )
      }
      if (isSuperAdminOnlyPath(pathname) && !adminAuth.session.isSuperAdmin) {
        return NextResponse.json(
          { success: false, error: 'Super admin privileges required.' },
          { status: 403 }
        )
      }
    }
  } else if (
    (pathname === '/auth/login' ||
      pathname === '/auth/logout' ||
      pathname === '/auth/google' ||
      pathname === '/auth/unauthorized' ||
      pathname === '/logout') &&
    useExpressAuthProxy() &&
    // Next always handles POST logout itself, so proxy mode cannot loop
    // (Express would otherwise proxy the POST back to Next).
    !(
      request.method.toUpperCase() === 'POST' &&
      (pathname === '/auth/logout' || pathname === '/logout')
    )
  ) {
    // Local development with the Express proxy only; otherwise app/auth handles these paths.
    return NextResponse.redirect(
      buildAuthRedirectUrl(request, `${pathname}${request.nextUrl.search}`)
    )
  } else if (isAdminPagePath(pathname)) {
    const adminAuth = await verifyAdminFromRequestParts(
      request.headers,
      (name) => request.cookies.get(name)?.value
    )
    if (!adminAuth.ok) {
      const returnTo = sanitizeReturnTo(`${pathname}${request.nextUrl.search}`)
      const loginUrl = buildAuthRedirectUrl(
        request,
        `/auth/login?returnTo=${encodeURIComponent(returnTo)}`
      )
      return NextResponse.redirect(loginUrl)
    }
    if (isSuperAdminOnlyPath(pathname) && !adminAuth.session.isSuperAdmin) {
      const unauthUrl = buildAuthRedirectUrl(
        request,
        '/auth/unauthorized?reason=super_admin_required'
      )
      return NextResponse.redirect(unauthUrl)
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
