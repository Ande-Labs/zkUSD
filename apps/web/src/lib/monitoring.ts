/**
 * Production Monitoring Utilities
 *
 * Comprehensive monitoring for zkUSD protocol operations.
 * Integrates with Sentry for error tracking and provides Web Vitals metrics.
 */

import * as Sentry from '@sentry/nextjs';

// ============================================================================
// Types
// ============================================================================

export interface PerformanceMetric {
  name: string;
  value: number;
  rating: 'good' | 'needs-improvement' | 'poor';
  timestamp: number;
}

export interface VaultOperationMetric {
  type: 'open' | 'close' | 'adjust' | 'liquidate' | 'redeem';
  duration: number;
  success: boolean;
  errorCode?: string;
}

export interface ProverMetric {
  endpoint: string;
  duration: number;
  success: boolean;
  retries: number;
  errorCode?: string;
}

export interface WalletMetric {
  wallet: string;
  success: boolean;
  duration: number;
  errorMessage?: string;
}

// ============================================================================
// Constants
// ============================================================================

const IS_BROWSER = typeof window !== 'undefined';
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

// Web Vitals thresholds (based on Google's Core Web Vitals)
const WEB_VITALS_THRESHOLDS = {
  LCP: { good: 2500, poor: 4000 }, // Largest Contentful Paint (ms)
  FID: { good: 100, poor: 300 }, // First Input Delay (ms)
  CLS: { good: 0.1, poor: 0.25 }, // Cumulative Layout Shift
  FCP: { good: 1800, poor: 3000 }, // First Contentful Paint (ms)
  TTFB: { good: 800, poor: 1800 }, // Time to First Byte (ms)
  INP: { good: 200, poor: 500 }, // Interaction to Next Paint (ms)
} as const;

// ============================================================================
// Web Vitals Monitoring
// ============================================================================

/**
 * Get rating for a Web Vital metric
 */
function getWebVitalRating(
  name: keyof typeof WEB_VITALS_THRESHOLDS,
  value: number
): 'good' | 'needs-improvement' | 'poor' {
  const thresholds = WEB_VITALS_THRESHOLDS[name];
  if (!thresholds) return 'good';

  if (value <= thresholds.good) return 'good';
  if (value <= thresholds.poor) return 'needs-improvement';
  return 'poor';
}

/**
 * Report Web Vitals metrics to monitoring systems
 */
export function reportWebVitals(metric: {
  name: string;
  value: number;
  id: string;
}): void {
  if (!IS_BROWSER) return;

  const { name, value, id } = metric;
  const rating = getWebVitalRating(
    name as keyof typeof WEB_VITALS_THRESHOLDS,
    value
  );

  // Log in development
  if (!IS_PRODUCTION) {
    console.log(`[WebVitals] ${name}: ${value.toFixed(2)} (${rating})`);
  }

  // Send to Sentry as custom measurement
  if (IS_PRODUCTION) {
    Sentry.addBreadcrumb({
      category: 'web-vitals',
      message: `${name}: ${value.toFixed(2)}`,
      level: rating === 'poor' ? 'warning' : 'info',
      data: { name, value, rating, id },
    });

    // For poor metrics, also capture as a custom event
    if (rating === 'poor') {
      Sentry.captureMessage(`Poor Web Vital: ${name}`, {
        level: 'warning',
        tags: { metric: name, rating },
        extra: { value, id },
      });
    }
  }

  // Store locally for dashboard access
  storeMetric('webVitals', { name, value, rating, timestamp: Date.now() });
}

// ============================================================================
// Protocol Operation Monitoring
// ============================================================================

/**
 * Track vault operation with timing and outcome
 */
