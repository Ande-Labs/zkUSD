/**
 * Production-Ready Rate Limiting
 *
 * Redis-based sliding window rate limiting with in-memory fallback.
 * Supports distributed deployments and provides O(1) operations.
 */

import type { RateLimitPreset } from './rate-limit-config';

// ============================================================================
// Types
// ============================================================================

export interface RateLimitResult {
  /** Whether the request is allowed */
  allowed: boolean;
  /** Remaining requests in the current window */
  remaining: number;
  /** Total limit for this window */
  limit: number;
  /** Unix timestamp when the window resets */
  resetAt: number;
  /** Time until reset in seconds */
  retryAfter: number;
  /** Whether Redis is being used (vs in-memory fallback) */
  usingRedis: boolean;
}

export interface RateLimitInfo {
  /** Current request count in window */
  count: number;
  /** Unix timestamp of window start */
  windowStart: number;
}

export interface RedisClient {
  eval: (script: string, numKeys: number, ...args: (string | number)[]) => Promise<unknown>;
  get: (key: string) => Promise<string | null>;
  set: (key: string, value: string, mode?: string, duration?: number) => Promise<unknown>;
  del: (key: string) => Promise<number>;
  quit: () => Promise<void>;
}

// ============================================================================
// Redis Client Management
// ============================================================================

let redisClient: RedisClient | null = null;
let redisAvailable = false;
let redisConnectionAttempted = false;

/**
 * Lazy initialization of Redis client
 * Only attempts connection once to avoid repeated connection failures
 */
async function getRedisClient(): Promise<RedisClient | null> {
  if (redisConnectionAttempted) {
    return redisAvailable ? redisClient : null;
  }

  redisConnectionAttempted = true;

  const redisUrl = process.env.REDIS_URL;
  if (!redisUrl) {
    console.info('[RateLimit] REDIS_URL not set, using in-memory rate limiting');
    return null;
  }

  try {
    // Dynamic import to avoid bundling ioredis if not used
    // Use string variable to prevent static analysis
    const ioredisModule = 'ioredis';
    const Redis = (await import(/* webpackIgnore: true */ ioredisModule)).default;

    redisClient = new Redis(redisUrl, {
      maxRetriesPerRequest: 3,
      retryStrategy: (times: number) => {
        if (times > 3) {
          console.warn('[RateLimit] Redis connection failed, falling back to in-memory');
          return null;
        }
        return Math.min(times * 100, 3000);
      },
      lazyConnect: true,
      enableOfflineQueue: false,
      connectTimeout: 5000,
    }) as RedisClient;

    // Test connection
    await (redisClient as RedisClient & { ping: () => Promise<string> }).ping();
    redisAvailable = true;
    console.info('[RateLimit] Redis connected successfully');

    return redisClient;
  } catch (error) {
    console.warn('[RateLimit] Redis connection failed:', error instanceof Error ? error.message : 'Unknown error');
    redisClient = null;
    redisAvailable = false;
    return null;
  }
}

/**
 * Check if Redis is currently available
 */
export function isRedisAvailable(): boolean {
  return redisAvailable;
}

/**
 * Reset Redis connection state (for testing)
 */
export function resetRedisConnection(): void {
  redisConnectionAttempted = false;
  redisAvailable = false;
  redisClient = null;
}

// ============================================================================
// In-Memory Rate Limiting (Fallback)
// ============================================================================

interface MemoryRateLimitEntry {
  count: number;
  windowStart: number;
}

const memoryStore = new Map<string, MemoryRateLimitEntry>();

// Cleanup old entries every 5 minutes
let cleanupInterval: ReturnType<typeof setInterval> | null = null;

function startMemoryCleanup(): void {
  if (cleanupInterval) return;

  cleanupInterval = setInterval(() => {
    const now = Date.now();
    const keysToDelete: string[] = [];

    memoryStore.forEach((entry, key) => {
      // Delete entries older than 2 minutes (max window + buffer)
      if (now - entry.windowStart > 2 * 60 * 1000) {
        keysToDelete.push(key);
      }
    });

    keysToDelete.forEach((key) => memoryStore.delete(key));

    if (keysToDelete.length > 0) {
      console.debug(`[RateLimit] Cleaned up ${keysToDelete.length} expired entries`);
    }
  }, 5 * 60 * 1000);
}

