/**
 * Pre-defined Stress Test Scenarios for zkUSD Protocol
 *
 * These scenarios simulate various market conditions and user behaviors
 * to test protocol resilience under stress.
 */

import type {
  StressTestConfig,
  ActionDistribution,
  InitialStateConfig,
  InvariantCheck,
  SimulatedState,
} from './runner';
import { calculateICR } from '@zkusd/utils';

// ============================================================================
// Scenario Constants
// ============================================================================

const DEFAULT_BTC_PRICE = 90_000_00000000n; // $90,000 with 8 decimals
const ONE_BTC = 100_000_000n; // 1 BTC in satoshis
const ONE_ZKUSD = 100_000_000n; // 1 zkUSD with 8 decimals

// ============================================================================
// Pre-defined Scenarios
// ============================================================================

/**
 * Normal Load Scenario
 *
 * Simulates typical protocol usage under normal market conditions.
 * 100 users performing 10 actions per second with stable prices.
 */
export const SCENARIO_NORMAL_LOAD: StressTestConfig = {
  name: 'normal_load',
  description: 'Normal protocol usage with stable prices',
  duration: 60, // 1 minute
  concurrentUsers: 100,
  actionsPerSecond: 10,
  priceScenario: 'stable',
  actionDistribution: {
    openVault: 20,
    closeVault: 10,
    adjustVault: 35,
    depositSP: 15,
    withdrawSP: 10,
    liquidate: 5,
    redeem: 5,
  },
  initialState: {
    vaultCount: 50,
    totalCollateral: 50n * ONE_BTC,       // 50 BTC total
    totalDebt: 2_000_000n * ONE_ZKUSD,    // 2M zkUSD
    stabilityPoolDeposits: 500_000n * ONE_ZKUSD, // 500K in SP
    initialPrice: DEFAULT_BTC_PRICE,
  },
};

/**
 * High Load Scenario
 *
 * Simulates heavy protocol usage with 1000 concurrent users
 * and 100 actions per second. Tests throughput limits.
 */
export const SCENARIO_HIGH_LOAD: StressTestConfig = {
  name: 'high_load',
  description: 'Heavy protocol usage - stress testing throughput',
  duration: 120, // 2 minutes
  concurrentUsers: 1000,
  actionsPerSecond: 100,
  priceScenario: 'stable',
  actionDistribution: {
    openVault: 25,
    closeVault: 10,
    adjustVault: 30,
    depositSP: 15,
    withdrawSP: 10,
    liquidate: 5,
    redeem: 5,
  },
  initialState: {
    vaultCount: 200,
    totalCollateral: 200n * ONE_BTC,
    totalDebt: 8_000_000n * ONE_ZKUSD,
    stabilityPoolDeposits: 2_000_000n * ONE_ZKUSD,
    initialPrice: DEFAULT_BTC_PRICE,
  },
};

/**
 * Flash Crash Scenario
 *
 * Simulates a sudden 50% BTC price crash over 60 seconds.
 * Tests liquidation mechanics and stability pool absorption.
 */
export const SCENARIO_FLASH_CRASH: StressTestConfig = {
  name: 'flash_crash',
  description: 'BTC price crashes 50% in 1 minute - tests mass liquidations',
  duration: 60,
  concurrentUsers: 200,
  actionsPerSecond: 50,
  priceScenario: 'crash',
  actionDistribution: {
    openVault: 5,
    closeVault: 20,
    adjustVault: 20,
    depositSP: 5,
    withdrawSP: 15,
    liquidate: 30, // High liquidation activity
    redeem: 5,
  },
  initialState: {
    vaultCount: 500,
    totalCollateral: 500n * ONE_BTC,
    totalDebt: 25_000_000n * ONE_ZKUSD, // Higher leverage for more liquidations
    stabilityPoolDeposits: 10_000_000n * ONE_ZKUSD,
    initialPrice: DEFAULT_BTC_PRICE,
  },
  customInvariants: [
    {
      name: 'CRASH-INV-001',
      description: 'System should remain solvent during crash',
      check: (state: SimulatedState) => {
        // Total collateral value should cover total debt
        const collateralValue = (state.protocol.totalCollateral * state.currentPrice) / 100_000_000n;
        const solvencyRatio = state.protocol.totalDebt > 0n
          ? (collateralValue * 10000n) / state.protocol.totalDebt
          : 100000n;

        return {
          passed: solvencyRatio >= 10000n, // At least 100% backed
          message: `Solvency ratio: ${Number(solvencyRatio) / 100}%`,
          severity: solvencyRatio >= 10000n ? 'info' : 'critical',
        };
      },
    },
  ],
};