export function trackVaultOperation(
  type: VaultOperationMetric['type'],
  operation: () => Promise<unknown>
): Promise<unknown>;
export function trackVaultOperation(metric: VaultOperationMetric): void;
export function trackVaultOperation(
  typeOrMetric: VaultOperationMetric['type'] | VaultOperationMetric,
  operation?: () => Promise<unknown>
): Promise<unknown> | void {
  // If called with operation function, wrap it
  if (typeof typeOrMetric === 'string' && operation) {
    const type = typeOrMetric;
    const start = performance.now();

    return operation()
      .then((result) => {
        const duration = performance.now() - start;
        recordVaultMetric({ type, duration, success: true });
        return result;
      })
      .catch((error) => {
        const duration = performance.now() - start;
        recordVaultMetric({
          type,
          duration,
          success: false,
          errorCode: error?.code || error?.message || 'UNKNOWN',
        });
        throw error;
      });
  }

  // Direct metric recording
  recordVaultMetric(typeOrMetric as VaultOperationMetric);
}

function recordVaultMetric(metric: VaultOperationMetric): void {
  const { type, duration, success, errorCode } = metric;

  // Log performance
  if (!IS_PRODUCTION) {
    console.log(
      `[VaultOp] ${type}: ${duration.toFixed(0)}ms - ${success ? 'SUCCESS' : `FAILED: ${errorCode}`}`
    );
  }

  // Sentry tracking
  if (IS_PRODUCTION) {
    Sentry.addBreadcrumb({
      category: 'vault-operation',
      message: `${type} vault operation`,
      level: success ? 'info' : 'error',
      data: {
        type,
        duration: Math.round(duration),
        success,
        errorCode,
      },
    });

    // Capture slow operations (> 30 seconds for vault ops is very slow)
    if (duration > 30000) {
      Sentry.captureMessage(`Slow vault operation: ${type}`, {
        level: 'warning',
        tags: { operation: type },
        extra: { duration, success },
      });
    }

    // Capture failures
    if (!success) {
      Sentry.captureMessage(`Vault operation failed: ${type}`, {
        level: 'error',
        tags: { operation: type, errorCode: errorCode || 'UNKNOWN' },
        extra: { duration },
      });
    }
  }

  // Store without bigint fields (they don't serialize well)
  const storedMetric: VaultOperationMetric & { timestamp: number } = {
    type: metric.type,
    duration: metric.duration,
    success: metric.success,
    errorCode: metric.errorCode,
    timestamp: Date.now(),
  };
  storeMetric('vaultOperations', storedMetric);
}

/**
 * Track prover service latency
 */
export function trackProverLatency(metric: ProverMetric): void {
  const { endpoint, duration, success, retries, errorCode } = metric;

  if (!IS_PRODUCTION) {
    console.log(
      `[Prover] ${endpoint}: ${duration.toFixed(0)}ms (retries: ${retries}) - ${success ? 'SUCCESS' : `FAILED: ${errorCode}`}`
    );
  }

  if (IS_PRODUCTION) {
    Sentry.addBreadcrumb({
      category: 'prover',
      message: `Prover request to ${endpoint}`,
      level: success ? 'info' : 'error',
      data: { endpoint, duration: Math.round(duration), retries, success },
    });

    // Alert on high retry counts
    if (retries >= 2) {
      Sentry.captureMessage(`High prover retry count`, {
        level: 'warning',
        tags: { endpoint },
        extra: { duration, retries, success },
      });
    }
  }

  storeMetric('proverRequests', { ...metric, timestamp: Date.now() });
}

/**
 * Track wallet connection attempts
 */
export function trackWalletConnection(metric: WalletMetric): void {
  const { wallet, success, duration, errorMessage } = metric;

  if (!IS_PRODUCTION) {
    console.log(
      `[Wallet] ${wallet}: ${duration.toFixed(0)}ms - ${success ? 'CONNECTED' : `FAILED: ${errorMessage}`}`
    );
  }

  if (IS_PRODUCTION) {
    Sentry.addBreadcrumb({
      category: 'wallet',
      message: `Wallet ${success ? 'connected' : 'connection failed'}: ${wallet}`,
      level: success ? 'info' : 'warning',
      data: { wallet, duration: Math.round(duration), success },
    });

    if (!success) {
      Sentry.captureMessage(`Wallet connection failed: ${wallet}`, {
        level: 'warning',
        tags: { wallet },
        extra: { duration, errorMessage },
      });
    }
  }

  storeMetric('walletConnections', { ...metric, timestamp: Date.now() });
}

