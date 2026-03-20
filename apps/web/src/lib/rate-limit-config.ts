/**
 * Rate Limiting Configuration
 *
 * Production-ready rate limit presets for different endpoint types.
 * Supports Redis-based distributed rate limiting with in-memory fallback.
 */

// ============================================================================
// Types
// ============================================================================

export interface RateLimitPreset {
  /** Maximum requests allowed in the window */
  maxRequests: number;
  /** Time window in milliseconds */
  windowMs: number;
  /** Human-readable name for logging */
  name: string;
}

export interface RateLimitConfig {
  /** Preset to use */
  preset: RateLimitPreset;
  /** Optional custom key prefix */
  keyPrefix?: string;
  /** Skip rate limiting for certain conditions */
  skip?: (identifier: string) => boolean;
}

export interface EndpointRateLimitConfig {
  [pattern: string]: RateLimitConfig;
}

// ============================================================================
// Rate Limit Presets
// ============================================================================

/**
 * Standard API rate limit: 100 requests per minute
 * Suitable for most API endpoints
 */
export const API_STANDARD: RateLimitPreset = {
  maxRequests: 100,
  windowMs: 60 * 1000, // 1 minute
  name: 'API_STANDARD',
};

/**
 * Strict API rate limit: 20 requests per minute
 * For sensitive endpoints (auth, transactions, etc.)
 */
export const API_STRICT: RateLimitPreset = {
  maxRequests: 20,
  windowMs: 60 * 1000, // 1 minute
  name: 'API_STRICT',
};

/**
 * Page view rate limit: 200 requests per minute
 * More lenient for page navigation
 */
export const PAGE_VIEW: RateLimitPreset = {
  maxRequests: 200,
  windowMs: 60 * 1000, // 1 minute
  name: 'PAGE_VIEW',
};

/**
 * Burst rate limit: 30 requests per 10 seconds
 * For endpoints that may receive bursts but should be limited short-term
 */
export const API_BURST: RateLimitPreset = {
  maxRequests: 30,
  windowMs: 10 * 1000, // 10 seconds
  name: 'API_BURST',
};

/**
 * Webhook rate limit: 500 requests per minute
 * Higher limit for incoming webhooks from trusted sources
 */
export const WEBHOOK: RateLimitPreset = {
  maxRequests: 500,
  windowMs: 60 * 1000, // 1 minute
  name: 'WEBHOOK',
};

/**
 * Health check rate limit: 1000 requests per minute
 * Very lenient for monitoring endpoints
 */
export const HEALTH_CHECK: RateLimitPreset = {
  maxRequests: 1000,
  windowMs: 60 * 1000, // 1 minute
  name: 'HEALTH_CHECK',
};

// ============================================================================
// Endpoint Configuration
// ============================================================================

/**
 * Rate limit configuration per endpoint pattern
 * Patterns are matched from most specific to least specific
 */
export const ENDPOINT_RATE_LIMITS: EndpointRateLimitConfig = {
  // Health and status endpoints - very lenient
  '/api/health': {
    preset: HEALTH_CHECK,
    keyPrefix: 'health',
  },
  '/api/rate-limit-status': {
    preset: HEALTH_CHECK,
    keyPrefix: 'status',
  },

  // Sensitive transaction endpoints - strict
  '/api/vault/create': {
    preset: API_STRICT,
    keyPrefix: 'vault-create',
  },
  '/api/vault/adjust': {
    preset: API_STRICT,
    keyPrefix: 'vault-adjust',
  },
  '/api/vault/close': {
    preset: API_STRICT,
    keyPrefix: 'vault-close',
  },
  '/api/stability-pool/deposit': {
    preset: API_STRICT,
    keyPrefix: 'sp-deposit',
  },
  '/api/stability-pool/withdraw': {
    preset: API_STRICT,
    keyPrefix: 'sp-withdraw',
  },

  // Price and data endpoints - standard
  '/api/price': {
    preset: API_STANDARD,
    keyPrefix: 'price',
  },
  '/api/vault': {
    preset: API_STANDARD,
    keyPrefix: 'vault',
  },
  '/api/stability-pool': {
    preset: API_STANDARD,
    keyPrefix: 'sp',
  },

  // Default API - standard
  '/api': {
    preset: API_STANDARD,
    keyPrefix: 'api',
  },
};

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Get the rate limit configuration for a given pathname
 * Matches from most specific pattern to least specific
 */
export function getRateLimitConfigForPath(pathname: string): RateLimitConfig {
  // Sort patterns by length (most specific first)
  const patterns = Object.keys(ENDPOINT_RATE_LIMITS).sort(
    (a, b) => b.length - a.length
  );

  for (const pattern of patterns) {
    if (pathname.startsWith(pattern)) {
      return ENDPOINT_RATE_LIMITS[pattern];
    }
  }

  // Default to standard API limits
  return {
    preset: API_STANDARD,
    keyPrefix: 'default',
  };
}

/**
 * Check if an endpoint is a page (not API)
 */
export function isPageEndpoint(pathname: string): boolean {
  return !pathname.startsWith('/api');
}

/**
 * Get rate limit config for pages
 */
export function getPageRateLimitConfig(): RateLimitConfig {
  return {
    preset: PAGE_VIEW,
    keyPrefix: 'page',
  };
}

// ============================================================================
// Whitelist / Bypass Configuration
// ============================================================================

/**
 * IP addresses that bypass rate limiting (e.g., internal services)
 * Use with caution - only for trusted internal IPs
 */
export const RATE_LIMIT_BYPASS_IPS: Set<string> = new Set([
  '127.0.0.1',
  '::1',
  // Add internal service IPs here
]);

/**
 * Check if an IP should bypass rate limiting
 */
export function shouldBypassRateLimit(ip: string): boolean {
  // In development, optionally bypass rate limiting
  if (process.env.NODE_ENV === 'development' && process.env.DISABLE_RATE_LIMIT === 'true') {
    return true;
  }

  return RATE_LIMIT_BYPASS_IPS.has(ip);
}
