/**
 * Metrics Collector for zkUSD Stress Tests
 *
 * Collects, aggregates, and analyzes performance metrics during stress tests.
 * Provides latency percentiles, throughput calculations, and error tracking.
 */

// ============================================================================
// Types
// ============================================================================

export interface ActionMetric {
  action: string;
  success: boolean;
  latency: number; // milliseconds
  timestamp: number;
  error?: string;
}

export interface LatencyMetrics {
  avg: number;
  min: number;
  max: number;
  p50: number;
  p75: number;
  p90: number;
  p95: number;
  p99: number;
  stdDev: number;
}

export interface ThroughputMetrics {
  actionsPerSecond: number;
  successfulActionsPerSecond: number;
  peakActionsPerSecond: number;
  bytesPerSecond?: number;
}

export interface ActionBreakdown {
  action: string;
  count: number;
  successCount: number;
  failureCount: number;
  successRate: number;
  latencyMetrics: LatencyMetrics;
}

export interface StressMetrics {
  /** Total actions executed */
  totalActions: number;
  /** Number of successful actions */
  successfulActions: number;
  /** Number of failed actions */
  failedActions: number;
  /** Overall error rate (0-1) */
  errorRate: number;
  /** Overall latency statistics */
  latency: LatencyMetrics;
  /** Throughput statistics */
  throughput: ThroughputMetrics;
  /** Per-action breakdown */
  actionBreakdown: ActionBreakdown[];
  /** Test duration in ms */
  duration: number;
  /** Memory usage snapshot (if available) */
  memoryUsage?: MemoryUsageSnapshot;
  /** Time series data for charting */
  timeSeries: TimeSeriesData;
}

export interface MemoryUsageSnapshot {
  heapUsed: number;
  heapTotal: number;
  external: number;
  rss: number;
}

export interface TimeSeriesData {
  /** Timestamps for data points */
  timestamps: number[];
  /** Actions per second at each timestamp */
  throughputSeries: number[];
  /** Average latency at each timestamp */
  latencySeries: number[];
  /** Error count at each timestamp */
  errorSeries: number[];
  /** Bucket duration in ms */
  bucketDuration: number;
}

export interface GasMetrics {
  totalGasUsed: bigint;
  avgGasPerAction: bigint;
  maxGasPerAction: bigint;
  gasEfficiency: number;
}

// ============================================================================
// Metrics Collector Implementation
// ============================================================================

export class MetricsCollector {
  private actions: ActionMetric[] = [];
  private startTime: number = Date.now();
  private lastSampleTime: number = Date.now();
  private timeSeriesBuckets: Map<number, ActionMetric[]> = new Map();
  private bucketDuration: number = 1000; // 1 second buckets

  /**
   * Record an action metric
   */
  recordAction(metric: ActionMetric): void {
    this.actions.push(metric);

    // Add to time series bucket
    const bucketKey = Math.floor(metric.timestamp / this.bucketDuration) * this.bucketDuration;
    if (!this.timeSeriesBuckets.has(bucketKey)) {
      this.timeSeriesBuckets.set(bucketKey, []);
    }
    this.timeSeriesBuckets.get(bucketKey)!.push(metric);
  }

  /**
   * Record multiple actions at once
   */
  recordActions(metrics: ActionMetric[]): void {
    for (const metric of metrics) {
      this.recordAction(metric);
    }
  }

  /**
   * Get current metrics snapshot
   */
  getMetrics(): StressMetrics {
    const duration = Date.now() - this.startTime;

    if (this.actions.length === 0) {
      return this.emptyMetrics(duration);
    }

    const successfulActions = this.actions.filter((a) => a.success);
    const failedActions = this.actions.filter((a) => !a.success);
    const allLatencies = this.actions.map((a) => a.latency);
    const successLatencies = successfulActions.map((a) => a.latency);

    return {
      totalActions: this.actions.length,
      successfulActions: successfulActions.length,
      failedActions: failedActions.length,
      errorRate: this.actions.length > 0 ? failedActions.length / this.actions.length : 0,
      latency: this.calculateLatencyMetrics(allLatencies),
      throughput: this.calculateThroughput(duration),
      actionBreakdown: this.getActionBreakdown(),
      duration,
      memoryUsage: this.getMemoryUsage(),
      timeSeries: this.getTimeSeriesData(),
    };
  }

