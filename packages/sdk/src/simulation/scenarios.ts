/**
 * Pre-defined Simulation Scenarios
 *
 * A collection of stress test scenarios for the zkUSD protocol.
 * These scenarios simulate various market conditions and user behaviors
 * to validate protocol resilience.
 *
 * @module simulation/scenarios
 */

import {
  ProtocolSimulator,
  type SimulationConfig,
  type SimulationResult,
  type SimulatedUser,
} from './index';
import { MCR, CCR } from '@zkusd/types';
import { calculateICR } from '@zkusd/utils';

// ============================================================================
// Scenario Types
// ============================================================================

/**
 * A scenario function that operates on the simulator
 */
export type ScenarioFn = (simulator: ProtocolSimulator) => Promise<void> | void;

/**
 * A complete scenario definition
 */
export interface Scenario {
  /** Scenario name */
  name: string;
  /** Scenario description */
  description: string;
  /** Configuration overrides */
  config?: Partial<SimulationConfig>;
  /** The scenario function */
  run: ScenarioFn;
}

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Initialize users with vaults and SP deposits
 */
async function setupProtocol(
  simulator: ProtocolSimulator,
  options: {
    vaultCount?: number;
    spDepositors?: number;
    targetICR?: number;
  } = {}
): Promise<void> {
  const {
    vaultCount = 10,
    spDepositors = 3,
    targetICR = 18000, // 180%
  } = options;

  const users = simulator.getUsers();
  const price = simulator.getCurrentPrice();

  // Open vaults for some users
  for (let i = 0; i < Math.min(vaultCount, users.length); i++) {
    const user = users[i];
    const collateral = user.btcBalance / 2n; // Use half their BTC

    // Calculate debt to achieve target ICR
    // ICR = (collateral * price) / debt * 10000
    // debt = (collateral * price * 10000) / (ICR * 100_000_000)
    const collateralValue = (collateral * price) / 100_000_000n;
    const debt = (collateralValue * 10000n) / BigInt(targetICR);

    if (debt > 1_000_000_000n) { // Min debt check
      simulator.openVault(user.id, collateral, debt);
    }
  }

  // Some users deposit to stability pool
  for (let i = 0; i < Math.min(spDepositors, users.length); i++) {
    const user = simulator.getUser(users[i].id);
    if (user && user.zkusdBalance > 0n) {
      const depositAmount = user.zkusdBalance / 2n;
      if (depositAmount > 0n) {
        simulator.depositToSP(user.id, depositAmount);
      }
    }
  }
}

/**
 * Apply a gradual price change over multiple blocks
 */
function applyGradualPriceChange(
  simulator: ProtocolSimulator,
  targetPrice: bigint,
  blocks: number
): void {
  const startPrice = simulator.getCurrentPrice();
  const priceStep = (targetPrice - startPrice) / BigInt(blocks);

  for (let i = 0; i < blocks; i++) {
    const newPrice = startPrice + priceStep * BigInt(i + 1);
    simulator.updatePrice(newPrice);
    simulator.advanceBlock();
    simulator.runLiquidations();
  }
}

/**
 * Apply random price volatility
 */
function applyRandomVolatility(
  simulator: ProtocolSimulator,
  blocks: number,
  maxSwingPercent: number
): void {
  for (let i = 0; i < blocks; i++) {
    const currentPrice = simulator.getCurrentPrice();
    // Random swing between -maxSwing% and +maxSwing%
    const swingPercent = (Math.random() * 2 - 1) * maxSwingPercent;
    const priceChange = (currentPrice * BigInt(Math.round(swingPercent * 100))) / 10000n;
    const newPrice = currentPrice + priceChange;

    // Ensure price stays positive
    if (newPrice > 0n) {
      simulator.updatePrice(newPrice);
    }

    simulator.advanceBlock();
    simulator.runLiquidations();
  }
}

// ============================================================================
// Price Crash Scenarios
// ============================================================================

/**
 * Scenario: BTC price crashes 50% in 10 blocks
 *
 * Tests protocol behavior during a sudden, severe market downturn.
 * Expected outcomes:
 * - Undercollateralized vaults get liquidated
 * - Stability pool absorbs debt
 * - Remaining vaults stay healthy
 */
