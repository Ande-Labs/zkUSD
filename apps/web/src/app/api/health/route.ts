import { NextResponse } from 'next/server';

// ============================================================================
// Types
// ============================================================================

interface ServiceCheck {
  name: string;
  displayName: string;
  status: 'pass' | 'fail' | 'warn';
  responseTime?: number;
  message?: string;
  endpoint?: string;
}

interface UptimeEntry {
  timestamp: number;
  status: 'pass' | 'fail' | 'warn';
}

interface SystemMetrics {
  memoryUsage: {
    heapUsed: number;
    heapTotal: number;
    external: number;
    rss: number;
  };
  uptime: number;
  nodeVersion: string;
}

interface AlertSummary {
  critical: number;
  warning: number;
  info: number;
}

interface HealthStatus {
  status: 'healthy' | 'degraded' | 'unhealthy';
  timestamp: number;
  version: string;
  environment: string;
  checks: ServiceCheck[];
  system: SystemMetrics;
  alerts: AlertSummary;
  uptime: {
    bitcoin_api: UptimeEntry[];
    charms_prover: UptimeEntry[];
    price_api: UptimeEntry[];
  };
}

// ============================================================================
// Configuration
// ============================================================================

const PROVER_ENDPOINTS = [
  'https://v11.charms.dev/spells/prove',
  'https://v9.charms.dev/spells/prove',
];

const TIMEOUT_MS = 5000;
const SLOW_THRESHOLD_MS = 2000;
const ORACLE_STALE_THRESHOLD_MS = 5 * 60 * 1000; // 5 minutes

// ============================================================================
// In-memory Storage
// ============================================================================

const uptimeHistory: {
  bitcoin_api: UptimeEntry[];
  charms_prover: UptimeEntry[];
  price_api: UptimeEntry[];
} = {
  bitcoin_api: [],
  charms_prover: [],
  price_api: [],
};

const MAX_HISTORY_ENTRIES = 24;

// Track last oracle update for freshness check
let lastOracleUpdate = Date.now();
let lastOraclePrice: number | null = null;

// Track error counts for rate calculation
const errorCounts = {
  total: 0,
  errors: 0,
  windowStart: Date.now(),
};

function recordUptime(
  service: keyof typeof uptimeHistory,
  status: 'pass' | 'fail' | 'warn'
): void {
  const now = Date.now();
  const lastEntry = uptimeHistory[service][uptimeHistory[service].length - 1];

  const thirtyMinutes = 30 * 60 * 1000;
  if (!lastEntry || now - lastEntry.timestamp > thirtyMinutes || lastEntry.status !== status) {
    uptimeHistory[service].push({ timestamp: now, status });

    if (uptimeHistory[service].length > MAX_HISTORY_ENTRIES) {
      uptimeHistory[service] = uptimeHistory[service].slice(-MAX_HISTORY_ENTRIES);
    }
  }

  // Track errors for rate calculation
  errorCounts.total++;
  if (status === 'fail') {
    errorCounts.errors++;
  }

  // Reset window every hour
  if (now - errorCounts.windowStart > 60 * 60 * 1000) {
    errorCounts.total = 1;
    errorCounts.errors = status === 'fail' ? 1 : 0;
    errorCounts.windowStart = now;
  }
}

// ============================================================================
// Service Checks
// ============================================================================

async function checkBitcoinApi(): Promise<{
  status: 'pass' | 'fail' | 'warn';
  responseTime: number;
  message?: string;
}> {
  const start = Date.now();
  try {
    const response = await fetch('https://mempool.space/testnet4/api/blocks/tip/height', {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });

    const responseTime = Date.now() - start;

    if (response.ok) {
      const height = await response.text();
      const status: 'pass' | 'warn' = responseTime > SLOW_THRESHOLD_MS ? 'warn' : 'pass';
      return {
        status,
        responseTime,
        message: `Block height: ${height}`,
      };
    }

    return {
      status: 'fail',
      responseTime,
      message: `HTTP ${response.status}`,
    };
  } catch (error) {
    return {
      status: 'fail',
      responseTime: Date.now() - start,
      message: error instanceof Error ? error.message : 'Connection failed',
    };
  }
}

