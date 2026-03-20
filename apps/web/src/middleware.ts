import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import {
  checkRateLimitSync,
  extractClientIP,
  generateRateLimitKey,
} from './lib/rate-limit';
import {
  getRateLimitConfigForPath,
  getPageRateLimitConfig,
  shouldBypassRateLimit,
  isPageEndpoint,
} from './lib/rate-limit-config';

// ============================================================================
// Security Headers
// ============================================================================

function getSecurityHeaders(): Record<string, string> {
  // Content Security Policy
  // Note: Vercel Live and preview features require additional domains
  //
  // SECURITY: 'unsafe-eval' has been REMOVED from script-src
  // - Production builds don't require unsafe-eval
  // - If specific functionality breaks, use nonces or hashes instead
  // - See: https://developer.mozilla.org/en-US/docs/Web/HTTP/CSP
  //
  // WASM support: WebAssembly.compile requires 'wasm-unsafe-eval' (safer than 'unsafe-eval')
  // This is needed for potential future ZK proof verification in browser
  const cspDirectives = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://vercel.live https://*.vercel.live",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://vercel.live",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: https: blob:",
    "connect-src 'self' https://api.coingecko.com https://api.coinbase.com https://api.kraken.com https://api.binance.com https://mempool.space https://blockstream.info https://vercel.live https://*.vercel.live https://v8.charms.dev https://v9.charms.dev https://v11.charms.dev https://*.charms.dev wss: ws:",
    "frame-src 'self' https://vercel.live",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ];

  return {
    // Content Security Policy
    'Content-Security-Policy': cspDirectives.join('; '),

    // Prevent clickjacking
    'X-Frame-Options': 'DENY',

    // Prevent MIME type sniffing
    'X-Content-Type-Options': 'nosniff',

    // Enable XSS filter
    'X-XSS-Protection': '1; mode=block',

    // Referrer Policy
    'Referrer-Policy': 'strict-origin-when-cross-origin',

    // Permissions Policy (disable unnecessary features)
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), interest-cohort=()',

    // HSTS - Force HTTPS for 1 year
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload',

    // Cross-Origin policies
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin',
  };
}

// ============================================================================
// Rate Limiting Response
// ============================================================================

function createRateLimitResponse(
  limit: number,
  retryAfter: number
): NextResponse {
  return new NextResponse(
    JSON.stringify({
      error: 'Too many requests',
      message: 'Rate limit exceeded. Please try again later.',
      retryAfter,
    }),
    {
      status: 429,
      headers: {
        'Content-Type': 'application/json',
        'Retry-After': String(retryAfter),
        'X-RateLimit-Limit': String(limit),
        'X-RateLimit-Remaining': '0',
        'Cache-Control': 'no-store',
      },
    }
  );
}

// ============================================================================
// Middleware
// ============================================================================

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Skip middleware for static files and Next.js internals
  if (
    pathname.startsWith('/_next') ||
    pathname.startsWith('/static') ||
    pathname.includes('.') // files with extensions
  ) {
    return NextResponse.next();
  }

  // Extract client IP for rate limiting
  const clientIP = extractClientIP(request.headers);

  // Check if IP is whitelisted
  if (shouldBypassRateLimit(clientIP)) {
    const response = NextResponse.next();
    response.headers.set('X-RateLimit-Bypassed', 'true');
    return addSecurityHeaders(response, pathname);
  }

  // Rate limiting for API routes
  if (pathname.startsWith('/api')) {
    // Get rate limit config for this specific endpoint
    const config = getRateLimitConfigForPath(pathname);

    // Check if skip function allows this request
    if (config.skip && config.skip(clientIP)) {
      return addSecurityHeaders(NextResponse.next(), pathname);
    }

    // Generate rate limit key
    const key = generateRateLimitKey(clientIP, config.keyPrefix);

    // Check rate limit (synchronous for Edge Runtime compatibility)
    // Note: For Redis support in Edge, consider using Upstash Redis
    const result = checkRateLimitSync(key, config.preset);

    if (!result.allowed) {
      return createRateLimitResponse(result.limit, result.retryAfter);
    }

    // Add rate limit headers to API responses
    const response = NextResponse.next();
    response.headers.set('X-RateLimit-Limit', String(result.limit));
    response.headers.set('X-RateLimit-Remaining', String(result.remaining));
    response.headers.set('X-RateLimit-Reset', String(Math.floor(result.resetAt / 1000)));
    response.headers.set('X-RateLimit-Policy', config.preset.name);

    return response;
  }

  // Rate limiting for page views (optional, more lenient)
  if (isPageEndpoint(pathname)) {
    const config = getPageRateLimitConfig();
    const key = generateRateLimitKey(clientIP, config.keyPrefix);
    const result = checkRateLimitSync(key, config.preset);

    if (!result.allowed) {
      // For pages, redirect to a rate limit page or show error
      return new NextResponse(
        `
        <!DOCTYPE html>
        <html>
          <head>
            <title>Rate Limited - zkUSD</title>
            <meta charset="utf-8">
            <meta name="viewport" content="width=device-width, initial-scale=1">
            <style>
              body {
                font-family: system-ui, -apple-system, sans-serif;
                display: flex;
                align-items: center;
                justify-content: center;
                min-height: 100vh;
                margin: 0;
                background: #0a0a0a;
                color: #fafafa;
              }
              .container {
                text-align: center;
                padding: 2rem;
              }
              h1 { color: #f59e0b; margin-bottom: 1rem; }
              p { color: #a1a1aa; margin-bottom: 2rem; }
              .retry { font-size: 0.875rem; color: #71717a; }
            </style>
          </head>
          <body>
            <div class="container">
              <h1>Too Many Requests</h1>
              <p>You've made too many requests. Please wait before trying again.</p>
              <p class="retry">Retry after ${result.retryAfter} seconds</p>
            </div>
          </body>
        </html>
        `,
        {
          status: 429,
          headers: {
            'Content-Type': 'text/html',
            'Retry-After': String(result.retryAfter),
          },
        }
      );
    }
  }

  // Add security headers to all responses
  return addSecurityHeaders(NextResponse.next(), pathname);
}

/**
 * Add security headers to response
 */
function addSecurityHeaders(response: NextResponse, pathname: string): NextResponse {
  const securityHeaders = getSecurityHeaders();

  Object.entries(securityHeaders).forEach(([key, value]) => {
    response.headers.set(key, value);
  });

  return response;
}

// ============================================================================
// Middleware Config
// ============================================================================

export const config = {
  matcher: [
    // Match all paths except static files
    '/((?!_next/static|_next/image|favicon.ico).*)',
  ],
};
