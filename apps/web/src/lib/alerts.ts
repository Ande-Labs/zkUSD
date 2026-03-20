/**
 * Protocol Alerting System
 *
 * Monitors protocol state and generates alerts for critical conditions:
 * - Liquidation risk (vault ICR < MCR)
 * - Price oracle failures
 * - Prover service downtime
 * - High error rates
 */

import { PROTOCOL } from './constants';

// ============================================================================
// Types
// ============================================================================

export type AlertSeverity = 'critical' | 'warning' | 'info';
export type AlertCategory =
  | 'liquidation'
  | 'oracle'
  | 'prover'
  | 'system'
  | 'vault'
  | 'stability_pool';

export interface Alert {
  id: string;
  severity: AlertSeverity;
  category: AlertCategory;
  title: string;
  message: string;
  timestamp: number;
  metadata?: Record<string, unknown>;
  resolved?: boolean;
  resolvedAt?: number;
}

export interface VaultState {
  id: string;
  collateral: bigint;
  debt: bigint;
  owner: string;
}

export interface ProtocolState {
  vaults: VaultState[];
  btcPriceUsd: number;
  totalDebt: bigint;
  totalCollateral: bigint;
  stabilityPoolBalance: bigint;
  lastOracleUpdate: number;
  proverStatus: 'healthy' | 'degraded' | 'down';
  errorRate: number; // 0-1, percentage of failed operations
}

export interface AlertConfig {
  /** Threshold below which vaults are considered at liquidation risk (basis points) */
  liquidationWarningThreshold?: number; // Default: 13000 (130%)
  /** Maximum age of oracle data before alert (ms) */
  oracleStaleThreshold?: number; // Default: 5 minutes
  /** Error rate threshold for system alert (0-1) */
  errorRateThreshold?: number; // Default: 0.1 (10%)
  /** Minimum stability pool coverage ratio */
  minStabilityPoolCoverage?: number; // Default: 0.5 (50%)
  /** Custom alert handler */
  onAlert?: (alert: Alert) => void;
}

// ============================================================================
// Constants
// ============================================================================

const DEFAULT_CONFIG: Required<AlertConfig> = {
  liquidationWarningThreshold: 13000, // 130% ICR warning threshold
  oracleStaleThreshold: 5 * 60 * 1000, // 5 minutes
  errorRateThreshold: 0.1, // 10% error rate
  minStabilityPoolCoverage: 0.5, // 50% of total debt
  onAlert: () => {},
};

// ============================================================================
// Alert Generation
// ============================================================================

let alertConfig: Required<AlertConfig> = { ...DEFAULT_CONFIG };
const activeAlerts: Map<string, Alert> = new Map();

/**
 * Configure the alerting system
 */
export function configureAlerts(config: AlertConfig): void {
  alertConfig = { ...DEFAULT_CONFIG, ...config };
}

/**
 * Generate a unique alert ID
 */
function generateAlertId(category: AlertCategory, key: string): string {
  return `${category}:${key}`;
}

/**
 * Create and emit an alert
 */
function createAlert(
  category: AlertCategory,
  key: string,
  severity: AlertSeverity,
  title: string,
  message: string,
  metadata?: Record<string, unknown>
): Alert {
  const id = generateAlertId(category, key);

  // Check if alert already exists and is not resolved
  const existing = activeAlerts.get(id);
  if (existing && !existing.resolved) {
    return existing;
  }

  const alert: Alert = {
    id,
    severity,
    category,
    title,
    message,
    timestamp: Date.now(),
    metadata,
  };

  activeAlerts.set(id, alert);
  alertConfig.onAlert(alert);

  return alert;
}

/**
 * Resolve an alert
 */
export function resolveAlert(id: string): void {
  const alert = activeAlerts.get(id);
  if (alert && !alert.resolved) {
    alert.resolved = true;
    alert.resolvedAt = Date.now();
  }
}

/**
 * Calculate Individual Collateral Ratio (ICR) in basis points
 */
function calculateICR(collateral: bigint, debt: bigint, btcPriceUsd: number): number {
  if (debt === 0n) return Number.MAX_SAFE_INTEGER;

  // collateral is in satoshis, debt is in zkUSD (8 decimals)
  // ICR = (collateral * btcPrice) / debt
  // Convert to basis points (* 10000)

  const collateralUsd = Number(collateral) * btcPriceUsd / 1e8; // sats to BTC to USD
  const debtUsd = Number(debt) / 1e8; // zkUSD to USD (1:1)

  return Math.floor((collateralUsd / debtUsd) * 10000);
}

// ============================================================================
// Check Functions
// ============================================================================

/**
 * Check for liquidation risk across all vaults
 */