  /**
   * Get metrics for a specific action type
   */
  getActionMetrics(actionType: string): ActionBreakdown | null {
    const actionMetrics = this.actions.filter((a) => a.action === actionType);
    if (actionMetrics.length === 0) return null;

    const successful = actionMetrics.filter((a) => a.success);
    const latencies = actionMetrics.map((a) => a.latency);

    return {
      action: actionType,
      count: actionMetrics.length,
      successCount: successful.length,
      failureCount: actionMetrics.length - successful.length,
      successRate: successful.length / actionMetrics.length,
      latencyMetrics: this.calculateLatencyMetrics(latencies),
    };
  }

  /**
   * Get all unique action types
   */
  getActionTypes(): string[] {
    return [...new Set(this.actions.map((a) => a.action))];
  }

  /**
   * Get error summary
   */
  getErrorSummary(): Record<string, number> {
    const errors: Record<string, number> = {};
    for (const action of this.actions) {
      if (action.error) {
        errors[action.error] = (errors[action.error] ?? 0) + 1;
      }
    }
    return errors;
  }

  /**
   * Get raw actions for custom analysis
   */
  getRawActions(): ActionMetric[] {
    return [...this.actions];
  }

  /**
   * Reset metrics
   */
  reset(): void {
    this.actions = [];
    this.startTime = Date.now();
    this.lastSampleTime = Date.now();
    this.timeSeriesBuckets.clear();
  }

  // ============================================================================
  // Private Methods
  // ============================================================================

  private emptyMetrics(duration: number): StressMetrics {
    return {
      totalActions: 0,
      successfulActions: 0,
      failedActions: 0,
      errorRate: 0,
      latency: {
        avg: 0,
        min: 0,
        max: 0,
        p50: 0,
        p75: 0,
        p90: 0,
        p95: 0,
        p99: 0,
        stdDev: 0,
      },
      throughput: {
        actionsPerSecond: 0,
        successfulActionsPerSecond: 0,
        peakActionsPerSecond: 0,
      },
      actionBreakdown: [],
      duration,
      timeSeries: {
        timestamps: [],
        throughputSeries: [],
        latencySeries: [],
        errorSeries: [],
        bucketDuration: this.bucketDuration,
      },
    };
  }

  private calculateLatencyMetrics(latencies: number[]): LatencyMetrics {
    if (latencies.length === 0) {
      return {
        avg: 0,
        min: 0,
        max: 0,
        p50: 0,
        p75: 0,
        p90: 0,
        p95: 0,
        p99: 0,
        stdDev: 0,
      };
    }

    const sorted = [...latencies].sort((a, b) => a - b);
    const sum = sorted.reduce((a, b) => a + b, 0);
    const avg = sum / sorted.length;

    // Calculate standard deviation
    const squareDiffs = sorted.map((value) => Math.pow(value - avg, 2));
    const avgSquareDiff = squareDiffs.reduce((a, b) => a + b, 0) / sorted.length;
    const stdDev = Math.sqrt(avgSquareDiff);

    return {
      avg,
      min: sorted[0],
      max: sorted[sorted.length - 1],
      p50: this.percentile(sorted, 50),
      p75: this.percentile(sorted, 75),
      p90: this.percentile(sorted, 90),
      p95: this.percentile(sorted, 95),
      p99: this.percentile(sorted, 99),
      stdDev,
    };
  }