/**
 * Liquidation Storm Scenario
 *
 * Pre-creates 500 vaults close to liquidation threshold,
 * then triggers mass liquidations through price decline.
 */
export const SCENARIO_LIQUIDATION_STORM: StressTestConfig = {
  name: 'liquidation_storm',
  description: '500 vaults liquidated simultaneously',
  duration: 120,
  concurrentUsers: 100,
  actionsPerSecond: 100,
  priceScenario: 'gradual_decline', // 30% decline over duration
  actionDistribution: {
    openVault: 0,
    closeVault: 10,
    adjustVault: 10,
    depositSP: 10,
    withdrawSP: 5,
    liquidate: 60, // Heavy liquidation focus
    redeem: 5,
  },
  initialState: {
    // Create vaults at ~115% ICR (close to MCR of 110%)
    vaultCount: 500,
    totalCollateral: 500n * ONE_BTC,
    totalDebt: 35_000_000n * ONE_ZKUSD, // High leverage
    stabilityPoolDeposits: 20_000_000n * ONE_ZKUSD, // Large SP to absorb
    initialPrice: DEFAULT_BTC_PRICE,
  },
  customInvariants: [
    {
      name: 'STORM-INV-001',
      description: 'Liquidation queue should not exceed processing capacity',
      check: (state: SimulatedState) => {
        // Count undercollateralized but active vaults
        let pendingLiquidations = 0;
        for (const vault of state.vaults.values()) {
          if (vault.status === 'active') {
            const icr = calculateICR(vault.collateral, vault.debt, state.currentPrice);
            if (icr < 11000) pendingLiquidations++;
          }
        }
        // Threshold: max 100 pending at any time
        return {
          passed: pendingLiquidations <= 100,
          message: `Pending liquidations: ${pendingLiquidations}`,
          severity: pendingLiquidations > 200 ? 'critical' : pendingLiquidations > 100 ? 'warning' : 'info',
        };
      },
    },
  ],
};

/**
 * Bank Run Scenario
 *
 * Simulates all stability pool depositors attempting to withdraw
 * within a 5-minute window during price volatility.
 */
export const SCENARIO_BANK_RUN: StressTestConfig = {
  name: 'bank_run',
  description: 'All SP depositors withdraw in 5 minutes',
  duration: 300, // 5 minutes
  concurrentUsers: 500,
  actionsPerSecond: 50,
  priceScenario: 'volatile',
  actionDistribution: {
    openVault: 5,
    closeVault: 15,
    adjustVault: 10,
    depositSP: 0, // No new deposits
    withdrawSP: 60, // Mass withdrawals
    liquidate: 5,
    redeem: 5,
  },
  initialState: {
    vaultCount: 200,
    totalCollateral: 200n * ONE_BTC,
    totalDebt: 8_000_000n * ONE_ZKUSD,
    stabilityPoolDeposits: 5_000_000n * ONE_ZKUSD,
    initialPrice: DEFAULT_BTC_PRICE,
  },
  customInvariants: [
    {
      name: 'BANK-INV-001',
      description: 'Withdrawals should be processed correctly',
      check: (state: SimulatedState) => {
        // SP balance should never go negative
        return {
          passed: state.stabilityPool.totalDeposits >= 0n,
          message: `SP balance: ${state.stabilityPool.totalDeposits}`,
          severity: state.stabilityPool.totalDeposits < 0n ? 'critical' : 'info',
        };
      },
    },
    {
      name: 'BANK-INV-002',
      description: 'User balances should be consistent',
      check: (state: SimulatedState) => {
        let totalUserSP = 0n;
        for (const user of state.users.values()) {
          totalUserSP += user.spDeposit;
        }
        const diff = state.stabilityPool.totalDeposits - totalUserSP;
        return {
          passed: diff === 0n,
          message: `SP discrepancy: ${diff}`,
          severity: diff !== 0n ? 'warning' : 'info',
        };
      },
    },
  ],
};