export const crashScenario: Scenario = {
  name: 'Crash Scenario',
  description: 'BTC drops 50% in 10 blocks - tests liquidation cascade handling',
  config: {
    numUsers: 20,
    initialBtcPrice: 90_000_00000000n,
    simulationDuration: 50,
    liquidationEnabled: true,
  },
  run: async (simulator) => {
    // Setup: Create vaults with varying ICRs
    await setupProtocol(simulator, {
      vaultCount: 15,
      spDepositors: 5,
      targetICR: 15000, // 150% - right at CCR, vulnerable to crash
    });

    // Advance a few blocks
    for (let i = 0; i < 5; i++) {
      simulator.advanceBlock();
    }

    // CRASH: Price drops 50% over 10 blocks
    const targetPrice = simulator.getCurrentPrice() / 2n;
    applyGradualPriceChange(simulator, targetPrice, 10);

    // Aftermath: Let things settle
    for (let i = 0; i < 10; i++) {
      simulator.advanceBlock();
      simulator.runLiquidations();
    }

    // Partial recovery
    const recoveryPrice = (simulator.getCurrentPrice() * 120n) / 100n;
    applyGradualPriceChange(simulator, recoveryPrice, 10);
  },
};

/**
 * Scenario: Severe 70% crash
 *
 * More extreme than crashScenario - tests protocol survival under catastrophic conditions
 */
export const severeCrashScenario: Scenario = {
  name: 'Severe Crash Scenario',
  description: 'BTC drops 70% in 5 blocks - extreme stress test',
  config: {
    numUsers: 30,
    initialBtcPrice: 90_000_00000000n,
    liquidationEnabled: true,
  },
  run: async (simulator) => {
    // Setup: Mix of healthy and marginal vaults
    await setupProtocol(simulator, {
      vaultCount: 25,
      spDepositors: 8,
      targetICR: 16000,
    });

    // Quick crash
    const targetPrice = (simulator.getCurrentPrice() * 30n) / 100n;
    applyGradualPriceChange(simulator, targetPrice, 5);

    // Run liquidations multiple times to clear backlog
    for (let i = 0; i < 20; i++) {
      simulator.advanceBlock();
      simulator.runLiquidations();
    }
  },
};

// ============================================================================
// Price Pump Scenarios
// ============================================================================

/**
 * Scenario: BTC price rises 100% in 20 blocks
 *
 * Tests protocol behavior during a bull run.
 * Expected outcomes:
 * - All vaults become healthier
 * - Users might withdraw collateral or mint more
 * - No liquidations should occur
 */
export const pumpScenario: Scenario = {
  name: 'Pump Scenario',
  description: 'BTC rises 100% in 20 blocks - tests health improvement and user behavior',
  config: {
    numUsers: 15,
    initialBtcPrice: 50_000_00000000n,
    simulationDuration: 50,
    liquidationEnabled: true,
  },
  run: async (simulator) => {
    // Setup with conservative positions
    await setupProtocol(simulator, {
      vaultCount: 12,
      spDepositors: 4,
      targetICR: 20000, // 200%
    });

    // Initial state
    for (let i = 0; i < 5; i++) {
      simulator.advanceBlock();
    }

    // PUMP: Price doubles
    const targetPrice = simulator.getCurrentPrice() * 2n;
    applyGradualPriceChange(simulator, targetPrice, 20);

    // Some users mint more zkUSD (leveraging the improved health)
    const users = simulator.getUsers();
    for (const user of users) {
      if (user.vaults.length > 0) {
        const vault = user.vaults[0];
        const currentICR = calculateICR(
          vault.collateral,
          vault.debt,
          simulator.getCurrentPrice()
        );

        // If ICR is very high, mint more
        if (currentICR > 25000) {
          const additionalDebt = vault.debt / 4n; // Mint 25% more
          simulator.adjustVault(user.id, vault.id, 0n, additionalDebt);
        }
      }
    }

    // Let it settle
    for (let i = 0; i < 10; i++) {
      simulator.advanceBlock();
    }
  },
};

// ============================================================================
// Volatility Scenarios
// ============================================================================

/**
 * Scenario: Random price swings of ±10% every block
 *
 * Tests protocol behavior under high volatility.
 * Expected outcomes:
 * - Some liquidations during down swings
 * - Protocol should remain stable
 * - Invariants should hold throughout
 */