  private percentile(sortedArray: number[], p: number): number {
    if (sortedArray.length === 0) return 0;
    if (sortedArray.length === 1) return sortedArray[0];

    const index = (p / 100) * (sortedArray.length - 1);
    const lower = Math.floor(index);
    const upper = Math.ceil(index);
    const fraction = index - lower;

    if (lower === upper) {
      return sortedArray[lower];
    }

    return sortedArray[lower] * (1 - fraction) + sortedArray[upper] * fraction;
  }

  private calculateThroughput(duration: number): ThroughputMetrics {
    const durationSeconds = duration / 1000;
    const successfulActions = this.actions.filter((a) => a.success).length;

    // Calculate peak throughput from time series
    let peakActionsPerSecond = 0;
    for (const [_, bucket] of this.timeSeriesBuckets) {
      const bucketThroughput = bucket.length / (this.bucketDuration / 1000);
      if (bucketThroughput > peakActionsPerSecond) {
        peakActionsPerSecond = bucketThroughput;
      }
    }

    return {
      actionsPerSecond: durationSeconds > 0 ? this.actions.length / durationSeconds : 0,
      successfulActionsPerSecond: durationSeconds > 0 ? successfulActions / durationSeconds : 0,
      peakActionsPerSecond,
    };
  }

  private getActionBreakdown(): ActionBreakdown[] {
    const actionTypes = this.getActionTypes();
    const breakdown: ActionBreakdown[] = [];

    for (const actionType of actionTypes) {
      const metrics = this.getActionMetrics(actionType);
      if (metrics) {
        breakdown.push(metrics);
      }
    }

    // Sort by count descending
    breakdown.sort((a, b) => b.count - a.count);

    return breakdown;
  }

  private getMemoryUsage(): MemoryUsageSnapshot | undefined {
    // Only available in Node.js environment
    if (typeof process !== 'undefined' && process.memoryUsage) {
      const usage = process.memoryUsage();
      return {
        heapUsed: usage.heapUsed,
        heapTotal: usage.heapTotal,
        external: usage.external,
        rss: usage.rss,
      };
    }
    return undefined;
  }

  private getTimeSeriesData(): TimeSeriesData {
    const timestamps: number[] = [];
    const throughputSeries: number[] = [];
    const latencySeries: number[] = [];
    const errorSeries: number[] = [];

    // Sort bucket keys
    const sortedBuckets = [...this.timeSeriesBuckets.entries()].sort(
      ([a], [b]) => a - b
    );

    for (const [timestamp, bucket] of sortedBuckets) {
      timestamps.push(timestamp);

      // Throughput for this bucket
      const bucketThroughput = bucket.length / (this.bucketDuration / 1000);
      throughputSeries.push(bucketThroughput);

      // Average latency for this bucket
      const bucketLatencies = bucket.map((a) => a.latency);
      const avgLatency = bucketLatencies.length > 0
        ? bucketLatencies.reduce((a, b) => a + b, 0) / bucketLatencies.length
        : 0;
      latencySeries.push(avgLatency);

      // Error count for this bucket
      const errorCount = bucket.filter((a) => !a.success).length;
      errorSeries.push(errorCount);
    }

    return {
      timestamps,
      throughputSeries,
      latencySeries,
      errorSeries,
      bucketDuration: this.bucketDuration,
    };
  }
}

// ============================================================================
// Metrics Analysis Utilities
// ============================================================================

/**
 * Calculate Service Level Objective (SLO) compliance
 */
export function calculateSLOCompliance(
  metrics: StressMetrics,
  slo: {
    maxP99Latency: number;
    maxErrorRate: number;
    minThroughput: number;
  }
): {
  compliant: boolean;
  details: {
    latencyCompliant: boolean;
    errorRateCompliant: boolean;
    throughputCompliant: boolean;
  };
} {
  const latencyCompliant = metrics.latency.p99 <= slo.maxP99Latency;
  const errorRateCompliant = metrics.errorRate <= slo.maxErrorRate;
  const throughputCompliant = metrics.throughput.actionsPerSecond >= slo.minThroughput;

  return {
    compliant: latencyCompliant && errorRateCompliant && throughputCompliant,
    details: {
      latencyCompliant,
      errorRateCompliant,
      throughputCompliant,
    },
  };
}

