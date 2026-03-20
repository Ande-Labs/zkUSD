/**
 * Protocol Metrics Tracking
 *
 * Lightweight metrics collection for zkUSD operations.
 * Designed for easy integration with external monitoring systems.
 */

// ============================================================================
// Types
// ============================================================================

export type VaultOperationType = 'open' | 'close' | 'adjust' | 'liquidate' | 'redeem';
export type StabilityPoolOperationType = 'deposit' | 'withdraw' | 'claim';

export interface MetricEvent {
  name: string;
  value: number;
  tags: Record<string, string>;
  timestamp: number;
}

export interface MetricsConfig {
  /** Enable console logging of metrics */
  debug?: boolean;
  /** Custom metric handler for external systems */
  onMetric?: (event: MetricEvent) => void;
}

// ============================================================================
// Configuration
// ============================================================================

let config: MetricsConfig = {
  debug: process.env.NODE_ENV === 'development',
};

/**
 * Configure metrics tracking
 */
export function configureMetrics(newConfig: Partial<MetricsConfig>): void {
  config = { ...config, ...newConfig };
}

// ============================================================================
// Internal Helpers
// ============================================================================

function emit(event: MetricEvent): void {
  if (config.debug) {
    const tagsStr = Object.entries(event.tags)
      .map(([k, v]) => `${k}=${v}`)
      .join(', ');
    console.log(`[Metric] ${event.name}: ${event.value} {${tagsStr}}`);
  }

  if (config.onMetric) {
    config.onMetric(event);
  }
}

function createMetricEvent(
  name: string,
  value: number,
  tags: Record<string, string> = {}
): MetricEvent {
  return {
    name,
    value,
    tags,
    timestamp: Date.now(),
  };
}

// ============================================================================
// Public Metrics API
// ============================================================================

