import { withAuth } from 'next-auth/middleware'
import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import type { JWT } from 'next-auth/jwt'

type Role = 'ADMIN' | 'MANAGER' | 'EMPLOYEE' | 'INSTALLER'

/** Routes that require specific roles (checked in order — first match wins). */
const ROLE_RULES: { pattern: RegExp; roles: Role[] }[] = [
  // ADMIN only
  { pattern: /^\/hr\/employees\/new(\/|$)/, roles: ['ADMIN'] },
  { pattern: /^\/hr\/leave\/types(\/|$)/, roles: ['ADMIN'] },
  { pattern: /^\/hr\/payroll(\/|$)/, roles: ['ADMIN'] },
  { pattern: /^\/api\/hr\/payroll(\/|$)/, roles: ['ADMIN'] },

  // ADMIN | MANAGER
  { pattern: /^\/hr\/time-tracking\/periods(\/|$)/, roles: ['ADMIN', 'MANAGER'] },
  { pattern: /^\/hr\/leave\/approval(\/|$)/, roles: ['ADMIN', 'MANAGER'] },
]

function getRequiredRoles(pathname: string): Role[] | null {
  for (const rule of ROLE_RULES) {
    if (rule.pattern.test(pathname)) return rule.roles
  }
  return null
}

// Public guide only. Do not expose nested order pages or API routes.
function isPreparationGuide(pathname: string): boolean {
  return pathname === '/przygotowanie-sciany' || pathname === '/przygotowanie-sciany/'
}

function installerPathIsAllowed(pathname: string): boolean {
  return pathname === '/installations' || pathname.startsWith('/installations/')
    || pathname === '/api/installations' || pathname.startsWith('/api/installations/')
    || pathname === '/change-password'
    || pathname === '/api/account/change-password'
}

// These APIs enforce their own fresh session/key boundaries and return JSON 401.
// The private AI worker uses a dedicated narrow key, never a browser session.
export function requiresProxySession(pathname: string): boolean {
  if (isPreparationGuide(pathname)) return false
  if (/^\/(?:ekran|odbior)\/?$/.test(pathname) || /^\/api\/display\/(?:tablet|phone)(?:\/file)?\/?$/.test(pathname)) return false
  return pathname !== '/api/cashier' && pathname !== '/api/import/revenue'
    && pathname !== '/api/ai/chat' && pathname !== '/api/knowledge/ai'
    && !/^\/api\/finance\/invoice-import(?:\/|$)/.test(pathname)
    && !/^\/api\/ai\/jobs(?:\/|$)/.test(pathname)
    && !/^\/api\/internal\/ai-worker(?:\/|$)/.test(pathname)
}

export function installerBoundaryResponse(req: NextRequest, token: JWT | null) {
  if (token?.role !== 'INSTALLER' || installerPathIsAllowed(req.nextUrl.pathname)) return null
  if (req.nextUrl.pathname.startsWith('/api/')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const url = req.nextUrl.clone()
  url.pathname = '/installations'
  return NextResponse.redirect(url)
}

export default withAuth(
  function middleware(req: NextRequest & { nextauth: { token: JWT | null } }) {
    const { pathname } = req.nextUrl
    const token = req.nextauth.token

    if (isPreparationGuide(pathname)) {
      const response = NextResponse.next()
      response.headers.set('Referrer-Policy', 'no-referrer')
      response.headers.set('X-Robots-Tag', 'noindex, nofollow')
      return response
    }

    if (/^\/(?:ekran|odbior)\/?$/.test(pathname)) {
      const response = NextResponse.next()
      response.headers.set('Cache-Control', 'private, no-store')
      response.headers.set('Referrer-Policy', 'no-referrer')
      response.headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive')
      response.headers.set('Content-Security-Policy', "frame-ancestors 'none'; object-src 'none'; base-uri 'none'")
      return response
    }
    const installerBoundary = installerBoundaryResponse(req, token)
    if (installerBoundary) return installerBoundary

    if (
      token?.mustChangePassword &&
      pathname !== '/change-password' &&
      pathname !== '/api/account/change-password'
    ) {
      if (pathname.startsWith('/api/')) {
        return NextResponse.json(
          { error: 'Password change required' },
          { status: 403 }
        )
      }

      const url = req.nextUrl.clone()
      url.pathname = '/change-password'
      return NextResponse.redirect(url)
    }

    // All /hr/* routes require authentication (handled by withAuth authorizeCallback below).
    // Here we only enforce role-level restrictions on top.
    const requiredRoles = getRequiredRoles(pathname)
    if (requiredRoles && token) {
      const userRole = token.role as Role | undefined
      if (!userRole || !requiredRoles.includes(userRole)) {
        if (pathname.startsWith('/api/')) {
          return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
        }
        // Redirect unauthorised users back to HR root
        const url = req.nextUrl.clone()
        url.pathname = '/hr'
        return NextResponse.redirect(url)
      }
    }

    return NextResponse.next()
  },
  {
    callbacks: {
      // Require a valid JWT for all matched routes
      authorized: ({ token, req }) => !!token || !requiresProxySession(req.nextUrl.pathname),
    },
    pages: {
      signIn: '/login',
    },
  }
)

export const config = {
  matcher: [
    '/((?!login|forgot-password|change-password|m(?:/|$)|p(?:/|$)|api/auth|api/account/request-password-reset|api/public/installations(?:/|$)|api/public/acceptance(?:/|$)|api/public/mobile-upload(?:/|$)|api/health|_next/static|_next/image|favicon.ico|.*\\..*).*)',
  ],
}