export const volatileScenario: Scenario = {
  name: 'Volatile Scenario',
  description: 'Random ±10% swings every block - tests high volatility handling',
  config: {
    numUsers: 25,
    initialBtcPrice: 80_000_00000000n,
    simulationDuration: 100,
    priceVolatility: 0.1,
    liquidationEnabled: true,
  },
  run: async (simulator) => {
    // Setup with mixed ICRs
    await setupProtocol(simulator, {
      vaultCount: 20,
      spDepositors: 7,
      targetICR: 17000, // 170%
    });

    // High volatility period
    applyRandomVolatility(simulator, 50, 0.1);

    // Medium volatility
    applyRandomVolatility(simulator, 30, 0.05);

    // Calm period
    for (let i = 0; i < 20; i++) {
      simulator.advanceBlock();
      simulator.runLiquidations();
    }
  },
};

/**
 * Scenario: Extreme volatility with 20% swings
 */
export const extremeVolatilityScenario: Scenario = {
  name: 'Extreme Volatility Scenario',
  description: 'Random ±20% swings - stress tests liquidation system',
  config: {
    numUsers: 30,
    initialBtcPrice: 70_000_00000000n,
    liquidationEnabled: true,
  },
  run: async (simulator) => {
    await setupProtocol(simulator, {
      vaultCount: 25,
      spDepositors: 10,
      targetICR: 18000,
    });

    applyRandomVolatility(simulator, 100, 0.2);
  },
};

// ============================================================================
// Liquidation Scenarios
// ============================================================================

/**
 * Scenario: Liquidation cascade
 *
 * Multiple vaults get liquidated in sequence, testing redistribution.
 */
export const liquidationCascadeScenario: Scenario = {
  name: 'Liquidation Cascade',
  description: 'Multiple vaults liquidated - tests redistribution mechanics',
  config: {
    numUsers: 30,
    initialBtcPrice: 90_000_00000000n,
    liquidationEnabled: true,
  },
  run: async (simulator) => {
    // Setup: Create many vaults close to MCR
    const users = simulator.getUsers();
    const price = simulator.getCurrentPrice();

    for (let i = 0; i < 20; i++) {
      const user = users[i];
      const collateral = user.btcBalance / 2n;

      // Create vaults with ICRs ranging from 112% to 130%
      const targetICR = 11200 + i * 100;
      const collateralValue = (collateral * price) / 100_000_000n;
      const debt = (collateralValue * 10000n) / BigInt(targetICR);

      if (debt > 1_000_000_000n) {
        simulator.openVault(user.id, collateral, debt);
      }
    }

    // Setup stability pool
    for (let i = 20; i < 25; i++) {
      const user = simulator.getUser(users[i].id);
      if (user && user.zkusdBalance > 0n) {
        simulator.depositToSP(user.id, user.zkusdBalance);
      }
    }

    // Small users mint and deposit to SP
    for (let i = 25; i < 30; i++) {
      const user = users[i];
      const collateral = user.btcBalance / 4n;
      const collateralValue = (collateral * price) / 100_000_000n;
      const debt = (collateralValue * 10000n) / 25000n; // 250% ICR
      simulator.openVault(user.id, collateral, debt);

      const updatedUser = simulator.getUser(user.id);
      if (updatedUser && updatedUser.zkusdBalance > 0n) {
        simulator.depositToSP(user.id, updatedUser.zkusdBalance / 2n);
      }
    }

    // Trigger cascade: Drop price below MCR threshold for lowest vaults
    // A 5% drop should liquidate vaults at 112-115% ICR
    for (let dropPercent = 1; dropPercent <= 15; dropPercent++) {
      const newPrice = (price * BigInt(100 - dropPercent)) / 100n;
      simulator.updatePrice(newPrice);
      simulator.advanceBlock();

      const liquidations = simulator.runLiquidations();
      if (liquidations.length === 0 && dropPercent > 10) {
        // All vulnerable vaults liquidated
        break;
      }
    }

    // Recovery and settling
    for (let i = 0; i < 10; i++) {
      simulator.advanceBlock();
    }
  },
};

/**
 * Scenario: All vaults below MCR simultaneously
 */