function checkLiquidationRisk(state: ProtocolState): Alert[] {
  const alerts: Alert[] = [];
  const { liquidationWarningThreshold } = alertConfig;

  for (const vault of state.vaults) {
    const icr = calculateICR(vault.collateral, vault.debt, state.btcPriceUsd);

    // Critical: Below MCR (liquidatable)
    if (icr < PROTOCOL.MCR) {
      alerts.push(
        createAlert(
          'liquidation',
          vault.id,
          'critical',
          'Vault at Liquidation Risk',
          `Vault ${vault.id.slice(0, 8)} is below MCR (${(icr / 100).toFixed(1)}% < ${(PROTOCOL.MCR / 100).toFixed(1)}%)`,
          {
            vaultId: vault.id,
            icr,
            mcr: PROTOCOL.MCR,
            collateral: vault.collateral.toString(),
            debt: vault.debt.toString(),
            owner: vault.owner,
          }
        )
      );
    }
    // Warning: Approaching MCR
    else if (icr < liquidationWarningThreshold) {
      alerts.push(
        createAlert(
          'liquidation',
          vault.id,
          'warning',
          'Vault Approaching Liquidation',
          `Vault ${vault.id.slice(0, 8)} ICR is ${(icr / 100).toFixed(1)}%, approaching minimum ${(PROTOCOL.MCR / 100).toFixed(1)}%`,
          {
            vaultId: vault.id,
            icr,
            mcr: PROTOCOL.MCR,
            warningThreshold: liquidationWarningThreshold,
          }
        )
      );
    } else {
      // Vault is healthy, resolve any existing alerts
      resolveAlert(generateAlertId('liquidation', vault.id));
    }
  }

  return alerts;
}

/**
 * Check oracle freshness
 */
function checkOracleHealth(state: ProtocolState): Alert[] {
  const alerts: Alert[] = [];
  const { oracleStaleThreshold } = alertConfig;
  const oracleAge = Date.now() - state.lastOracleUpdate;

  if (oracleAge > oracleStaleThreshold * 2) {
    // Critical: Oracle data very stale
    alerts.push(
      createAlert(
        'oracle',
        'stale',
        'critical',
        'Oracle Data Critical',
        `Price oracle has not been updated for ${Math.floor(oracleAge / 60000)} minutes`,
        {
          lastUpdate: state.lastOracleUpdate,
          ageMs: oracleAge,
          threshold: oracleStaleThreshold,
        }
      )
    );
  } else if (oracleAge > oracleStaleThreshold) {
    // Warning: Oracle data stale
    alerts.push(
      createAlert(
        'oracle',
        'stale',
        'warning',
        'Oracle Data Stale',
        `Price oracle data is ${Math.floor(oracleAge / 60000)} minutes old`,
        {
          lastUpdate: state.lastOracleUpdate,
          ageMs: oracleAge,
        }
      )
    );
  } else {
    resolveAlert(generateAlertId('oracle', 'stale'));
  }

  // Check for zero or invalid price
  if (state.btcPriceUsd <= 0) {
    alerts.push(
      createAlert(
        'oracle',
        'invalid_price',
        'critical',
        'Invalid Oracle Price',
        'BTC price is zero or negative',
        { price: state.btcPriceUsd }
      )
    );
  } else {
    resolveAlert(generateAlertId('oracle', 'invalid_price'));
  }

  return alerts;
}

/**
 * Check prover service health
 */
function checkProverHealth(state: ProtocolState): Alert[] {
  const alerts: Alert[] = [];

  if (state.proverStatus === 'down') {
    alerts.push(
      createAlert(
        'prover',
        'status',
        'critical',
        'Prover Service Down',
        'The Charms prover service is not responding',
        { status: state.proverStatus }
      )
    );
  } else if (state.proverStatus === 'degraded') {
    alerts.push(
      createAlert(
        'prover',
        'status',
        'warning',
        'Prover Service Degraded',
        'The Charms prover service is experiencing issues',
        { status: state.proverStatus }
      )
    );
  } else {
    resolveAlert(generateAlertId('prover', 'status'));
  }

  return alerts;
}

/**
 * Check system error rates
 */
function checkErrorRates(state: ProtocolState): Alert[] {
  const alerts: Alert[] = [];
  const { errorRateThreshold } = alertConfig;

  if (state.errorRate > errorRateThreshold * 2) {
    alerts.push(
      createAlert(
        'system',
        'error_rate',
        'critical',
        'Critical Error Rate',
        `System error rate is ${(state.errorRate * 100).toFixed(1)}%`,
        { errorRate: state.errorRate, threshold: errorRateThreshold }
      )
    );
  } else if (state.errorRate > errorRateThreshold) {
    alerts.push(
      createAlert(
        'system',
        'error_rate',
        'warning',
        'Elevated Error Rate',
        `System error rate is ${(state.errorRate * 100).toFixed(1)}%`,
        { errorRate: state.errorRate }
      )
    );
  } else {
    resolveAlert(generateAlertId('system', 'error_rate'));
  }

  return alerts;
}

/**
 * Check stability pool coverage
 */
