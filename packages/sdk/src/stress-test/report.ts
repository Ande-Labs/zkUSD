/**
 * Report Generator for zkUSD Stress Tests
 *
 * Generates comprehensive markdown reports with metrics,
 * charts, analysis, and recommendations.
 */

import type { StressTestResult, InvariantViolation, PricePoint } from './runner';
import type {
  StressMetrics,
  LatencyMetrics,
  ActionBreakdown,
  TimeSeriesData,
} from './metrics';
import { calculateSLOCompliance, detectAnomalies, compareMetrics } from './metrics';

// ============================================================================
// Types
// ============================================================================

export interface ReportOptions {
  /** Include ASCII charts */
  includeCharts: boolean;
  /** Include detailed action breakdown */
  includeActionBreakdown: boolean;
  /** Include recommendations */
  includeRecommendations: boolean;
  /** Include time series data */
  includeTimeSeries: boolean;
  /** Baseline metrics for comparison (optional) */
  baseline?: StressMetrics;
  /** SLO configuration for compliance check */
  slo?: {
    maxP99Latency: number;
    maxErrorRate: number;
    minThroughput: number;
  };
}

export interface ReportResult {
  markdown: string;
  summary: {
    passed: boolean;
    score: number; // 0-100
    criticalIssues: number;
    warnings: number;
    recommendations: string[];
  };
}

// ============================================================================
// Default Configuration
// ============================================================================

const DEFAULT_OPTIONS: ReportOptions = {
  includeCharts: true,
  includeActionBreakdown: true,
  includeRecommendations: true,
  includeTimeSeries: true,
  slo: {
    maxP99Latency: 1000, // 1 second
    maxErrorRate: 0.05, // 5%
    minThroughput: 5, // 5 actions/sec minimum
  },
};

// ============================================================================
// Report Generator
// ============================================================================

export class ReportGenerator {
  private options: ReportOptions;