export const massLiquidationScenario: Scenario = {
  name: 'Mass Liquidation',
  description: 'All vaults become liquidatable - tests system limits',
  config: {
    numUsers: 20,
    initialBtcPrice: 100_000_00000000n,
    liquidationEnabled: true,
  },
  run: async (simulator) => {
    // Setup vaults at 150% ICR
    await setupProtocol(simulator, {
      vaultCount: 15,
      spDepositors: 3,
      targetICR: 15000,
    });

    // Massive crash to put all below MCR
    // Need price to drop ~30% to put 150% ICR vaults below 110%
    // 150% * 0.7 = 105% < 110%
    const targetPrice = (simulator.getCurrentPrice() * 65n) / 100n;
    applyGradualPriceChange(simulator, targetPrice, 3);

    // Run multiple liquidation rounds
    for (let i = 0; i < 30; i++) {
      simulator.advanceBlock();
      simulator.runLiquidations();
    }
  },
};

// ============================================================================
// Stability Pool Scenarios
// ============================================================================

/**
 * Scenario: Bank run - all SP depositors withdraw
 *
 * Tests protocol behavior when stability pool is depleted.
 */
export const bankRunScenario: Scenario = {
  name: 'Bank Run',
  description: 'All SP depositors withdraw - tests debt redistribution',
  config: {
    numUsers: 25,
    initialBtcPrice: 85_000_00000000n,
    liquidationEnabled: true,
  },
  run: async (simulator) => {
    // Setup with significant SP deposits
    await setupProtocol(simulator, {
      vaultCount: 15,
      spDepositors: 8,
      targetICR: 16000,
    });

    // More users deposit
    const users = simulator.getUsers();
    for (let i = 15; i < 20; i++) {
      const user = users[i];
      // Give them some zkUSD via vault
      const collateral = user.btcBalance / 2n;
      const price = simulator.getCurrentPrice();
      const collateralValue = (collateral * price) / 100_000_000n;
      const debt = (collateralValue * 10000n) / 20000n;

      if (debt > 1_000_000_000n) {
        simulator.openVault(user.id, collateral, debt);
        const updatedUser = simulator.getUser(user.id);
        if (updatedUser && updatedUser.zkusdBalance > 0n) {
          simulator.depositToSP(user.id, updatedUser.zkusdBalance);
        }
      }
    }

    // Bank run: All depositors withdraw
    for (const user of users) {
      const userState = simulator.getUser(user.id);
      if (userState && userState.spDeposit > 0n) {
        simulator.withdrawFromSP(user.id, 0n); // 0 = withdraw all
      }
    }

    // Now crash - liquidations should redistribute since SP is empty
    const targetPrice = (simulator.getCurrentPrice() * 75n) / 100n;
    applyGradualPriceChange(simulator, targetPrice, 10);

    // Settle
    for (let i = 0; i < 10; i++) {
      simulator.advanceBlock();
      simulator.runLiquidations();
    }
  },
};

/**
 * Scenario: SP gains distribution test
 */
export const spGainsScenario: Scenario = {
  name: 'SP Gains Distribution',
  description: 'Tests collateral distribution to SP depositors during liquidations',
  config: {
    numUsers: 20,
    initialBtcPrice: 90_000_00000000n,
    liquidationEnabled: true,
  },
  run: async (simulator) => {
    // Setup: Create vulnerable vaults
    const users = simulator.getUsers();
    const price = simulator.getCurrentPrice();

    // Create vaults at 115% ICR (easily liquidatable)
    for (let i = 0; i < 10; i++) {
      const user = users[i];
      const collateral = user.btcBalance / 2n;
      const collateralValue = (collateral * price) / 100_000_000n;
      const debt = (collateralValue * 10000n) / 11500n;

      if (debt > 1_000_000_000n) {
        simulator.openVault(user.id, collateral, debt);
      }
    }

    // Setup large SP depositors
    for (let i = 10; i < 15; i++) {
      const user = users[i];
      const collateral = user.btcBalance / 2n;
      const collateralValue = (collateral * price) / 100_000_000n;
      const debt = (collateralValue * 10000n) / 30000n; // Very safe 300%

      simulator.openVault(user.id, collateral, debt);
      const updatedUser = simulator.getUser(user.id);
      if (updatedUser && updatedUser.zkusdBalance > 0n) {
        simulator.depositToSP(user.id, updatedUser.zkusdBalance);
      }
    }

    // Record SP state before liquidations
    const spBefore = simulator.getStabilityPoolState();

    // Trigger liquidations
    const targetPrice = (simulator.getCurrentPrice() * 90n) / 100n;
    simulator.updatePrice(targetPrice);
    simulator.advanceBlock();
    simulator.runLiquidations();

    // Record SP state after
    const spAfter = simulator.getStabilityPoolState();

    // Verify gains were distributed
    // (This would be checked by invariants and tests)

    // Let depositors claim
    for (let i = 10; i < 15; i++) {
      const user = users[i];
      simulator.withdrawFromSP(user.id, 0n);
    }
  },
};