export const metrics = {
  /**
   * Track vault operation duration and outcome
   *
   * @example
   * metrics.trackVaultOperation('open', 15000, true);
   * metrics.trackVaultOperation('close', 2500, false, 'INSUFFICIENT_BALANCE');
   */
  trackVaultOperation(
    type: VaultOperationType,
    duration: number,
    success: boolean = true,
    errorCode?: string
  ): void {
    const tags: Record<string, string> = {
      type,
      success: String(success),
    };
    if (errorCode) {
      tags.error = errorCode;
    }

    emit(createMetricEvent('vault_operation_duration_ms', duration, tags));

    // Also emit a counter for success/failure rate tracking
    emit(
      createMetricEvent('vault_operation_total', 1, {
        type,
        status: success ? 'success' : 'failure',
      })
    );
  },

  /**
   * Track prover service latency
   *
   * @example
   * metrics.trackProverLatency('https://v11.charms.dev/spells/prove', 12000);
   */
  trackProverLatency(
    endpoint: string,
    duration: number,
    success: boolean = true,
    retries: number = 0
  ): void {
    // Extract hostname for tag
    let host = 'unknown';
    try {
      host = new URL(endpoint).hostname;
    } catch {
      // Invalid URL, use as-is
      host = endpoint;
    }

    emit(
      createMetricEvent('prover_request_duration_ms', duration, {
        endpoint: host,
        success: String(success),
        retries: String(retries),
      })
    );

    // Track retry rate
    if (retries > 0) {
      emit(
        createMetricEvent('prover_retry_total', retries, {
          endpoint: host,
        })
      );
    }
  },

  /**
   * Track wallet connection attempts
   *
   * @example
   * metrics.trackWalletConnection('xverse', true);
   * metrics.trackWalletConnection('unisat', false);
   */
  trackWalletConnection(
    wallet: string,
    success: boolean,
    duration?: number
  ): void {
    emit(
      createMetricEvent('wallet_connection_total', 1, {
        wallet,
        status: success ? 'success' : 'failure',
      })
    );

    if (duration !== undefined) {
      emit(
        createMetricEvent('wallet_connection_duration_ms', duration, {
          wallet,
          success: String(success),
        })
      );
    }
  },

  /**
   * Track stability pool operations
   */
  trackStabilityPoolOperation(
    type: StabilityPoolOperationType,
    duration: number,
    success: boolean = true,
    amount?: bigint
  ): void {
    emit(
      createMetricEvent('stability_pool_operation_duration_ms', duration, {
        type,
        success: String(success),
      })
    );

    if (amount !== undefined && success) {
      emit(
        createMetricEvent('stability_pool_operation_amount', Number(amount), {
          type,
        })
      );
    }
  },

  /**
   * Track oracle price fetch latency
   */
  trackOracleFetch(
    source: string,
    duration: number,
    success: boolean = true,
    price?: number
  ): void {
    emit(
      createMetricEvent('oracle_fetch_duration_ms', duration, {
        source,
        success: String(success),
      })
    );

    if (price !== undefined && success) {
      emit(
        createMetricEvent('oracle_btc_price_usd', price, {
          source,
        })
      );
    }
  },

  /**
   * Track API endpoint latency
   */
  trackApiLatency(
    endpoint: string,
    method: string,
    duration: number,
    statusCode: number
  ): void {
    emit(
      createMetricEvent('api_request_duration_ms', duration, {
        endpoint,
        method,
        status: String(statusCode),
        status_class: `${Math.floor(statusCode / 100)}xx`,
      })
    );
  },

  /**
   * Track transaction broadcast
   */
  trackTransaction(
    type: 'commit' | 'spell' | 'funding',
    success: boolean,
    txid?: string
  ): void {
    emit(
      createMetricEvent('transaction_broadcast_total', 1, {
        type,
        status: success ? 'success' : 'failure',
      })
    );
  },

  /**
   * Track liquidation events (critical for protocol monitoring)
   */
  trackLiquidation(
    vaultId: string,
    collateralRecovered: bigint,
    debtCleared: bigint,
    liquidatorBonus: bigint
  ): void {
    emit(createMetricEvent('liquidation_total', 1, {}));

    emit(
      createMetricEvent('liquidation_collateral_recovered', Number(collateralRecovered), {
        vault_id: vaultId.slice(0, 8),
      })
    );

    emit(
      createMetricEvent('liquidation_debt_cleared', Number(debtCleared), {
        vault_id: vaultId.slice(0, 8),
      })
    );
  },

  /**
   * Track collateral ratio distribution (for protocol health)
   */
  trackCollateralRatio(
    vaultId: string,
    icr: number, // In basis points (e.g., 15000 = 150%)
    status: 'safe' | 'warning' | 'critical'
  ): void {
    emit(
      createMetricEvent('vault_collateral_ratio_bps', icr, {
        vault_id: vaultId.slice(0, 8),
        status,
      })
    );
  },

  /**
   * Generic timing helper for wrapping async operations
   */
  async time<T>(
    metricName: string,
    operation: () => Promise<T>,
    tags: Record<string, string> = {}
  ): Promise<T> {
    const start = performance.now();
    let success = true;

    try {
      const result = await operation();
      return result;
    } catch (error) {
      success = false;
      throw error;
    } finally {
      const duration = performance.now() - start;
      emit(
        createMetricEvent(metricName, duration, {
          ...tags,
          success: String(success),
        })
      );
    }
  },

  /**
   * Record a custom gauge value
   */
  gauge(name: string, value: number, tags: Record<string, string> = {}): void {
    emit(createMetricEvent(name, value, tags));
  },

  /**
   * Increment a counter
   */
  increment(name: string, tags: Record<string, string> = {}, amount: number = 1): void {
    emit(createMetricEvent(name, amount, tags));
  },
};

// ============================================================================
// Metric Aggregation (for dashboard)
// ============================================================================