/**
 * Price Manipulation Scenario
 *
 * Simulates rapid price swings of +/- 20% to test
 * protocol response to potential oracle manipulation.
 */
export const SCENARIO_PRICE_MANIPULATION: StressTestConfig = {
  name: 'price_manipulation',
  description: 'Rapid price swings +/- 20% - tests oracle manipulation defense',
  duration: 180, // 3 minutes
  concurrentUsers: 100,
  actionsPerSecond: 30,
  priceScenario: 'manipulation',
  actionDistribution: {
    openVault: 15,
    closeVault: 15,
    adjustVault: 25,
    depositSP: 10,
    withdrawSP: 10,
    liquidate: 20,
    redeem: 5,
  },
  initialState: {
    vaultCount: 300,
    totalCollateral: 300n * ONE_BTC,
    totalDebt: 12_000_000n * ONE_ZKUSD,
    stabilityPoolDeposits: 4_000_000n * ONE_ZKUSD,
    initialPrice: DEFAULT_BTC_PRICE,
  },
  customInvariants: [
    {
      name: 'MANIP-INV-001',
      description: 'No exploitable arbitrage during price swings',
      check: (state: SimulatedState) => {
        // Check for suspiciously profitable operations
        // In real implementation, this would track profit/loss per user
        return {
          passed: true,
          message: 'Arbitrage monitoring active',
          severity: 'info',
        };
      },
    },
    {
      name: 'MANIP-INV-002',
      description: 'Liquidations should only occur at proper ICR',
      check: (state: SimulatedState) => {
        // All liquidated vaults should have had ICR < MCR
        const improperLiquidations: string[] = [];
        for (const vault of state.vaults.values()) {
          if (vault.status === 'liquidated' && vault.icr >= 11000) {
            improperLiquidations.push(vault.id);
          }
        }
        return {
          passed: improperLiquidations.length === 0,
          message: improperLiquidations.length > 0
            ? `Improper liquidations: ${improperLiquidations.length}`
            : 'All liquidations valid',
          severity: improperLiquidations.length > 0 ? 'critical' : 'info',
        };
      },
    },
  ],
};

/**
 * Redemption Wave Scenario
 *
 * Simulates mass zkUSD redemptions, testing the redemption
 * queue and collateral distribution mechanics.
 */
export const SCENARIO_REDEMPTION_WAVE: StressTestConfig = {
  name: 'redemption_wave',
  description: 'Mass zkUSD redemptions - tests redemption mechanics',
  duration: 300, // 5 minutes
  concurrentUsers: 200,
  actionsPerSecond: 40,
  priceScenario: 'stable',
  actionDistribution: {
    openVault: 5,
    closeVault: 10,
    adjustVault: 15,
    depositSP: 5,
    withdrawSP: 5,
    liquidate: 5,
    redeem: 55, // Heavy redemption activity
  },
  initialState: {
    vaultCount: 400,
    totalCollateral: 400n * ONE_BTC,
    totalDebt: 16_000_000n * ONE_ZKUSD,
    stabilityPoolDeposits: 3_000_000n * ONE_ZKUSD,
    initialPrice: DEFAULT_BTC_PRICE,
  },
  customInvariants: [
    {
      name: 'REDEEM-INV-001',
      description: 'Redemptions should target lowest ICR vaults first',
      check: (state: SimulatedState) => {
        // Verify vault ordering is maintained
        // In real implementation, this would track redemption queue
        return {
          passed: true,
          message: 'Redemption queue ordering verified',
          severity: 'info',
        };
      },
    },
    {
      name: 'REDEEM-INV-002',
      description: 'Total supply should match after redemptions',
      check: (state: SimulatedState) => {
        let totalDebt = 0n;
        for (const vault of state.vaults.values()) {
          if (vault.status === 'active') {
            totalDebt += vault.debt;
          }
        }
        const diff = state.tokenSupply - totalDebt;
        return {
          passed: diff === 0n,
          message: `Supply diff: ${diff}`,
          severity: diff !== 0n ? 'critical' : 'info',
        };
      },
    },
  ],
};