  constructor(options: Partial<ReportOptions> = {}) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
  }

  /**
   * Generate a comprehensive markdown report
   */
  generate(result: StressTestResult): ReportResult {
    const sections: string[] = [];
    const recommendations: string[] = [];
    let criticalIssues = 0;
    let warnings = 0;

    // Header
    sections.push(this.generateHeader(result));

    // Executive Summary
    sections.push(this.generateExecutiveSummary(result));

    // Performance Metrics
    sections.push(this.generatePerformanceSection(result.metrics));

    // Invariant Violations
    const violationAnalysis = this.analyzeViolations(result.invariantViolations);
    sections.push(this.generateViolationsSection(result.invariantViolations));
    criticalIssues += violationAnalysis.critical;
    warnings += violationAnalysis.warnings;
    recommendations.push(...violationAnalysis.recommendations);

    // Action Breakdown
    if (this.options.includeActionBreakdown) {
      sections.push(this.generateActionBreakdownSection(result.metrics.actionBreakdown));
    }

    // Time Series & Charts
    if (this.options.includeCharts && this.options.includeTimeSeries) {
      sections.push(this.generateChartsSection(result));
    }

    // Price History Analysis
    sections.push(this.generatePriceAnalysisSection(result.priceHistory));

    // Error Analysis
    if (result.errors.length > 0) {
      sections.push(this.generateErrorSection(result.errors));
    }

    // SLO Compliance
    if (this.options.slo) {
      const sloSection = this.generateSLOSection(result.metrics, this.options.slo);
      sections.push(sloSection.markdown);
      if (!sloSection.compliant) {
        warnings++;
        recommendations.push(...sloSection.recommendations);
      }
    }

    // Baseline Comparison
    if (this.options.baseline) {
      const comparison = this.generateComparisonSection(result.metrics, this.options.baseline);
      sections.push(comparison.markdown);
      if (comparison.regression) {
        warnings++;
        recommendations.push('Performance regression detected. Investigate recent changes.');
      }
    }

    // Recommendations
    if (this.options.includeRecommendations) {
      recommendations.push(...this.generateRecommendations(result));
      sections.push(this.formatRecommendations(recommendations));
    }

    // Footer
    sections.push(this.generateFooter(result));

    // Calculate score
    const score = this.calculateScore(result, criticalIssues, warnings);

    return {
      markdown: sections.join('\n\n'),
      summary: {
        passed: result.passed && criticalIssues === 0,
        score,
        criticalIssues,
        warnings,
        recommendations,
      },
    };
  }

  /**
   * Generate reports for multiple test results
   */
  generateSuiteReport(results: StressTestResult[]): ReportResult {
    const sections: string[] = [];
    let totalCritical = 0;
    let totalWarnings = 0;
    const allRecommendations: string[] = [];

    // Suite Header
    sections.push('# zkUSD Stress Test Suite Report');
    sections.push(`\nGenerated: ${new Date().toISOString()}`);
    sections.push(`\nTotal Scenarios: ${results.length}`);

    // Summary Table
    sections.push('\n## Suite Summary\n');
    sections.push('| Scenario | Result | Duration | Actions | Errors | P95 Latency |');
    sections.push('|----------|--------|----------|---------|--------|-------------|');

    for (const result of results) {
      const status = result.passed ? 'PASS' : 'FAIL';
      sections.push(
        `| ${result.name} | ${status} | ${this.formatDuration(result.duration)} | ` +
        `${result.totalActions} | ${result.failedActions} | ${result.metrics.latency.p95.toFixed(1)}ms |`
      );
    }

    // Individual Results
    sections.push('\n---\n');
    for (const result of results) {
      const report = this.generate(result);
      sections.push(report.markdown);
      sections.push('\n---\n');
      totalCritical += report.summary.criticalIssues;
      totalWarnings += report.summary.warnings;
      allRecommendations.push(...report.summary.recommendations);
    }

    // Deduplicate recommendations
    const uniqueRecommendations = [...new Set(allRecommendations)];

    const passedCount = results.filter((r) => r.passed).length;
    const suiteScore = Math.round((passedCount / results.length) * 100);

    return {
      markdown: sections.join('\n'),
      summary: {
        passed: passedCount === results.length && totalCritical === 0,
        score: suiteScore,
        criticalIssues: totalCritical,
        warnings: totalWarnings,
        recommendations: uniqueRecommendations,
      },
    };
  }

  // ============================================================================
  // Section Generators
  // ============================================================================

  private generateHeader(result: StressTestResult): string {
    const status = result.passed ? 'PASSED' : 'FAILED';
    const emoji = result.passed ? '' : ''; // No emojis per project rules

    return `# Stress Test Report: ${result.name}

**Status:** ${status}
**Generated:** ${new Date().toISOString()}
**Duration:** ${this.formatDuration(result.duration)}`;
  }

  private generateExecutiveSummary(result: StressTestResult): string {
    const criticalViolations = result.invariantViolations.filter(
      (v) => v.severity === 'critical'
    );

    return `## Executive Summary

| Metric | Value |
|--------|-------|
| Total Actions | ${result.totalActions.toLocaleString()} |
| Successful Actions | ${result.metrics.successfulActions.toLocaleString()} |
| Failed Actions | ${result.failedActions.toLocaleString()} |
| Error Rate | ${(result.metrics.errorRate * 100).toFixed(2)}% |
| Avg Latency | ${result.metrics.latency.avg.toFixed(2)}ms |
| P95 Latency | ${result.metrics.latency.p95.toFixed(2)}ms |
| Throughput | ${result.metrics.throughput.actionsPerSecond.toFixed(2)} actions/sec |
| Critical Violations | ${criticalViolations.length} |
| Total Violations | ${result.invariantViolations.length} |`;
  }

  private generatePerformanceSection(metrics: StressMetrics): string {
    const latency = metrics.latency;
    const throughput = metrics.throughput;

    return `## Performance Metrics

### Latency Distribution

| Percentile | Latency (ms) |
|------------|--------------|
| Min | ${latency.min.toFixed(2)} |
| P50 (Median) | ${latency.p50.toFixed(2)} |
| P75 | ${latency.p75.toFixed(2)} |
| P90 | ${latency.p90.toFixed(2)} |
| P95 | ${latency.p95.toFixed(2)} |
| P99 | ${latency.p99.toFixed(2)} |
| Max | ${latency.max.toFixed(2)} |
| Std Dev | ${latency.stdDev.toFixed(2)} |

### Throughput

| Metric | Value |
|--------|-------|
| Average | ${throughput.actionsPerSecond.toFixed(2)} actions/sec |
| Successful | ${throughput.successfulActionsPerSecond.toFixed(2)} actions/sec |
| Peak | ${throughput.peakActionsPerSecond.toFixed(2)} actions/sec |`;
  }

  private generateViolationsSection(violations: InvariantViolation[]): string {
    if (violations.length === 0) {
      return `## Invariant Violations

No invariant violations detected.`;
    }

    const critical = violations.filter((v) => v.severity === 'critical');
    const warnings = violations.filter((v) => v.severity === 'warning');
    const info = violations.filter((v) => v.severity === 'info');

    let section = `## Invariant Violations

**Total Violations:** ${violations.length}
- Critical: ${critical.length}
- Warning: ${warnings.length}
- Info: ${info.length}

### Violation Details

| Timestamp | Invariant | Severity | Description |
|-----------|-----------|----------|-------------|`;

    for (const violation of violations.slice(0, 20)) {
      // Show first 20
      const time = new Date(violation.timestamp).toISOString();
      section += `\n| ${time} | ${violation.invariant} | ${violation.severity} | ${violation.description} |`;
    }

    if (violations.length > 20) {
      section += `\n\n*...and ${violations.length - 20} more violations*`;
    }

    return section;
  }

  private generateActionBreakdownSection(breakdown: ActionBreakdown[]): string {
    if (breakdown.length === 0) {
      return '## Action Breakdown\n\nNo actions recorded.';
    }

    let section = `## Action Breakdown

| Action | Count | Success | Failed | Rate | Avg Latency | P95 Latency |
|--------|-------|---------|--------|------|-------------|-------------|`;

    for (const action of breakdown) {
      section += `\n| ${action.action} | ${action.count} | ${action.successCount} | ` +
        `${action.failureCount} | ${(action.successRate * 100).toFixed(1)}% | ` +
        `${action.latencyMetrics.avg.toFixed(1)}ms | ${action.latencyMetrics.p95.toFixed(1)}ms |`;
    }

    return section;
  }

  private generateChartsSection(result: StressTestResult): string {
    const timeSeries = result.metrics.timeSeries;

    if (timeSeries.timestamps.length === 0) {
      return '## Time Series\n\nNo time series data available.';
    }

    // Generate ASCII charts
    const throughputChart = this.generateAsciiChart(
      'Throughput (actions/sec)',
      timeSeries.throughputSeries,
      40,
      10
    );

    const latencyChart = this.generateAsciiChart(
      'Latency (ms)',
      timeSeries.latencySeries,
      40,
      10
    );

    const errorChart = this.generateAsciiChart(
      'Errors',
      timeSeries.errorSeries,
      40,
      10
    );

    return `## Time Series Analysis

### Throughput Over Time

\`\`\`
${throughputChart}
\`\`\`

### Latency Over Time

\`\`\`
${latencyChart}
\`\`\`

### Errors Over Time

\`\`\`
${errorChart}
\`\`\``;
  }

  private generatePriceAnalysisSection(priceHistory: PricePoint[]): string {
    if (priceHistory.length === 0) {
      return '## Price Analysis\n\nNo price data recorded.';
    }

    const prices = priceHistory.map((p) => Number(p.price) / 100_000_000);
    const startPrice = prices[0];
    const endPrice = prices[prices.length - 1];
    const minPrice = Math.min(...prices);
    const maxPrice = Math.max(...prices);
    const priceChange = ((endPrice - startPrice) / startPrice) * 100;

    const priceChart = this.generateAsciiChart('BTC Price (USD)', prices, 40, 10);

    return `## Price Analysis

| Metric | Value |
|--------|-------|
| Start Price | $${startPrice.toLocaleString()} |
| End Price | $${endPrice.toLocaleString()} |
| Min Price | $${minPrice.toLocaleString()} |
| Max Price | $${maxPrice.toLocaleString()} |
| Price Change | ${priceChange >= 0 ? '+' : ''}${priceChange.toFixed(2)}% |

### Price Chart

\`\`\`
${priceChart}
\`\`\``;
  }

  private generateErrorSection(
    errors: Array<{ timestamp: number; action: string; error: string }>
  ): string {
    // Group errors by type
    const errorCounts: Record<string, number> = {};
    for (const err of errors) {
      errorCounts[err.error] = (errorCounts[err.error] ?? 0) + 1;
    }

    let section = `## Error Analysis

### Error Distribution

| Error Type | Count |
|------------|-------|`;

    const sortedErrors = Object.entries(errorCounts)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 10); // Top 10 errors

    for (const [error, count] of sortedErrors) {
      section += `\n| ${error.slice(0, 50)}${error.length > 50 ? '...' : ''} | ${count} |`;
    }

    return section;
  }

  private generateSLOSection(
    metrics: StressMetrics,
    slo: { maxP99Latency: number; maxErrorRate: number; minThroughput: number }
  ): { markdown: string; compliant: boolean; recommendations: string[] } {
    const compliance = calculateSLOCompliance(metrics, slo);
    const recommendations: string[] = [];

    let section = `## SLO Compliance

| SLO | Target | Actual | Status |
|-----|--------|--------|--------|`;

    section +=
      `\n| P99 Latency | <${slo.maxP99Latency}ms | ${metrics.latency.p99.toFixed(1)}ms | ` +
      `${compliance.details.latencyCompliant ? 'PASS' : 'FAIL'} |`;
    section +=
      `\n| Error Rate | <${(slo.maxErrorRate * 100).toFixed(1)}% | ${(metrics.errorRate * 100).toFixed(2)}% | ` +
      `${compliance.details.errorRateCompliant ? 'PASS' : 'FAIL'} |`;
    section +=
      `\n| Throughput | >${slo.minThroughput}/sec | ${metrics.throughput.actionsPerSecond.toFixed(1)}/sec | ` +
      `${compliance.details.throughputCompliant ? 'PASS' : 'FAIL'} |`;

    section += `\n\n**Overall SLO Compliance:** ${compliance.compliant ? 'PASS' : 'FAIL'}`;

    if (!compliance.details.latencyCompliant) {
      recommendations.push(
        `Reduce P99 latency from ${metrics.latency.p99.toFixed(1)}ms to <${slo.maxP99Latency}ms`
      );
    }
    if (!compliance.details.errorRateCompliant) {
      recommendations.push(
        `Reduce error rate from ${(metrics.errorRate * 100).toFixed(2)}% to <${(slo.maxErrorRate * 100).toFixed(1)}%`
      );
    }
    if (!compliance.details.throughputCompliant) {
      recommendations.push(
        `Increase throughput from ${metrics.throughput.actionsPerSecond.toFixed(1)}/sec to >${slo.minThroughput}/sec`
      );
    }

    return {
      markdown: section,
      compliant: compliance.compliant,
      recommendations,
    };
  }

  private generateComparisonSection(
    current: StressMetrics,
    baseline: StressMetrics
  ): { markdown: string; regression: boolean } {
    const comparison = compareMetrics(baseline, current);

    const latencyIcon = comparison.latencyChange <= 0 ? 'v' : '^';
    const throughputIcon = comparison.throughputChange >= 0 ? '^' : 'v';
    const errorIcon = comparison.errorRateChange <= 0 ? 'v' : '^';

    const section = `## Baseline Comparison

| Metric | Baseline | Current | Change |
|--------|----------|---------|--------|
| Avg Latency | ${baseline.latency.avg.toFixed(1)}ms | ${current.latency.avg.toFixed(1)}ms | ${comparison.latencyChange >= 0 ? '+' : ''}${comparison.latencyChange.toFixed(1)}% ${latencyIcon} |
| Throughput | ${baseline.throughput.actionsPerSecond.toFixed(1)}/s | ${current.throughput.actionsPerSecond.toFixed(1)}/s | ${comparison.throughputChange >= 0 ? '+' : ''}${comparison.throughputChange.toFixed(1)}% ${throughputIcon} |
| Error Rate | ${(baseline.errorRate * 100).toFixed(2)}% | ${(current.errorRate * 100).toFixed(2)}% | ${comparison.errorRateChange >= 0 ? '+' : ''}${(comparison.errorRateChange * 100).toFixed(2)}pp ${errorIcon} |

**Regression Detected:** ${comparison.regression ? 'Yes' : 'No'}`;

    return {
      markdown: section,
      regression: comparison.regression,
    };
  }

  private generateRecommendations(result: StressTestResult): string[] {
    const recommendations: string[] = [];

    // High error rate
    if (result.metrics.errorRate > 0.05) {
      recommendations.push(
        'High error rate detected. Review error logs and investigate root causes.'
      );
    }

    // High latency
    if (result.metrics.latency.p95 > 500) {
      recommendations.push(
        'High P95 latency detected. Consider optimizing critical paths or adding caching.'
      );
    }

    // Latency variance
    if (result.metrics.latency.stdDev > result.metrics.latency.avg * 0.5) {
      recommendations.push(
        'High latency variance detected. Investigate inconsistent performance patterns.'
      );
    }

    // Low throughput
    if (result.metrics.throughput.actionsPerSecond < 1) {
      recommendations.push(
        'Very low throughput detected. Consider parallelization or removing bottlenecks.'
      );
    }

    // Invariant violations
    const criticalViolations = result.invariantViolations.filter(
      (v) => v.severity === 'critical'
    );
    if (criticalViolations.length > 0) {
      recommendations.push(
        `${criticalViolations.length} critical invariant violations require immediate attention.`
      );
    }

    // Anomalies in time series
    const anomalies = detectAnomalies(result.metrics.timeSeries);
    if (anomalies.latencyAnomalies.length > 3) {
      recommendations.push(
        'Multiple latency spikes detected. Review system resources during test.'
      );
    }
    if (anomalies.throughputAnomalies.length > 3) {
      recommendations.push(
        'Multiple throughput drops detected. Investigate potential resource contention.'
      );
    }

    return recommendations;
  }

  private formatRecommendations(recommendations: string[]): string {
    if (recommendations.length === 0) {
      return '## Recommendations\n\nNo specific recommendations at this time.';
    }

    let section = '## Recommendations\n';
    for (let i = 0; i < recommendations.length; i++) {
      section += `\n${i + 1}. ${recommendations[i]}`;
    }
    return section;
  }

  private generateFooter(result: StressTestResult): string {
    const memory = result.metrics.memoryUsage;
    let memoryInfo = '';
    if (memory) {
      memoryInfo = `\n**Memory Usage:**
- Heap Used: ${this.formatBytes(memory.heapUsed)}
- Heap Total: ${this.formatBytes(memory.heapTotal)}
- RSS: ${this.formatBytes(memory.rss)}`;
    }

    return `---

## Test Environment
${memoryInfo}
**Test Duration:** ${this.formatDuration(result.duration)}
**Total Actions:** ${result.totalActions.toLocaleString()}

---
*Report generated by zkUSD Stress Test Framework*`;
  }

  // ============================================================================
  // Helper Methods
  // ============================================================================

  private analyzeViolations(violations: InvariantViolation[]): {
    critical: number;
    warnings: number;
    recommendations: string[];
  } {
    const critical = violations.filter((v) => v.severity === 'critical').length;
    const warnings = violations.filter((v) => v.severity === 'warning').length;
    const recommendations: string[] = [];

    // Group by invariant
    const byInvariant: Record<string, number> = {};
    for (const v of violations) {
      byInvariant[v.invariant] = (byInvariant[v.invariant] ?? 0) + 1;
    }

    // Generate recommendations for frequent violations
    for (const [invariant, count] of Object.entries(byInvariant)) {
      if (count > 5) {
        recommendations.push(
          `Invariant ${invariant} violated ${count} times. Review related logic.`
        );
      }
    }

    return { critical, warnings, recommendations };
  }

  private calculateScore(
    result: StressTestResult,
    criticalIssues: number,
    warnings: number
  ): number {
    let score = 100;

    // Deduct for critical issues (major penalty)
    score -= criticalIssues * 20;

    // Deduct for warnings (minor penalty)
    score -= warnings * 5;

    // Deduct for high error rate
    score -= Math.min(30, result.metrics.errorRate * 100);

    // Deduct for high latency (P95 > 1000ms)
    if (result.metrics.latency.p95 > 1000) {
      score -= 10;
    }

    // Deduct for low throughput
    if (result.metrics.throughput.actionsPerSecond < 5) {
      score -= 10;
    }

    return Math.max(0, Math.min(100, Math.round(score)));
  }

  private generateAsciiChart(
    title: string,
    values: number[],
    width: number,
    height: number
  ): string {
    if (values.length === 0) {
      return `${title}\n(No data)`;
    }

    const min = Math.min(...values);
    const max = Math.max(...values);
    const range = max - min || 1;

    // Sample values to fit width
    const sampledValues: number[] = [];
    const step = Math.max(1, Math.floor(values.length / width));
    for (let i = 0; i < values.length; i += step) {
      sampledValues.push(values[i]);
    }

    // Build chart
    const lines: string[] = [];
    lines.push(`${title} (min: ${min.toFixed(1)}, max: ${max.toFixed(1)})`);
    lines.push('');

    for (let row = height - 1; row >= 0; row--) {
      const threshold = min + (range * (row + 1)) / height;
      let line = '';
      for (let col = 0; col < Math.min(sampledValues.length, width); col++) {
        const value = sampledValues[col];
        const normalizedValue = min + (range * row) / height;
        if (value >= normalizedValue && value < threshold) {
          line += '*';
        } else if (value >= threshold) {
          line += '|';
        } else {
          line += ' ';
        }
      }
      const label = threshold.toFixed(0).padStart(8);
      lines.push(`${label} |${line}`);
    }

    // X-axis
    lines.push('         +' + '-'.repeat(Math.min(sampledValues.length, width)));
    lines.push(`         0${' '.repeat(Math.min(sampledValues.length, width) - 5)}${values.length}`);

    return lines.join('\n');
  }

  private formatDuration(ms: number): string {
    if (ms < 1000) return `${ms}ms`;
    if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
    const minutes = Math.floor(ms / 60000);
    const seconds = ((ms % 60000) / 1000).toFixed(0);
    return `${minutes}m ${seconds}s`;
  }

  private formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes}B`;
    if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)}KB`;
    if (bytes < 1073741824) return `${(bytes / 1048576).toFixed(1)}MB`;
    return `${(bytes / 1073741824).toFixed(2)}GB`;
  }
}