async function checkCharmsProver(): Promise<{
  status: 'pass' | 'fail' | 'warn';
  responseTime: number;
  message?: string;
  activeEndpoint?: string;
}> {
  const results: Array<{
    endpoint: string;
    status: 'pass' | 'fail' | 'warn';
    responseTime: number;
  }> = [];

  // Check all prover endpoints in parallel
  await Promise.all(
    PROVER_ENDPOINTS.map(async (endpoint) => {
      const start = Date.now();
      try {
        const response = await fetch(endpoint, {
          method: 'OPTIONS',
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });

        const responseTime = Date.now() - start;
        const isUp = response.ok || response.status === 405 || response.status === 400;

        results.push({
          endpoint,
          status: isUp ? (responseTime > SLOW_THRESHOLD_MS ? 'warn' : 'pass') : 'fail',
          responseTime,
        });
      } catch {
        results.push({
          endpoint,
          status: 'fail',
          responseTime: Date.now() - start,
        });
      }
    })
  );

  // Determine overall status - healthy if at least one endpoint is up
  const healthyEndpoints = results.filter((r) => r.status !== 'fail');
  const bestEndpoint = healthyEndpoints.sort((a, b) => a.responseTime - b.responseTime)[0];

  if (healthyEndpoints.length === 0) {
    return {
      status: 'fail',
      responseTime: Math.min(...results.map((r) => r.responseTime)),
      message: `All ${PROVER_ENDPOINTS.length} endpoints unreachable`,
    };
  }

  if (healthyEndpoints.length < PROVER_ENDPOINTS.length) {
    return {
      status: 'warn',
      responseTime: bestEndpoint.responseTime,
      message: `${healthyEndpoints.length}/${PROVER_ENDPOINTS.length} endpoints available`,
      activeEndpoint: bestEndpoint.endpoint,
    };
  }

  return {
    status: bestEndpoint.status,
    responseTime: bestEndpoint.responseTime,
    message: `All ${PROVER_ENDPOINTS.length} endpoints healthy`,
    activeEndpoint: bestEndpoint.endpoint,
  };
}

async function checkPriceApi(): Promise<{
  status: 'pass' | 'fail' | 'warn';
  responseTime: number;
  message?: string;
  price?: number;
  freshness?: number;
}> {
  const start = Date.now();
  try {
    const response = await fetch(
      'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd',
      {
        signal: AbortSignal.timeout(TIMEOUT_MS),
      }
    );

    const responseTime = Date.now() - start;

    if (response.ok) {
      const data = (await response.json()) as { bitcoin?: { usd?: number } };
      const price = data.bitcoin?.usd;

      if (price && price > 0) {
        lastOracleUpdate = Date.now();
        lastOraclePrice = price;

        const status: 'pass' | 'warn' = responseTime > SLOW_THRESHOLD_MS ? 'warn' : 'pass';
        return {
          status,
          responseTime,
          message: `BTC: $${price.toLocaleString()}`,
          price,
          freshness: 0,
        };
      }

      return {
        status: 'warn',
        responseTime,
        message: 'Invalid price data received',
      };
    }

    // Check freshness of last known price
    const freshness = Date.now() - lastOracleUpdate;
    if (lastOraclePrice && freshness < ORACLE_STALE_THRESHOLD_MS) {
      return {
        status: 'warn',
        responseTime,
        message: `Using cached price: $${lastOraclePrice.toLocaleString()} (${Math.floor(freshness / 1000)}s old)`,
        price: lastOraclePrice,
        freshness,
      };
    }

    return {
      status: 'fail',
      responseTime,
      message: `HTTP ${response.status} - no cached price available`,
    };
  } catch (error) {
    // Check if we have a recent cached price
    const freshness = Date.now() - lastOracleUpdate;
    if (lastOraclePrice && freshness < ORACLE_STALE_THRESHOLD_MS) {
      return {
        status: 'warn',
        responseTime: Date.now() - start,
        message: `Using cached price: $${lastOraclePrice.toLocaleString()} (${Math.floor(freshness / 1000)}s old)`,
        price: lastOraclePrice,
        freshness,
      };
    }

    return {
      status: 'fail',
      responseTime: Date.now() - start,
      message: error instanceof Error ? error.message : 'Connection failed',
    };
  }
}