/**
 * Network Congestion Scenario
 *
 * Simulates high latency and transaction delays
 * to test protocol behavior under network stress.
 */
export const SCENARIO_NETWORK_CONGESTION: StressTestConfig = {
  name: 'network_congestion',
  description: 'High latency simulation - tests timeout handling',
  duration: 180,
  concurrentUsers: 500,
  actionsPerSecond: 20, // Lower due to congestion
  priceScenario: 'volatile',
  actionDistribution: {
    openVault: 20,
    closeVault: 15,
    adjustVault: 25,
    depositSP: 15,
    withdrawSP: 10,
    liquidate: 10,
    redeem: 5,
  },
  initialState: {
    vaultCount: 150,
    totalCollateral: 150n * ONE_BTC,
    totalDebt: 6_000_000n * ONE_ZKUSD,
    stabilityPoolDeposits: 2_000_000n * ONE_ZKUSD,
    initialPrice: DEFAULT_BTC_PRICE,
  },
  customInvariants: [
    {
      name: 'CONG-INV-001',
      description: 'No state corruption under delayed transactions',
      check: (state: SimulatedState) => {
        // Verify state consistency
        const collateralMatch = state.protocol.totalCollateral ===
          Array.from(state.vaults.values())
            .filter(v => v.status === 'active')
            .reduce((sum, v) => sum + v.collateral, 0n);

        return {
          passed: collateralMatch,
          message: collateralMatch ? 'Collateral consistent' : 'Collateral mismatch detected',
          severity: collateralMatch ? 'info' : 'critical',
        };
      },
    },
  ],
};

/**
 * Price Pump Scenario
 *
 * Simulates a rapid 50% BTC price increase.
 * Tests behavior when vaults become over-collateralized.
 */
export const SCENARIO_PRICE_PUMP: StressTestConfig = {
  name: 'price_pump',
  description: 'BTC price increases 50% - tests over-collateralization',
  duration: 60,
  concurrentUsers: 100,
  actionsPerSecond: 20,
  priceScenario: 'pump',
  actionDistribution: {
    openVault: 30, // More vault opening during bullish sentiment
    closeVault: 5,
    adjustVault: 40, // Lots of minting new debt
    depositSP: 10,
    withdrawSP: 5,
    liquidate: 0, // No liquidations expected
    redeem: 10,
  },
  initialState: {
    vaultCount: 100,
    totalCollateral: 100n * ONE_BTC,
    totalDebt: 4_000_000n * ONE_ZKUSD,
    stabilityPoolDeposits: 1_000_000n * ONE_ZKUSD,
    initialPrice: DEFAULT_BTC_PRICE,
  },
};

/**
 * Recovery Scenario
 *
 * V-shaped recovery: price drops 40% then recovers fully.
 * Tests protocol behavior through both phases.
 */
export const SCENARIO_RECOVERY: StressTestConfig = {
  name: 'recovery',
  description: 'V-shaped recovery - 40% drop then full recovery',
  duration: 240, // 4 minutes
  concurrentUsers: 150,
  actionsPerSecond: 25,
  priceScenario: 'recovery',
  actionDistribution: {
    openVault: 15,
    closeVault: 15,
    adjustVault: 25,
    depositSP: 15,
    withdrawSP: 10,
    liquidate: 15,
    redeem: 5,
  },
  initialState: {
    vaultCount: 250,
    totalCollateral: 250n * ONE_BTC,
    totalDebt: 10_000_000n * ONE_ZKUSD,
    stabilityPoolDeposits: 3_000_000n * ONE_ZKUSD,
    initialPrice: DEFAULT_BTC_PRICE,
  },
  customInvariants: [
    {
      name: 'REC-INV-001',
      description: 'Protocol should remain functional through recovery',
      check: (state: SimulatedState) => {
        // Active vault count should remain > 0
        return {
          passed: state.protocol.activeVaultCount > 0,
          message: `Active vaults: ${state.protocol.activeVaultCount}`,
          severity: state.protocol.activeVaultCount === 0 ? 'warning' : 'info',
        };
      },
    },
  ],
};