function checkStabilityPool(state: ProtocolState): Alert[] {
  const alerts: Alert[] = [];
  const { minStabilityPoolCoverage } = alertConfig;

  if (state.totalDebt === 0n) return alerts;

  const coverage = Number(state.stabilityPoolBalance) / Number(state.totalDebt);

  if (coverage < minStabilityPoolCoverage * 0.5) {
    alerts.push(
      createAlert(
        'stability_pool',
        'coverage',
        'critical',
        'Low Stability Pool Coverage',
        `Stability pool covers only ${(coverage * 100).toFixed(1)}% of total debt`,
        {
          coverage,
          poolBalance: state.stabilityPoolBalance.toString(),
          totalDebt: state.totalDebt.toString(),
        }
      )
    );
  } else if (coverage < minStabilityPoolCoverage) {
    alerts.push(
      createAlert(
        'stability_pool',
        'coverage',
        'warning',
        'Stability Pool Coverage Low',
        `Stability pool covers ${(coverage * 100).toFixed(1)}% of total debt`,
        { coverage }
      )
    );
  } else {
    resolveAlert(generateAlertId('stability_pool', 'coverage'));
  }

  return alerts;
}

// ============================================================================
// Main API
// ============================================================================

/**
 * Check all alert conditions for the given protocol state
 *
 * @example
 * const alerts = checkAlertConditions({
 *   vaults: [{ id: '...', collateral: 100000n, debt: 50000n, owner: '...' }],
 *   btcPriceUsd: 65000,
 *   totalDebt: 1000000n,
 *   totalCollateral: 5000000n,
 *   stabilityPoolBalance: 500000n,
 *   lastOracleUpdate: Date.now() - 60000,
 *   proverStatus: 'healthy',
 *   errorRate: 0.02,
 * });
 */
export function checkAlertConditions(state: ProtocolState): Alert[] {
  const alerts: Alert[] = [];

  alerts.push(...checkLiquidationRisk(state));
  alerts.push(...checkOracleHealth(state));
  alerts.push(...checkProverHealth(state));
  alerts.push(...checkErrorRates(state));
  alerts.push(...checkStabilityPool(state));

  return alerts;
}

/**
 * Get all active (unresolved) alerts
 */
export function getActiveAlerts(): Alert[] {
  return Array.from(activeAlerts.values()).filter((a) => !a.resolved);
}

/**
 * Get alerts by severity
 */
export function getAlertsBySeverity(severity: AlertSeverity): Alert[] {
  return getActiveAlerts().filter((a) => a.severity === severity);
}

/**
 * Get alerts by category
 */
export function getAlertsByCategory(category: AlertCategory): Alert[] {
  return getActiveAlerts().filter((a) => a.category === category);
}

/**
 * Clear all alerts (for testing)
 */
export function clearAllAlerts(): void {
  activeAlerts.clear();
}

/**
 * Check if there are any critical alerts
 */
export function hasCriticalAlerts(): boolean {
  return getAlertsBySeverity('critical').length > 0;
}

/**
 * Get alert summary counts
 */
export function getAlertSummary(): {
  critical: number;
  warning: number;
  info: number;
  total: number;
} {
  const active = getActiveAlerts();
  return {
    critical: active.filter((a) => a.severity === 'critical').length,
    warning: active.filter((a) => a.severity === 'warning').length,
    info: active.filter((a) => a.severity === 'info').length,
    total: active.length,
  };
}

// ============================================================================
// Alert Formatters
// ============================================================================

/**
 * Format alert for display
 */
export function formatAlert(alert: Alert): string {
  const severityEmoji = {
    critical: '[CRITICAL]',
    warning: '[WARNING]',
    info: '[INFO]',
  };

  const time = new Date(alert.timestamp).toISOString();
  return `${severityEmoji[alert.severity]} ${time} - ${alert.title}: ${alert.message}`;
}

/**
 * Format alerts for webhook payload (e.g., Slack, Discord)
 */
export function formatAlertsForWebhook(alerts: Alert[]): {
  text: string;
  blocks: Array<{
    type: string;
    text?: { type: string; text: string };
  }>;
} {
  if (alerts.length === 0) {
    return { text: 'No alerts', blocks: [] };
  }

  const critical = alerts.filter((a) => a.severity === 'critical');
  const warnings = alerts.filter((a) => a.severity === 'warning');

  let text = `zkUSD Protocol Alerts: ${critical.length} critical, ${warnings.length} warnings`;

  const blocks = [
    {
      type: 'header',
      text: { type: 'plain_text', text: 'zkUSD Protocol Alerts' },
    },
    ...alerts.slice(0, 10).map((alert) => ({
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `*${alert.severity.toUpperCase()}* - ${alert.title}\n${alert.message}`,
      },
    })),
  ];

  if (alerts.length > 10) {
    blocks.push({
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `_...and ${alerts.length - 10} more alerts_`,
      },
    });
  }

  return { text, blocks };
}