function getSystemMetrics(): SystemMetrics {
  const memUsage = process.memoryUsage();

  return {
    memoryUsage: {
      heapUsed: Math.round(memUsage.heapUsed / 1024 / 1024), // MB
      heapTotal: Math.round(memUsage.heapTotal / 1024 / 1024), // MB
      external: Math.round(memUsage.external / 1024 / 1024), // MB
      rss: Math.round(memUsage.rss / 1024 / 1024), // MB
    },
    uptime: Math.round(process.uptime()),
    nodeVersion: process.version,
  };
}

function calculateAlertSummary(checks: ServiceCheck[]): AlertSummary {
  let critical = 0;
  let warning = 0;

  for (const check of checks) {
    if (check.status === 'fail') {
      // Bitcoin API and Prover failures are critical
      if (check.name === 'bitcoin_api' || check.name === 'charms_prover') {
        critical++;
      } else {
        warning++;
      }
    } else if (check.status === 'warn') {
      warning++;
    }
  }

  // Check error rate
  const errorRate = errorCounts.total > 0 ? errorCounts.errors / errorCounts.total : 0;
  if (errorRate > 0.2) {
    critical++;
  } else if (errorRate > 0.1) {
    warning++;
  }

  // Check memory usage (> 90% heap is critical)
  const memUsage = process.memoryUsage();
  const heapUsageRatio = memUsage.heapUsed / memUsage.heapTotal;
  if (heapUsageRatio > 0.9) {
    critical++;
  } else if (heapUsageRatio > 0.8) {
    warning++;
  }

  return { critical, warning, info: 0 };
}

// ============================================================================
// Route Handler
// ============================================================================

/**
 * GET /api/health
 *
 * Comprehensive health check endpoint returning:
 * - Service connectivity status (Bitcoin API, Prover, Oracle)
 * - System metrics (memory, uptime)
 * - Alert summary
 * - Historical uptime data
 */
export async function GET(): Promise<NextResponse<HealthStatus>> {
  const [bitcoinApi, charmsProver, priceApi] = await Promise.all([
    checkBitcoinApi(),
    checkCharmsProver(),
    checkPriceApi(),
  ]);

  // Record uptime for each service
  recordUptime('bitcoin_api', bitcoinApi.status);
  recordUptime('charms_prover', charmsProver.status);
  recordUptime('price_api', priceApi.status);

  const checks: ServiceCheck[] = [
    {
      name: 'bitcoin_api',
      displayName: 'Bitcoin API',
      endpoint: 'mempool.space',
      ...bitcoinApi,
    },
    {
      name: 'charms_prover',
      displayName: 'Charms Prover',
      endpoint: PROVER_ENDPOINTS[0],
      ...charmsProver,
    },
    {
      name: 'price_api',
      displayName: 'Price Oracle',
      endpoint: 'api.coingecko.com',
      ...priceApi,
    },
  ];

  // Determine overall status
  const hasFail = checks.some((c) => c.status === 'fail');
  const hasWarn = checks.some((c) => c.status === 'warn');

  let status: HealthStatus['status'] = 'healthy';
  if (hasFail) {
    status = 'unhealthy';
  } else if (hasWarn) {
    status = 'degraded';
  }

  const systemMetrics = getSystemMetrics();
  const alerts = calculateAlertSummary(checks);

  // Escalate to unhealthy if there are critical alerts
  if (alerts.critical > 0 && status !== 'unhealthy') {
    status = 'unhealthy';
  }

  const healthStatus: HealthStatus = {
    status,
    timestamp: Date.now(),
    version: process.env.npm_package_version || '0.1.0',
    environment: process.env.NODE_ENV || 'development',
    checks,
    system: systemMetrics,
    alerts,
    uptime: {
      bitcoin_api: [...uptimeHistory.bitcoin_api],
      charms_prover: [...uptimeHistory.charms_prover],
      price_api: [...uptimeHistory.price_api],
    },
  };

  // Return appropriate HTTP status code
  const httpStatus = status === 'healthy' ? 200 : status === 'degraded' ? 200 : 503;

  return NextResponse.json(healthStatus, {
    status: httpStatus,
    headers: {
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      'X-Health-Status': status,
    },
  });
}

/**
 * HEAD /api/health
 *
 * Lightweight health check for load balancers
 */
export async function HEAD(): Promise<NextResponse> {
  // Quick check - just verify the service is running
  const isHealthy = true; // Could add quick checks here

  return new NextResponse(null, {
    status: isHealthy ? 200 : 503,
    headers: {
      'X-Health-Status': isHealthy ? 'healthy' : 'unhealthy',
    },
  });
}