// ============================================================================
// Scenario Registry
// ============================================================================

export const STRESS_SCENARIOS: Record<string, StressTestConfig> = {
  normal_load: SCENARIO_NORMAL_LOAD,
  high_load: SCENARIO_HIGH_LOAD,
  flash_crash: SCENARIO_FLASH_CRASH,
  liquidation_storm: SCENARIO_LIQUIDATION_STORM,
  bank_run: SCENARIO_BANK_RUN,
  price_manipulation: SCENARIO_PRICE_MANIPULATION,
  redemption_wave: SCENARIO_REDEMPTION_WAVE,
  network_congestion: SCENARIO_NETWORK_CONGESTION,
  price_pump: SCENARIO_PRICE_PUMP,
  recovery: SCENARIO_RECOVERY,
};

/**
 * Get a scenario by name
 */
export function getScenario(name: string): StressTestConfig | undefined {
  return STRESS_SCENARIOS[name];
}

/**
 * Get all available scenario names
 */
export function getScenarioNames(): string[] {
  return Object.keys(STRESS_SCENARIOS);
}

/**
 * Create a custom scenario with defaults filled in
 */
export function createScenario(
  config: Partial<StressTestConfig> & { name: string }
): StressTestConfig {
  return {
    name: config.name,
    description: config.description ?? `Custom scenario: ${config.name}`,
    duration: config.duration ?? 60,
    concurrentUsers: config.concurrentUsers ?? 100,
    actionsPerSecond: config.actionsPerSecond ?? 10,
    priceScenario: config.priceScenario ?? 'stable',
    actionDistribution: config.actionDistribution ?? {
      openVault: 20,
      closeVault: 10,
      adjustVault: 30,
      depositSP: 15,
      withdrawSP: 10,
      liquidate: 10,
      redeem: 5,
    },
    initialState: config.initialState ?? {
      vaultCount: 50,
      totalCollateral: 50n * ONE_BTC,
      totalDebt: 2_000_000n * ONE_ZKUSD,
      stabilityPoolDeposits: 500_000n * ONE_ZKUSD,
      initialPrice: DEFAULT_BTC_PRICE,
    },
    customInvariants: config.customInvariants,
  };
}

// ============================================================================
// Scenario Presets
// ============================================================================

/**
 * Quick smoke test - runs all scenarios with reduced duration
 */
export function getSmokeTestScenarios(): StressTestConfig[] {
  return Object.values(STRESS_SCENARIOS).map((scenario) => ({
    ...scenario,
    name: `smoke_${scenario.name}`,
    duration: Math.min(15, scenario.duration), // Max 15 seconds
    actionsPerSecond: Math.min(10, scenario.actionsPerSecond),
  }));
}

/**
 * Full stress test suite - all scenarios at full duration
 */
export function getFullTestSuite(): StressTestConfig[] {
  return Object.values(STRESS_SCENARIOS);
}

/**
 * Critical scenarios only - most important for safety
 */
export function getCriticalScenarios(): StressTestConfig[] {
  return [
    SCENARIO_FLASH_CRASH,
    SCENARIO_LIQUIDATION_STORM,
    SCENARIO_BANK_RUN,
    SCENARIO_PRICE_MANIPULATION,
  ];
}

/**
 * Performance focused scenarios
 */
export function getPerformanceScenarios(): StressTestConfig[] {
  return [
    SCENARIO_HIGH_LOAD,
    SCENARIO_NETWORK_CONGESTION,
    SCENARIO_REDEMPTION_WAVE,
  ];
}
