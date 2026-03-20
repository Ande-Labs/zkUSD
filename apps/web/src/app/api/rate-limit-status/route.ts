/**
 * Rate Limit Status API
 *
 * Debug endpoint to check rate limit status and configuration.
 * Should be protected or disabled in production if not needed.
 */

import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import {
  checkRateLimit,
  extractClientIP,
  generateRateLimitKey,
  getMemoryStoreSize,
  isRedisAvailable,
} from '@/lib/rate-limit';
import {
  getRateLimitConfigForPath,
  ENDPOINT_RATE_LIMITS,
  shouldBypassRateLimit,
} from '@/lib/rate-limit-config';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface RateLimitStatusResponse {
  status: 'ok' | 'limited';
  client: {
    ip: string;
    bypassed: boolean;
  };
  rateLimit: {
    allowed: boolean;
    remaining: number;
    limit: number;
    resetAt: string;
    retryAfter: number;
  };
  system: {
    redisAvailable: boolean;
    memoryStoreSize: number;
    environment: string;
  };
  config: {
    presetName: string;
    maxRequests: number;
    windowMs: number;
    keyPrefix: string;
  };
  endpoints?: Record<string, {
    preset: string;
    maxRequests: number;
    windowMs: number;
  }>;
}

export async function GET(request: NextRequest): Promise<NextResponse<RateLimitStatusResponse>> {
  const ip = extractClientIP(request.headers);
  const bypassed = shouldBypassRateLimit(ip);

  // Get config for this endpoint
  const config = getRateLimitConfigForPath('/api/rate-limit-status');
  const key = generateRateLimitKey(ip, config.keyPrefix);

  // Check current rate limit status (this also counts as a request)
  const result = await checkRateLimit(key, config.preset);

  // Check if verbose mode requested (shows endpoint configs)
  const showEndpoints = request.nextUrl.searchParams.get('verbose') === 'true';

  const response: RateLimitStatusResponse = {
    status: result.allowed ? 'ok' : 'limited',
    client: {
      ip: ip === 'unknown' ? 'unknown' : `${ip.substring(0, 8)}...`, // Partial IP for privacy
      bypassed,
    },
    rateLimit: {
      allowed: result.allowed,
      remaining: result.remaining,
      limit: result.limit,
      resetAt: new Date(result.resetAt).toISOString(),
      retryAfter: result.retryAfter,
    },
    system: {
      redisAvailable: isRedisAvailable(),
      memoryStoreSize: getMemoryStoreSize(),
      environment: process.env.NODE_ENV || 'development',
    },
    config: {
      presetName: config.preset.name,
      maxRequests: config.preset.maxRequests,
      windowMs: config.preset.windowMs,
      keyPrefix: config.keyPrefix || 'default',
    },
  };

  // Add endpoint configs in verbose mode
  if (showEndpoints) {
    response.endpoints = {};
    for (const [path, cfg] of Object.entries(ENDPOINT_RATE_LIMITS)) {
      response.endpoints[path] = {
        preset: cfg.preset.name,
        maxRequests: cfg.preset.maxRequests,
        windowMs: cfg.preset.windowMs,
      };
    }
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store, no-cache, must-revalidate',
    'X-RateLimit-Limit': String(result.limit),
    'X-RateLimit-Remaining': String(result.remaining),
    'X-RateLimit-Reset': String(Math.floor(result.resetAt / 1000)),
  };

  if (!result.allowed) {
    headers['Retry-After'] = String(result.retryAfter);
  }

  return NextResponse.json(response, {
    status: result.allowed ? 200 : 429,
    headers,
  });
}

/**
 * POST endpoint to test rate limiting with custom parameters
 * Only available in development
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  if (process.env.NODE_ENV === 'production') {
    return NextResponse.json(
      { error: 'Not available in production' },
      { status: 403 }
    );
  }

  try {
    const body = await request.json();
    const { path, iterations = 1 } = body as { path?: string; iterations?: number };

    if (!path || typeof path !== 'string') {
      return NextResponse.json(
        { error: 'Missing or invalid path parameter' },
        { status: 400 }
      );
    }

    const safeIterations = Math.min(Math.max(1, iterations), 10);
    const ip = extractClientIP(request.headers);
    const config = getRateLimitConfigForPath(path);
    const key = generateRateLimitKey(ip, config.keyPrefix);

    const results = [];
    for (let i = 0; i < safeIterations; i++) {
      const result = await checkRateLimit(key, config.preset);
      results.push({
        iteration: i + 1,
        allowed: result.allowed,
        remaining: result.remaining,
      });
    }

    return NextResponse.json({
      path,
      config: {
        preset: config.preset.name,
        maxRequests: config.preset.maxRequests,
        windowMs: config.preset.windowMs,
      },
      results,
    });
  } catch (error) {
    return NextResponse.json(
      { error: 'Invalid request body' },
      { status: 400 }
    );
  }
}