// ============================================================================
// Edge Case Scenarios
// ============================================================================

/**
 * Scenario: Single vault protocol
 */
export const singleVaultScenario: Scenario = {
  name: 'Single Vault',
  description: 'Protocol with only one vault - tests edge case handling',
  config: {
    numUsers: 5,
    initialBtcPrice: 90_000_00000000n,
    liquidationEnabled: true,
  },
  run: async (simulator) => {
    const users = simulator.getUsers();
    const user = users[0];
    const price = simulator.getCurrentPrice();

    // Open single vault
    const collateral = user.btcBalance / 2n;
    const collateralValue = (collateral * price) / 100_000_000n;
    const debt = (collateralValue * 10000n) / 20000n;

    simulator.openVault(user.id, collateral, debt);

    // Price movements
    for (let i = 0; i < 50; i++) {
      const swing = (Math.random() * 2 - 1) * 0.05;
      const newPrice = simulator.getCurrentPrice() + (simulator.getCurrentPrice() * BigInt(Math.round(swing * 100))) / 100n;
      if (newPrice > 0n) {
        simulator.updatePrice(newPrice);
      }
      simulator.advanceBlock();
      simulator.runLiquidations();
    }
  },
};

/**
 * Scenario: Empty stability pool liquidation
 */
export const emptySpLiquidationScenario: Scenario = {
  name: 'Empty SP Liquidation',
  description: 'Liquidation with no SP deposits - tests redistribution',
  config: {
    numUsers: 15,
    initialBtcPrice: 90_000_00000000n,
    liquidationEnabled: true,
  },
  run: async (simulator) => {
    const users = simulator.getUsers();
    const price = simulator.getCurrentPrice();

    // Create vaults without any SP
    for (let i = 0; i < 10; i++) {
      const user = users[i];
      const collateral = user.btcBalance / 2n;

      // Varying ICRs
      const targetICR = 12000 + i * 500;
      const collateralValue = (collateral * price) / 100_000_000n;
      const debt = (collateralValue * 10000n) / BigInt(targetICR);

      if (debt > 1_000_000_000n) {
        simulator.openVault(user.id, collateral, debt);
      }
    }

    // Crash without SP
    const targetPrice = (simulator.getCurrentPrice() * 85n) / 100n;
    applyGradualPriceChange(simulator, targetPrice, 5);

    // All liquidations should redistribute
    for (let i = 0; i < 20; i++) {
      simulator.advanceBlock();
      simulator.runLiquidations();
    }
  },
};

/**
 * Scenario: Maximum leverage
 */
export const maxLeverageScenario: Scenario = {
  name: 'Maximum Leverage',
  description: 'Users create vaults at minimum ICR - tests boundaries',
  config: {
    numUsers: 20,
    initialBtcPrice: 90_000_00000000n,
    liquidationEnabled: true,
  },
  run: async (simulator) => {
    const users = simulator.getUsers();
    const price = simulator.getCurrentPrice();

    // Create vaults at exactly MCR + tiny buffer
    for (let i = 0; i < 15; i++) {
      const user = users[i];
      const collateral = user.btcBalance / 2n;
      const collateralValue = (collateral * price) / 100_000_000n;
      // Target exactly 111% (MCR + 1%)
      const debt = (collateralValue * 10000n) / 11100n;

      if (debt > 1_000_000_000n) {
        simulator.openVault(user.id, collateral, debt);
      }
    }

    // Any price drop should trigger liquidations
    for (let i = 0; i < 20; i++) {
      // Small random movements
      const swing = (Math.random() - 0.5) * 0.02;
      const newPrice = simulator.getCurrentPrice() + (simulator.getCurrentPrice() * BigInt(Math.round(swing * 100))) / 100n;
      if (newPrice > 0n) {
        simulator.updatePrice(newPrice);
      }
      simulator.advanceBlock();
      simulator.runLiquidations();
    }
  },
};