// ============================================================================
// Error Boundary Integration
// ============================================================================

/**
 * Report error to monitoring with context
 */
export function reportError(
  error: Error,
  context: {
    component?: string;
    action?: string;
    userId?: string;
    extra?: Record<string, unknown>;
  }
): void {
  const { component, action, userId, extra } = context;

  if (!IS_PRODUCTION) {
    console.error('[Error]', error, context);
    return;
  }

  Sentry.withScope((scope) => {
    if (component) scope.setTag('component', component);
    if (action) scope.setTag('action', action);
    if (userId) scope.setUser({ id: userId });
    if (extra) scope.setExtras(extra);

    Sentry.captureException(error);
  });
}

/**
 * Set user context for error tracking
 */
export function setUserContext(user: {
  address?: string;
  network?: string;
}): void {
  if (!IS_PRODUCTION) return;

  Sentry.setUser({
    id: user.address ? `addr:${user.address.slice(0, 8)}` : undefined,
  });
  Sentry.setTag('network', user.network || 'unknown');
}

/**
 * Clear user context (on disconnect)
 */
export function clearUserContext(): void {
  if (!IS_PRODUCTION) return;
  Sentry.setUser(null);
}

// ============================================================================
// Local Metrics Storage
// ============================================================================

const METRICS_STORAGE_KEY = 'zkusd_metrics';
const MAX_METRICS_PER_TYPE = 100;

interface MetricsStorage {
  webVitals: PerformanceMetric[];
  vaultOperations: (VaultOperationMetric & { timestamp: number })[];
  proverRequests: (ProverMetric & { timestamp: number })[];
  walletConnections: (WalletMetric & { timestamp: number })[];
}

function getMetricsStorage(): MetricsStorage {
  if (!IS_BROWSER) {
    return {
      webVitals: [],
      vaultOperations: [],
      proverRequests: [],
      walletConnections: [],
    };
  }

  try {
    const stored = localStorage.getItem(METRICS_STORAGE_KEY);
    if (stored) {
      return JSON.parse(stored);
    }
  } catch {
    // Storage error, return empty
  }

  return {
    webVitals: [],
    vaultOperations: [],
    proverRequests: [],
    walletConnections: [],
  };
}

function storeMetric<K extends keyof MetricsStorage>(
  type: K,
  metric: MetricsStorage[K][number]
): void {
  if (!IS_BROWSER) return;

  try {
    const storage = getMetricsStorage();
    // Type assertion needed due to generic array mutation
    (storage[type] as unknown[]).push(metric);

    // Keep only recent metrics
    if (storage[type].length > MAX_METRICS_PER_TYPE) {
      (storage[type] as unknown[]).splice(0, storage[type].length - MAX_METRICS_PER_TYPE);
    }

    localStorage.setItem(METRICS_STORAGE_KEY, JSON.stringify(storage));
  } catch {
    // Storage full or error, ignore
  }
}

/**
 * Get stored metrics for dashboard display
 */
export function getStoredMetrics(): MetricsStorage {
  return getMetricsStorage();
}

/**
 * Clear stored metrics
 */
export function clearStoredMetrics(): void {
  if (!IS_BROWSER) return;
  localStorage.removeItem(METRICS_STORAGE_KEY);
}

// ============================================================================
// Performance Utilities
// ============================================================================

/**
 * Create a performance timer
 */
export function createTimer(): {
  elapsed: () => number;
  stop: () => number;
} {
  const start = performance.now();
  return {
    elapsed: () => performance.now() - start,
    stop: () => performance.now() - start,
  };
}

/**
 * Measure async operation duration
 */
export async function measureAsync<T>(
  name: string,
  operation: () => Promise<T>
): Promise<{ result: T; duration: number }> {
  const start = performance.now();
  const result = await operation();
  const duration = performance.now() - start;

  if (!IS_PRODUCTION) {
    console.log(`[Perf] ${name}: ${duration.toFixed(2)}ms`);
  }

  return { result, duration };
}