/**
 * In-memory sliding window rate limiting
 */
function checkRateLimitMemory(
  key: string,
  preset: RateLimitPreset
): RateLimitResult {
  startMemoryCleanup();

  const now = Date.now();
  const windowStart = now - preset.windowMs;
  const entry = memoryStore.get(key);

  // If no entry or entry is from a previous window, start fresh
  if (!entry || entry.windowStart < windowStart) {
    memoryStore.set(key, { count: 1, windowStart: now });
    return {
      allowed: true,
      remaining: preset.maxRequests - 1,
      limit: preset.maxRequests,
      resetAt: now + preset.windowMs,
      retryAfter: 0,
      usingRedis: false,
    };
  }

  // Check if limit exceeded
  if (entry.count >= preset.maxRequests) {
    const resetAt = entry.windowStart + preset.windowMs;
    const retryAfter = Math.ceil((resetAt - now) / 1000);
    return {
      allowed: false,
      remaining: 0,
      limit: preset.maxRequests,
      resetAt,
      retryAfter: Math.max(0, retryAfter),
      usingRedis: false,
    };
  }

  // Increment and allow
  entry.count++;
  return {
    allowed: true,
    remaining: preset.maxRequests - entry.count,
    limit: preset.maxRequests,
    resetAt: entry.windowStart + preset.windowMs,
    retryAfter: 0,
    usingRedis: false,
  };
}

// ============================================================================
// Redis Sliding Window Rate Limiting
// ============================================================================

/**
 * Lua script for atomic sliding window rate limiting
 * Uses a single sorted set with timestamps as scores
 *
 * KEYS[1]: rate limit key
 * ARGV[1]: current timestamp (ms)
 * ARGV[2]: window size (ms)
 * ARGV[3]: max requests
 * ARGV[4]: unique request ID (timestamp + random)
 *
 * Returns: [allowed (0/1), current_count, oldest_timestamp]
 */
const SLIDING_WINDOW_SCRIPT = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local max_requests = tonumber(ARGV[3])
local request_id = ARGV[4]

-- Remove expired entries (outside the window)
local window_start = now - window
redis.call('ZREMRANGEBYSCORE', key, '-inf', window_start)

-- Count current requests in window
local current_count = redis.call('ZCARD', key)

-- Check if rate limit exceeded
if current_count >= max_requests then
  -- Get oldest entry to calculate retry time
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local oldest_ts = oldest[2] or now
  return {0, current_count, oldest_ts}
end

-- Add new request
redis.call('ZADD', key, now, request_id)

-- Set expiry on key (window size + buffer)
redis.call('PEXPIRE', key, window + 1000)