// ============================================================================
// Export Functions
// ============================================================================

/**
 * Generate a quick summary report
 */
export function generateQuickReport(result: StressTestResult): string {
  const status = result.passed ? 'PASSED' : 'FAILED';
  return `
Stress Test: ${result.name}
Status: ${status}
Duration: ${(result.duration / 1000).toFixed(1)}s
Actions: ${result.totalActions} (${result.failedActions} failed)
Error Rate: ${(result.metrics.errorRate * 100).toFixed(2)}%
Latency (P95): ${result.metrics.latency.p95.toFixed(1)}ms
Throughput: ${result.metrics.throughput.actionsPerSecond.toFixed(1)} actions/sec
Violations: ${result.invariantViolations.length}
`.trim();
}

/**
 * Export report to JSON format
 */
export function exportToJSON(result: StressTestResult): string {
  return JSON.stringify(
    {
      name: result.name,
      passed: result.passed,
      duration: result.duration,
      totalActions: result.totalActions,
      failedActions: result.failedActions,
      metrics: {
        latency: result.metrics.latency,
        throughput: result.metrics.throughput,
        errorRate: result.metrics.errorRate,
      },
      invariantViolations: result.invariantViolations.length,
      timestamp: new Date().toISOString(),
    },
    null,
    2
  );
}