// ============================================================================
// Long-term Scenarios
// ============================================================================

/**
 * Scenario: Extended operation with interest accrual
 */
export const longTermScenario: Scenario = {
  name: 'Long Term Operation',
  description: 'Extended simulation with interest accrual over many blocks',
  config: {
    numUsers: 15,
    initialBtcPrice: 80_000_00000000n,
    simulationDuration: 500,
    liquidationEnabled: true,
  },
  run: async (simulator) => {
    await setupProtocol(simulator, {
      vaultCount: 10,
      spDepositors: 4,
      targetICR: 20000,
    });

    // Long simulation with gradual market movements
    for (let i = 0; i < 500; i++) {
      // Gentle random walk
      const trend = Math.sin(i / 50) * 0.01; // Slight trend
      const noise = (Math.random() - 0.5) * 0.02;
      const change = trend + noise;

      const newPrice = simulator.getCurrentPrice() + (simulator.getCurrentPrice() * BigInt(Math.round(change * 100))) / 100n;
      if (newPrice > 0n) {
        simulator.updatePrice(newPrice);
      }

      simulator.advanceBlock();
      simulator.runLiquidations();

      // Occasional user actions
      if (i % 50 === 0) {
        const users = simulator.getUsers();
        const randomUser = users[Math.floor(Math.random() * users.length)];

        // Random action
        const action = Math.random();
        if (action < 0.3 && randomUser.zkusdBalance > 1_000_000_000n) {
          // Deposit to SP
          simulator.depositToSP(randomUser.id, randomUser.zkusdBalance / 4n);
        } else if (action < 0.6 && randomUser.spDeposit > 0n) {
          // Withdraw from SP
          simulator.withdrawFromSP(randomUser.id, randomUser.spDeposit / 2n);
        }
      }
    }
  },
};

// ============================================================================
// Scenario Registry
// ============================================================================

/**
 * All available scenarios
 */
export const scenarios: Record<string, Scenario> = {
  crash: crashScenario,
  severeCrash: severeCrashScenario,
  pump: pumpScenario,
  volatile: volatileScenario,
  extremeVolatility: extremeVolatilityScenario,
  liquidationCascade: liquidationCascadeScenario,
  massLiquidation: massLiquidationScenario,
  bankRun: bankRunScenario,
  spGains: spGainsScenario,
  singleVault: singleVaultScenario,
  emptySpLiquidation: emptySpLiquidationScenario,
  maxLeverage: maxLeverageScenario,
  longTerm: longTermScenario,
};

/**
 * Run a named scenario
 */
export async function runNamedScenario(
  scenarioName: keyof typeof scenarios,
  configOverrides?: Partial<SimulationConfig>
): Promise<SimulationResult> {
  const scenario = scenarios[scenarioName];
  if (!scenario) {
    throw new Error(`Unknown scenario: ${scenarioName}`);
  }

  const config = { ...scenario.config, ...configOverrides };
  const simulator = new ProtocolSimulator(config);

  return simulator.runScenario(scenario.run);
}

/**
 * Run all scenarios and collect results
 */
export async function runAllScenarios(
  configOverrides?: Partial<SimulationConfig>
): Promise<Map<string, SimulationResult>> {
  const results = new Map<string, SimulationResult>();

  for (const [name, scenario] of Object.entries(scenarios)) {
    const config = { ...scenario.config, ...configOverrides };
    const simulator = new ProtocolSimulator(config);
    const result = await simulator.runScenario(scenario.run);
    results.set(name, result);
  }

  return results;
}

/**
 * Create a custom scenario
 */
export function createScenario(
  name: string,
  description: string,
  run: ScenarioFn,
  config?: Partial<SimulationConfig>
): Scenario {
  return { name, description, config, run };
}