return {1, current_count + 1, now}
`;

/**
 * Redis-based sliding window rate limiting
 */
async function checkRateLimitRedis(
  key: string,
  preset: RateLimitPreset
): Promise<RateLimitResult> {
  const client = await getRedisClient();

  if (!client) {
    // Fall back to memory
    return checkRateLimitMemory(key, preset);
  }

  try {
    const now = Date.now();
    const requestId = `${now}:${Math.random().toString(36).substring(2, 9)}`;

    const result = (await client.eval(
      SLIDING_WINDOW_SCRIPT,
      1,
      key,
      now,
      preset.windowMs,
      preset.maxRequests,
      requestId
    )) as [number, number, number];

    const [allowed, count, oldestTs] = result;
    const resetAt = Number(oldestTs) + preset.windowMs;
    const retryAfter = allowed ? 0 : Math.ceil((resetAt - now) / 1000);

    return {
      allowed: allowed === 1,
      remaining: Math.max(0, preset.maxRequests - count),
      limit: preset.maxRequests,
      resetAt,
      retryAfter: Math.max(0, retryAfter),
      usingRedis: true,
    };
  } catch (error) {
    console.error('[RateLimit] Redis error, falling back to memory:', error);
    redisAvailable = false;
    return checkRateLimitMemory(key, preset);
  }
}

// ============================================================================
// Public API
// ============================================================================

/**
 * Check rate limit for a given key and preset
 *
 * @param key - Unique identifier (usually "prefix:ip")
 * @param preset - Rate limit preset to apply
 * @returns Rate limit result with allowed status and metadata
 */
export async function checkRateLimit(
  key: string,
  preset: RateLimitPreset
): Promise<RateLimitResult> {
  // Try Redis first, fall back to memory
  if (process.env.REDIS_URL) {
    return checkRateLimitRedis(key, preset);
  }

  return checkRateLimitMemory(key, preset);
}

/**
 * Synchronous rate limit check (memory only)
 * Use when async is not possible (e.g., Edge Runtime limitations)
 */
export function checkRateLimitSync(
  key: string,
  preset: RateLimitPreset
): RateLimitResult {
  return checkRateLimitMemory(key, preset);
}

// ============================================================================
// IP Extraction
// ============================================================================

/**
 * Extract client IP from request headers
 * Handles various proxy configurations
 */
export function extractClientIP(headers: Headers): string {
  // X-Forwarded-For (most common, set by proxies)
  const forwardedFor = headers.get('x-forwarded-for');
  if (forwardedFor) {
    // Take the first IP (client IP before any proxies)
    const ips = forwardedFor.split(',').map((ip) => ip.trim());
    const clientIP = ips[0];
    if (isValidIP(clientIP)) {
      return clientIP;
    }
  }

  // X-Real-IP (set by nginx)
  const realIP = headers.get('x-real-ip');
  if (realIP && isValidIP(realIP)) {
    return realIP;
  }

  // CF-Connecting-IP (Cloudflare)
  const cfIP = headers.get('cf-connecting-ip');
  if (cfIP && isValidIP(cfIP)) {
    return cfIP;
  }

  // True-Client-IP (Akamai, Cloudflare Enterprise)
  const trueClientIP = headers.get('true-client-ip');
  if (trueClientIP && isValidIP(trueClientIP)) {
    return trueClientIP;
  }

  // X-Client-IP (some load balancers)
  const clientIP = headers.get('x-client-ip');
  if (clientIP && isValidIP(clientIP)) {
    return clientIP;
  }

  return 'unknown';
}

/**
 * Validate IP address format (basic validation)
 */
function isValidIP(ip: string): boolean {
  if (!ip || ip.length < 3 || ip.length > 45) {
    return false;
  }

  // Basic IPv4 validation
  const ipv4Regex = /^(\d{1,3}\.){3}\d{1,3}$/;
  if (ipv4Regex.test(ip)) {
    const parts = ip.split('.');
    return parts.every((part) => {
      const num = parseInt(part, 10);
      return num >= 0 && num <= 255;
    });
  }

  // Basic IPv6 validation (simplified)
  const ipv6Regex = /^([0-9a-fA-F]{0,4}:){2,7}[0-9a-fA-F]{0,4}$/;
  if (ipv6Regex.test(ip)) {
    return true;
  }

  // IPv6 with IPv4 suffix
  const ipv6v4Regex = /^([0-9a-fA-F]{0,4}:){2,6}(\d{1,3}\.){3}\d{1,3}$/;
  return ipv6v4Regex.test(ip);
}

// ============================================================================
// Rate Limit Key Generation
// ============================================================================

/**
 * Generate a rate limit key for a request
 */
export function generateRateLimitKey(
  ip: string,
  prefix: string = 'rl'
): string {
  return `${prefix}:${ip}`;
}

// ============================================================================
// Utility Functions
// ============================================================================

/**
 * Get current rate limit info for a key (for debugging)
 */
export async function getRateLimitInfo(key: string): Promise<RateLimitInfo | null> {
  const entry = memoryStore.get(key);
  if (entry) {
    return {
      count: entry.count,
      windowStart: entry.windowStart,
    };
  }

  // Try Redis if available
  const client = await getRedisClient();
  if (client) {
    try {
      const count = await new Promise<number>((resolve) => {
        (client as RedisClient & { zcard: (key: string, cb: (err: Error | null, count: number) => void) => void })
          .zcard(key, (err, count) => resolve(err ? 0 : count));
      });
      return {
        count,
        windowStart: Date.now(),
      };
    } catch {
      return null;
    }
  }

  return null;
}

/**
 * Clear rate limit for a key (admin function)
 */
export async function clearRateLimit(key: string): Promise<boolean> {
  memoryStore.delete(key);

  const client = await getRedisClient();
  if (client) {
    try {
      await client.del(key);
      return true;
    } catch {
      return false;
    }
  }

  return true;
}

/**
 * Get memory store size (for monitoring)
 */
export function getMemoryStoreSize(): number {
  return memoryStore.size;
}