interface AggregatedMetrics {
  vaultOperations: {
    total: number;
    successRate: number;
    avgDuration: number;
    byType: Record<VaultOperationType, { count: number; avgDuration: number }>;
  };
  prover: {
    total: number;
    successRate: number;
    avgDuration: number;
    avgRetries: number;
  };
  walletConnections: {
    total: number;
    successRate: number;
    byWallet: Record<string, { attempts: number; successes: number }>;
  };
}

const metricsBuffer: MetricEvent[] = [];
const BUFFER_MAX_SIZE = 1000;

/**
 * Get aggregated metrics from buffer
 */
export function getAggregatedMetrics(): AggregatedMetrics {
  const vaultOps = metricsBuffer.filter(
    (m) => m.name === 'vault_operation_duration_ms'
  );
  const proverOps = metricsBuffer.filter(
    (m) => m.name === 'prover_request_duration_ms'
  );
  const walletOps = metricsBuffer.filter(
    (m) => m.name === 'wallet_connection_total'
  );

  // Vault operations
  const vaultByType: AggregatedMetrics['vaultOperations']['byType'] = {
    open: { count: 0, avgDuration: 0 },
    close: { count: 0, avgDuration: 0 },
    adjust: { count: 0, avgDuration: 0 },
    liquidate: { count: 0, avgDuration: 0 },
    redeem: { count: 0, avgDuration: 0 },
  };

  const vaultSuccesses = vaultOps.filter((m) => m.tags.success === 'true');

  for (const op of vaultOps) {
    const type = op.tags.type as VaultOperationType;
    if (type && vaultByType[type]) {
      vaultByType[type].count++;
      vaultByType[type].avgDuration += op.value;
    }
  }

  // Calculate averages
  for (const type of Object.keys(vaultByType) as VaultOperationType[]) {
    if (vaultByType[type].count > 0) {
      vaultByType[type].avgDuration /= vaultByType[type].count;
    }
  }

  // Prover metrics
  const proverSuccesses = proverOps.filter((m) => m.tags.success === 'true');
  const totalRetries = proverOps.reduce(
    (sum, m) => sum + Number(m.tags.retries || 0),
    0
  );

  // Wallet metrics
  const walletByName: AggregatedMetrics['walletConnections']['byWallet'] = {};
  for (const op of walletOps) {
    const wallet = op.tags.wallet;
    if (!walletByName[wallet]) {
      walletByName[wallet] = { attempts: 0, successes: 0 };
    }
    walletByName[wallet].attempts++;
    if (op.tags.status === 'success') {
      walletByName[wallet].successes++;
    }
  }

  return {
    vaultOperations: {
      total: vaultOps.length,
      successRate:
        vaultOps.length > 0 ? vaultSuccesses.length / vaultOps.length : 1,
      avgDuration:
        vaultOps.length > 0
          ? vaultOps.reduce((sum, m) => sum + m.value, 0) / vaultOps.length
          : 0,
      byType: vaultByType,
    },
    prover: {
      total: proverOps.length,
      successRate:
        proverOps.length > 0 ? proverSuccesses.length / proverOps.length : 1,
      avgDuration:
        proverOps.length > 0
          ? proverOps.reduce((sum, m) => sum + m.value, 0) / proverOps.length
          : 0,
      avgRetries: proverOps.length > 0 ? totalRetries / proverOps.length : 0,
    },
    walletConnections: {
      total: walletOps.length,
      successRate:
        walletOps.length > 0
          ? walletOps.filter((m) => m.tags.status === 'success').length /
            walletOps.length
          : 1,
      byWallet: walletByName,
    },
  };
}

/**
 * Clear metrics buffer
 */
export function clearMetricsBuffer(): void {
  metricsBuffer.length = 0;
}

// Enable buffering for aggregation
configureMetrics({
  onMetric: (event) => {
    metricsBuffer.push(event);
    if (metricsBuffer.length > BUFFER_MAX_SIZE) {
      metricsBuffer.shift();
    }
  },
});

export type { AggregatedMetrics };