/**
 * Detect anomalies in time series data
 */
export function detectAnomalies(
  timeSeries: TimeSeriesData,
  stdDevThreshold: number = 2
): {
  latencyAnomalies: number[];
  throughputAnomalies: number[];
  errorSpikes: number[];
} {
  const latencyAnomalies: number[] = [];
  const throughputAnomalies: number[] = [];
  const errorSpikes: number[] = [];

  // Calculate means and std devs
  const latencyMean = mean(timeSeries.latencySeries);
  const latencyStdDev = stdDev(timeSeries.latencySeries);
  const throughputMean = mean(timeSeries.throughputSeries);
  const throughputStdDev = stdDev(timeSeries.throughputSeries);

  for (let i = 0; i < timeSeries.timestamps.length; i++) {
    const timestamp = timeSeries.timestamps[i];

    // Check for latency anomalies (too high)
    if (timeSeries.latencySeries[i] > latencyMean + stdDevThreshold * latencyStdDev) {
      latencyAnomalies.push(timestamp);
    }

    // Check for throughput anomalies (too low)
    if (timeSeries.throughputSeries[i] < throughputMean - stdDevThreshold * throughputStdDev) {
      throughputAnomalies.push(timestamp);
    }

    // Check for error spikes
    if (timeSeries.errorSeries[i] > 0) {
      errorSpikes.push(timestamp);
    }
  }

  return {
    latencyAnomalies,
    throughputAnomalies,
    errorSpikes,
  };
}

/**
 * Compare two stress test results
 */
export function compareMetrics(
  baseline: StressMetrics,
  current: StressMetrics
): {
  latencyChange: number; // percentage
  throughputChange: number; // percentage
  errorRateChange: number; // absolute change
  regression: boolean;
} {
  const latencyChange = baseline.latency.avg > 0
    ? ((current.latency.avg - baseline.latency.avg) / baseline.latency.avg) * 100
    : 0;

  const throughputChange = baseline.throughput.actionsPerSecond > 0
    ? ((current.throughput.actionsPerSecond - baseline.throughput.actionsPerSecond) /
      baseline.throughput.actionsPerSecond) * 100
    : 0;

  const errorRateChange = current.errorRate - baseline.errorRate;

  // Regression if latency increased >10%, throughput decreased >10%, or error rate increased >0.01
  const regression =
    latencyChange > 10 ||
    throughputChange < -10 ||
    errorRateChange > 0.01;

  return {
    latencyChange,
    throughputChange,
    errorRateChange,
    regression,
  };
}

// Helper functions
function mean(arr: number[]): number {
  if (arr.length === 0) return 0;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

function stdDev(arr: number[]): number {
  if (arr.length === 0) return 0;
  const m = mean(arr);
  const squareDiffs = arr.map((value) => Math.pow(value - m, 2));
  return Math.sqrt(mean(squareDiffs));
}

// ============================================================================
// Gas Metrics Collector (for on-chain operations)
// ============================================================================

export class GasMetricsCollector {
  private gasUsage: bigint[] = [];

  recordGasUsed(gas: bigint): void {
    this.gasUsage.push(gas);
  }

  getMetrics(): GasMetrics {
    if (this.gasUsage.length === 0) {
      return {
        totalGasUsed: 0n,
        avgGasPerAction: 0n,
        maxGasPerAction: 0n,
        gasEfficiency: 0,
      };
    }

    const total = this.gasUsage.reduce((a, b) => a + b, 0n);
    const max = this.gasUsage.reduce((a, b) => (a > b ? a : b), 0n);
    const avg = total / BigInt(this.gasUsage.length);

    return {
      totalGasUsed: total,
      avgGasPerAction: avg,
      maxGasPerAction: max,
      gasEfficiency: max > 0n ? Number(avg * 100n / max) / 100 : 0,
    };
  }

  reset(): void {
    this.gasUsage = [];
  }
}
