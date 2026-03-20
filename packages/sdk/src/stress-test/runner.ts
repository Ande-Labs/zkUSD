/**
 * Stress Test Runner for zkUSD Protocol
 *
 * Orchestrates stress test scenarios with concurrent user simulation,
 * price scenario management, and comprehensive result collection.
 */

import type {
  Vault,
  VaultStatus,
  ProtocolState,
  StabilityPoolState,
} from '@zkusd/types';
import {
  calculateICR,
  calculateLiquidationPrice,
  isVaultHealthy,
  isVaultCritical,
} from '@zkusd/utils';

import { MetricsCollector } from './metrics';
import type { StressMetrics, LatencyMetrics, ActionMetric } from './metrics';

// ============================================================================
// Types
// ============================================================================

export interface StressTestConfig {
  /** Test name identifier */
  name: string;
  /** Human-readable description */
  description: string;
  /** Test duration in seconds */
  duration: number;
  /** Number of concurrent simulated users */
  concurrentUsers: number;
  /** Target actions per second */
  actionsPerSecond: number;
  /** Price scenario to simulate */
  priceScenario: PriceScenario;
  /** Optional: specific action distribution */
  actionDistribution?: ActionDistribution;
  /** Optional: initial state setup */
  initialState?: InitialStateConfig;
  /** Optional: custom invariants to check */
  customInvariants?: InvariantCheck[];
}

export type PriceScenario =
  | 'stable'
  | 'crash'
  | 'pump'
  | 'volatile'
  | 'manipulation'
  | 'gradual_decline'
  | 'recovery';

export interface ActionDistribution {
  openVault: number;
  closeVault: number;
  adjustVault: number;
  depositSP: number;
  withdrawSP: number;
  liquidate: number;
  redeem: number;
}

export interface InitialStateConfig {
  /** Number of vaults to create before test */
  vaultCount: number;
  /** Total collateral to distribute */
  totalCollateral: bigint;
  /** Total debt to distribute */
  totalDebt: bigint;
  /** Stability pool deposit */
  stabilityPoolDeposits: bigint;
  /** Initial BTC price */
  initialPrice: bigint;
}

export interface InvariantCheck {
  name: string;
  description: string;
  check: (state: SimulatedState) => InvariantResult;
}

export interface InvariantResult {
  passed: boolean;
  message?: string;
  severity: 'critical' | 'warning' | 'info';
}

export interface StressTestResult {
  /** Test name */
  name: string;
  /** Overall pass/fail */
  passed: boolean;
  /** Actual test duration (ms) */
  duration: number;
  /** Total actions executed */
  totalActions: number;
  /** Number of failed actions */
  failedActions: number;
  /** Invariant violations found */
  invariantViolations: InvariantViolation[];
  /** Performance metrics */
  metrics: StressMetrics;
  /** Final protocol state */
  finalState: SimulatedState;
  /** Price history during test */
  priceHistory: PricePoint[];
  /** Detailed error log */
  errors: ActionError[];
}

export interface InvariantViolation {
  timestamp: number;
  invariant: string;
  description: string;
  severity: 'critical' | 'warning' | 'info';
  state: Partial<SimulatedState>;
}

export interface PricePoint {
  timestamp: number;
  price: bigint;
}

export interface ActionError {
  timestamp: number;
  action: ActionType;
  error: string;
  context?: Record<string, unknown>;
}

export type ActionType =
  | 'open_vault'
  | 'close_vault'
  | 'adjust_vault'
  | 'deposit_sp'
  | 'withdraw_sp'
  | 'liquidate'
  | 'redeem';

// ============================================================================
// Simulated State
// ============================================================================

export interface SimulatedVault {
  id: string;
  owner: string;
  collateral: bigint;
  debt: bigint;
  status: VaultStatus;
  createdAt: number;
  lastUpdated: number;
  icr: number;
}

export interface SimulatedUser {
  id: string;
  address: string;
  btcBalance: bigint;
  zkusdBalance: bigint;
  vaultIds: string[];
  spDeposit: bigint;
}

export interface SimulatedState {
  /** All vaults in the system */
  vaults: Map<string, SimulatedVault>;
  /** All users */
  users: Map<string, SimulatedUser>;
  /** Protocol state */
  protocol: ProtocolState;
  /** Stability pool state */
  stabilityPool: StabilityPoolState;
  /** Current BTC price */
  currentPrice: bigint;
  /** Token total supply */
  tokenSupply: bigint;
  /** Current block */
  currentBlock: number;
}

// ============================================================================
// Price Simulators
// ============================================================================

export class PriceSimulator {
  private basePrice: bigint;
  private currentPrice: bigint;
  private scenario: PriceScenario;
  private startTime: number;
  private duration: number;
  private volatility: number;

  constructor(
    basePrice: bigint,
    scenario: PriceScenario,
    duration: number
  ) {
    this.basePrice = basePrice;
    this.currentPrice = basePrice;
    this.scenario = scenario;
    this.startTime = Date.now();
    this.duration = duration * 1000; // Convert to ms
    this.volatility = 0.02; // 2% default volatility
  }

  /**
   * Get the current simulated price based on scenario and elapsed time
   */
  getPrice(timestamp: number = Date.now()): bigint {
    const elapsed = timestamp - this.startTime;
    const progress = Math.min(elapsed / this.duration, 1);

    switch (this.scenario) {
      case 'stable':
        return this.simulateStable(progress);
      case 'crash':
        return this.simulateCrash(progress);
      case 'pump':
        return this.simulatePump(progress);
      case 'volatile':
        return this.simulateVolatile(progress);
      case 'manipulation':
        return this.simulateManipulation(progress);
      case 'gradual_decline':
        return this.simulateGradualDecline(progress);
      case 'recovery':
        return this.simulateRecovery(progress);
      default:
        return this.currentPrice;
    }
  }

  private simulateStable(progress: number): bigint {
    // Small random fluctuations around base price (0.1-0.5%)
    const fluctuation = 1 + (Math.random() - 0.5) * 0.01;
    return BigInt(Math.floor(Number(this.basePrice) * fluctuation));
  }

  private simulateCrash(progress: number): bigint {
    // Flash crash: -50% over the test duration with acceleration
    // Most of the drop happens quickly
    const dropFactor = Math.pow(progress, 0.3); // Accelerated drop
    const targetDrop = 0.5;
    const fluctuation = 1 + (Math.random() - 0.5) * 0.02;
    const price = Number(this.basePrice) * (1 - targetDrop * dropFactor) * fluctuation;
    return BigInt(Math.floor(Math.max(price, Number(this.basePrice) * 0.5)));
  }

  private simulatePump(progress: number): bigint {
    // Price pump: +50% over duration
    const pumpFactor = Math.pow(progress, 0.5); // Decelerating pump
    const targetPump = 0.5;
    const fluctuation = 1 + (Math.random() - 0.5) * 0.02;
    const price = Number(this.basePrice) * (1 + targetPump * pumpFactor) * fluctuation;
    return BigInt(Math.floor(price));
  }

  private simulateVolatile(progress: number): bigint {
    // High volatility: -20% to +20% swings
    const baseFluctuation = Math.sin(progress * Math.PI * 10) * 0.15;
    const randomComponent = (Math.random() - 0.5) * 0.1;
    const price = Number(this.basePrice) * (1 + baseFluctuation + randomComponent);
    return BigInt(Math.floor(price));
  }

  private simulateManipulation(progress: number): bigint {
    // Rapid price swings - potential manipulation pattern
    const swingPeriod = 0.1; // 10% of duration per swing
    const swingPhase = (progress % swingPeriod) / swingPeriod;
    const swingDirection = Math.floor(progress / swingPeriod) % 2 === 0 ? 1 : -1;
    const swingMagnitude = 0.2 * Math.sin(swingPhase * Math.PI);
    const price = Number(this.basePrice) * (1 + swingDirection * swingMagnitude);
    return BigInt(Math.floor(price));
  }

  private simulateGradualDecline(progress: number): bigint {
    // Slow decline: -30% over duration
    const declineFactor = progress;
    const targetDecline = 0.3;
    const fluctuation = 1 + (Math.random() - 0.5) * 0.01;
    const price = Number(this.basePrice) * (1 - targetDecline * declineFactor) * fluctuation;
    return BigInt(Math.floor(price));
  }

  private simulateRecovery(progress: number): bigint {
    // V-shaped recovery: drop 40% in first half, recover in second half
    let priceFactor: number;
    if (progress < 0.5) {
      // Crash phase
      priceFactor = 1 - 0.4 * (progress * 2);
    } else {
      // Recovery phase
      priceFactor = 0.6 + 0.4 * ((progress - 0.5) * 2);
    }
    const fluctuation = 1 + (Math.random() - 0.5) * 0.02;
    const price = Number(this.basePrice) * priceFactor * fluctuation;
    return BigInt(Math.floor(price));
  }

  /**
   * Get current price without updating timestamp
   */
  getCurrentPrice(): bigint {
    return this.currentPrice;
  }

  /**
   * Update internal price state
   */
  tick(): bigint {
    this.currentPrice = this.getPrice();
    return this.currentPrice;
  }
}

// ============================================================================
// Default Invariants
// ============================================================================

export const DEFAULT_INVARIANTS: InvariantCheck[] = [
  {
    name: 'INV-COL-001',
    description: 'Total debt must always be backed by collateral at minimum 150% ratio',
    check: (state: SimulatedState): InvariantResult => {
      if (state.protocol.totalDebt === 0n) {
        return { passed: true, severity: 'info' };
      }
      const collateralValue = (state.protocol.totalCollateral * state.currentPrice) / 100_000_000n;
      const globalCR = (collateralValue * 10000n) / state.protocol.totalDebt;
      const passed = globalCR >= 15000n;
      return {
        passed,
        message: passed
          ? `Global CR: ${Number(globalCR) / 100}%`
          : `Global CR ${Number(globalCR) / 100}% below 150% minimum`,
        severity: passed ? 'info' : 'critical',
      };
    },
  },
  {
    name: 'INV-COL-002',
    description: 'No active vault can be undercollateralized without being liquidatable',
    check: (state: SimulatedState): InvariantResult => {
      const violations: string[] = [];
      for (const [id, vault] of state.vaults) {
        if (vault.status !== 'active') continue;
        const icr = calculateICR(vault.collateral, vault.debt, state.currentPrice);
        if (icr < 11000 && vault.status === 'active') {
          violations.push(`Vault ${id.slice(0, 8)} has ICR ${icr / 100}% but is still active`);
        }
      }
      return {
        passed: violations.length === 0,
        message: violations.join('; '),
        severity: violations.length > 0 ? 'critical' : 'info',
      };
    },
  },
  {
    name: 'INV-SUP-001',
    description: 'Token supply equals sum of all vault debts',
    check: (state: SimulatedState): InvariantResult => {
      let totalVaultDebt = 0n;
      for (const vault of state.vaults.values()) {
        if (vault.status === 'active') {
          totalVaultDebt += vault.debt;
        }
      }
      const passed = totalVaultDebt === state.tokenSupply;
      return {
        passed,
        message: passed
          ? `Supply: ${state.tokenSupply}`
          : `Supply mismatch: token=${state.tokenSupply}, vaults=${totalVaultDebt}`,
        severity: passed ? 'info' : 'critical',
      };
    },
  },
  {
    name: 'INV-SUP-002',
    description: 'No negative balances possible',
    check: (state: SimulatedState): InvariantResult => {
      const violations: string[] = [];
      for (const [id, user] of state.users) {
        if (user.btcBalance < 0n) {
          violations.push(`User ${id} has negative BTC balance: ${user.btcBalance}`);
        }
        if (user.zkusdBalance < 0n) {
          violations.push(`User ${id} has negative zkUSD balance: ${user.zkusdBalance}`);
        }
        if (user.spDeposit < 0n) {
          violations.push(`User ${id} has negative SP deposit: ${user.spDeposit}`);
        }
      }
      return {
        passed: violations.length === 0,
        message: violations.join('; '),
        severity: violations.length > 0 ? 'critical' : 'info',
      };
    },
  },
  {
    name: 'INV-SP-001',
    description: 'Stability pool deposits cannot exceed total supply',
    check: (state: SimulatedState): InvariantResult => {
      const passed = state.stabilityPool.totalDeposits <= state.tokenSupply;
      return {
        passed,
        message: passed
          ? `SP deposits: ${state.stabilityPool.totalDeposits}`
          : `SP deposits ${state.stabilityPool.totalDeposits} exceed supply ${state.tokenSupply}`,
        severity: passed ? 'info' : 'critical',
      };
    },
  },
  {
    name: 'INV-VLT-001',
    description: 'Vault count matches active vault count',
    check: (state: SimulatedState): InvariantResult => {
      let activeCount = 0;
      for (const vault of state.vaults.values()) {
        if (vault.status === 'active') activeCount++;
      }
      const passed = activeCount === state.protocol.activeVaultCount;
      return {
        passed,
        message: passed
          ? `Active vaults: ${activeCount}`
          : `Count mismatch: actual=${activeCount}, protocol=${state.protocol.activeVaultCount}`,
        severity: passed ? 'info' : 'warning',
      };
    },
  },
  {
    name: 'INV-LIQ-001',
    description: 'Liquidations only occur for undercollateralized vaults',
    check: (state: SimulatedState): InvariantResult => {
      // This is checked during action execution, here we just verify final state
      const violations: string[] = [];
      for (const vault of state.vaults.values()) {
        if (vault.status === 'liquidated') {
          // Verify the vault was actually undercollateralized at liquidation
          // We can't check historical state here, but we verify status consistency
          if (vault.collateral > 0n || vault.debt > 0n) {
            violations.push(`Liquidated vault ${vault.id.slice(0, 8)} still has assets`);
          }
        }
      }
      return {
        passed: violations.length === 0,
        message: violations.join('; '),
        severity: violations.length > 0 ? 'warning' : 'info',
      };
    },
  },
];

// ============================================================================
// Action Simulator
// ============================================================================

export class ActionSimulator {
  private state: SimulatedState;
  private metrics: MetricsCollector;
  private errors: ActionError[] = [];
  private userIdCounter = 0;
  private vaultIdCounter = 0;

  constructor(state: SimulatedState, metrics: MetricsCollector) {
    this.state = state;
    this.metrics = metrics;
  }

  /**
   * Execute a random action based on distribution
   */
  async executeRandomAction(
    distribution: ActionDistribution
  ): Promise<boolean> {
    const actionType = this.selectAction(distribution);
    return this.executeAction(actionType);
  }

  /**
   * Execute a specific action type
   */
  async executeAction(actionType: ActionType): Promise<boolean> {
    const startTime = performance.now();
    let success = false;
    let error: string | undefined;

    try {
      switch (actionType) {
        case 'open_vault':
          success = this.executeOpenVault();
          break;
        case 'close_vault':
          success = this.executeCloseVault();
          break;
        case 'adjust_vault':
          success = this.executeAdjustVault();
          break;
        case 'deposit_sp':
          success = this.executeDepositSP();
          break;
        case 'withdraw_sp':
          success = this.executeWithdrawSP();
          break;
        case 'liquidate':
          success = this.executeLiquidation();
          break;
        case 'redeem':
          success = this.executeRedemption();
          break;
        default:
          error = `Unknown action type: ${actionType}`;
      }
    } catch (e) {
      success = false;
      error = e instanceof Error ? e.message : String(e);
      this.errors.push({
        timestamp: Date.now(),
        action: actionType,
        error,
      });
    }

    const latency = performance.now() - startTime;
    this.metrics.recordAction({
      action: actionType,
      success,
      latency,
      timestamp: Date.now(),
      error,
    });

    return success;
  }

  private selectAction(distribution: ActionDistribution): ActionType {
    const total =
      distribution.openVault +
      distribution.closeVault +
      distribution.adjustVault +
      distribution.depositSP +
      distribution.withdrawSP +
      distribution.liquidate +
      distribution.redeem;

    const rand = Math.random() * total;
    let cumulative = 0;

    cumulative += distribution.openVault;
    if (rand < cumulative) return 'open_vault';

    cumulative += distribution.closeVault;
    if (rand < cumulative) return 'close_vault';

    cumulative += distribution.adjustVault;
    if (rand < cumulative) return 'adjust_vault';

    cumulative += distribution.depositSP;
    if (rand < cumulative) return 'deposit_sp';

    cumulative += distribution.withdrawSP;
    if (rand < cumulative) return 'withdraw_sp';

    cumulative += distribution.liquidate;
    if (rand < cumulative) return 'liquidate';

    return 'redeem';
  }

  private executeOpenVault(): boolean {
    // Select or create a user
    const user = this.getOrCreateUser();

    // Check if user has enough BTC
    const minCollateral = 10_000n; // 0.0001 BTC minimum
    if (user.btcBalance < minCollateral) {
      return false; // Not enough funds
    }

    // Random collateral between min and user's balance
    const collateral = this.randomBigint(minCollateral, user.btcBalance);

    // Calculate max debt at MCR
    const collateralValue = (collateral * this.state.currentPrice) / 100_000_000n;
    const maxDebt = (collateralValue * 10000n) / 11000n; // At MCR

    // Random debt between min and max
    const minDebt = 1_000_000_000n; // 10 zkUSD
    if (maxDebt < minDebt) {
      return false; // Collateral too low
    }

    const debt = this.randomBigint(minDebt, maxDebt);

    // Create vault
    const vaultId = this.generateVaultId();
    const now = Date.now();
    const icr = calculateICR(collateral, debt, this.state.currentPrice);

    const vault: SimulatedVault = {
      id: vaultId,
      owner: user.id,
      collateral,
      debt,
      status: 'active',
      createdAt: now,
      lastUpdated: now,
      icr,
    };

    // Update state
    this.state.vaults.set(vaultId, vault);
    user.btcBalance -= collateral;
    user.zkusdBalance += debt;
    user.vaultIds.push(vaultId);
    this.state.protocol.totalCollateral += collateral;
    this.state.protocol.totalDebt += debt;
    this.state.protocol.activeVaultCount++;
    this.state.tokenSupply += debt;

    return true;
  }

  private executeCloseVault(): boolean {
    // Find a user with a vault
    const user = this.findUserWithVault();
    if (!user || user.vaultIds.length === 0) {
      return false;
    }

    // Select a random vault to close
    const vaultId = user.vaultIds[Math.floor(Math.random() * user.vaultIds.length)];
    const vault = this.state.vaults.get(vaultId);
    if (!vault || vault.status !== 'active') {
      return false;
    }

    // Check if user has enough zkUSD to repay
    if (user.zkusdBalance < vault.debt) {
      return false;
    }

    // Close vault
    user.zkusdBalance -= vault.debt;
    user.btcBalance += vault.collateral;
    user.vaultIds = user.vaultIds.filter((id) => id !== vaultId);

    this.state.protocol.totalCollateral -= vault.collateral;
    this.state.protocol.totalDebt -= vault.debt;
    this.state.protocol.activeVaultCount--;
    this.state.tokenSupply -= vault.debt;

    vault.status = 'closed';
    vault.collateral = 0n;
    vault.debt = 0n;
    vault.lastUpdated = Date.now();

    return true;
  }

  private executeAdjustVault(): boolean {
    const user = this.findUserWithVault();
    if (!user || user.vaultIds.length === 0) {
      return false;
    }

    const vaultId = user.vaultIds[Math.floor(Math.random() * user.vaultIds.length)];
    const vault = this.state.vaults.get(vaultId);
    if (!vault || vault.status !== 'active') {
      return false;
    }

    // Random adjustment type
    const adjustType = Math.random();

    if (adjustType < 0.25 && user.btcBalance > 10_000n) {
      // Add collateral
      const addAmount = this.randomBigint(10_000n, user.btcBalance);
      vault.collateral += addAmount;
      user.btcBalance -= addAmount;
      this.state.protocol.totalCollateral += addAmount;
    } else if (adjustType < 0.5) {
      // Withdraw collateral (if safe)
      const maxWithdraw = vault.collateral / 4n; // Max 25% withdrawal
      if (maxWithdraw > 0n) {
        const newCollateral = vault.collateral - maxWithdraw;
        const newIcr = calculateICR(newCollateral, vault.debt, this.state.currentPrice);
        if (newIcr >= 11000) {
          vault.collateral = newCollateral;
          user.btcBalance += maxWithdraw;
          this.state.protocol.totalCollateral -= maxWithdraw;
        }
      }
    } else if (adjustType < 0.75) {
      // Mint more debt (if safe)
      const collateralValue = (vault.collateral * this.state.currentPrice) / 100_000_000n;
      const maxDebt = (collateralValue * 10000n) / 11000n;
      const availableMint = maxDebt > vault.debt ? maxDebt - vault.debt : 0n;
      if (availableMint > 1_000_000_000n) {
        const mintAmount = this.randomBigint(1_000_000_000n, availableMint);
        vault.debt += mintAmount;
        user.zkusdBalance += mintAmount;
        this.state.protocol.totalDebt += mintAmount;
        this.state.tokenSupply += mintAmount;
      }
    } else if (user.zkusdBalance > 0n && vault.debt > 1_000_000_000n) {
      // Repay debt
      const repayAmount = this.randomBigint(
        1n,
        user.zkusdBalance < vault.debt - 1_000_000_000n
          ? user.zkusdBalance
          : vault.debt - 1_000_000_000n
      );
      if (repayAmount > 0n) {
        vault.debt -= repayAmount;
        user.zkusdBalance -= repayAmount;
        this.state.protocol.totalDebt -= repayAmount;
        this.state.tokenSupply -= repayAmount;
      }
    }

    // Update ICR
    vault.icr = calculateICR(vault.collateral, vault.debt, this.state.currentPrice);
    vault.lastUpdated = Date.now();

    return true;
  }

  private executeDepositSP(): boolean {
    const user = this.getOrCreateUser();

    if (user.zkusdBalance < 1_000_000_000n) {
      return false; // Not enough zkUSD
    }

    const depositAmount = this.randomBigint(1_000_000_000n, user.zkusdBalance);

    user.zkusdBalance -= depositAmount;
    user.spDeposit += depositAmount;
    this.state.stabilityPool.totalDeposits += depositAmount;

    if (user.spDeposit === depositAmount) {
      this.state.stabilityPool.depositorCount++;
    }

    return true;
  }

  private executeWithdrawSP(): boolean {
    // Find a user with SP deposit
    const user = this.findUserWithSPDeposit();
    if (!user || user.spDeposit === 0n) {
      return false;
    }

    const withdrawAmount = this.randomBigint(1n, user.spDeposit);

    user.spDeposit -= withdrawAmount;
    user.zkusdBalance += withdrawAmount;
    this.state.stabilityPool.totalDeposits -= withdrawAmount;

    if (user.spDeposit === 0n) {
      this.state.stabilityPool.depositorCount--;
    }

    return true;
  }

  private executeLiquidation(): boolean {
    // Find an undercollateralized vault
    let targetVault: SimulatedVault | null = null;
    let targetOwner: SimulatedUser | null = null;

    for (const vault of this.state.vaults.values()) {
      if (vault.status !== 'active') continue;
      const icr = calculateICR(vault.collateral, vault.debt, this.state.currentPrice);
      if (icr < 11000) {
        targetVault = vault;
        targetOwner = this.state.users.get(vault.owner) ?? null;
        break;
      }
    }

    if (!targetVault || !targetOwner) {
      return false; // No liquidatable vaults
    }

    // Liquidate through stability pool if possible
    if (this.state.stabilityPool.totalDeposits >= targetVault.debt) {
      // Full liquidation through SP
      this.state.stabilityPool.totalDeposits -= targetVault.debt;
      this.state.stabilityPool.totalCollateralGains += targetVault.collateral;
    } else {
      // Partial liquidation - redistribute to other vaults
      // For simplicity, we just cancel the debt
    }

    // Update protocol state
    this.state.protocol.totalCollateral -= targetVault.collateral;
    this.state.protocol.totalDebt -= targetVault.debt;
    this.state.protocol.activeVaultCount--;
    this.state.tokenSupply -= targetVault.debt;

    // Update vault
    targetVault.status = 'liquidated';
    targetVault.collateral = 0n;
    targetVault.debt = 0n;
    targetVault.lastUpdated = Date.now();

    // Update owner
    targetOwner.vaultIds = targetOwner.vaultIds.filter((id) => id !== targetVault!.id);

    return true;
  }

  private executeRedemption(): boolean {
    // Find a user with zkUSD
    const user = this.findUserWithZkusd();
    if (!user || user.zkusdBalance < 1_000_000_000n) {
      return false;
    }

    // Find vault with lowest ICR (but still healthy)
    let targetVault: SimulatedVault | null = null;
    let lowestIcr = Number.MAX_SAFE_INTEGER;

    for (const vault of this.state.vaults.values()) {
      if (vault.status !== 'active') continue;
      const icr = calculateICR(vault.collateral, vault.debt, this.state.currentPrice);
      if (icr >= 11000 && icr < lowestIcr) {
        lowestIcr = icr;
        targetVault = vault;
      }
    }

    if (!targetVault) {
      return false;
    }

    // Redeem amount (max is user balance or vault debt)
    const redeemAmount = user.zkusdBalance < targetVault.debt
      ? user.zkusdBalance
      : targetVault.debt;

    // Calculate BTC to receive
    const btcReceived = (redeemAmount * 100_000_000n) / this.state.currentPrice;

    if (btcReceived > targetVault.collateral) {
      return false; // Not enough collateral
    }

    // Execute redemption
    user.zkusdBalance -= redeemAmount;
    user.btcBalance += btcReceived;
    targetVault.collateral -= btcReceived;
    targetVault.debt -= redeemAmount;
    this.state.protocol.totalCollateral -= btcReceived;
    this.state.protocol.totalDebt -= redeemAmount;
    this.state.tokenSupply -= redeemAmount;

    // Update vault ICR
    if (targetVault.debt > 0n) {
      targetVault.icr = calculateICR(targetVault.collateral, targetVault.debt, this.state.currentPrice);
    }

    targetVault.lastUpdated = Date.now();

    return true;
  }

  // Helper methods

  private getOrCreateUser(): SimulatedUser {
    // 70% chance to reuse existing user, 30% to create new
    if (this.state.users.size > 0 && Math.random() < 0.7) {
      const users = Array.from(this.state.users.values());
      return users[Math.floor(Math.random() * users.length)];
    }

    const user: SimulatedUser = {
      id: `user_${++this.userIdCounter}`,
      address: `addr_${this.userIdCounter}`,
      btcBalance: BigInt(Math.floor(Math.random() * 100_000_000)), // 0-1 BTC
      zkusdBalance: 0n,
      vaultIds: [],
      spDeposit: 0n,
    };

    this.state.users.set(user.id, user);
    return user;
  }

  private findUserWithVault(): SimulatedUser | null {
    for (const user of this.state.users.values()) {
      if (user.vaultIds.length > 0) {
        return user;
      }
    }
    return null;
  }

  private findUserWithSPDeposit(): SimulatedUser | null {
    for (const user of this.state.users.values()) {
      if (user.spDeposit > 0n) {
        return user;
      }
    }
    return null;
  }

  private findUserWithZkusd(): SimulatedUser | null {
    for (const user of this.state.users.values()) {
      if (user.zkusdBalance > 0n) {
        return user;
      }
    }
    return null;
  }

  private generateVaultId(): string {
    return `vault_${++this.vaultIdCounter}_${Date.now().toString(16)}`;
  }

  private randomBigint(min: bigint, max: bigint): bigint {
    if (max <= min) return min;
    const range = max - min;
    const randomValue = BigInt(Math.floor(Math.random() * Number(range)));
    return min + randomValue;
  }

  getErrors(): ActionError[] {
    return this.errors;
  }

  getState(): SimulatedState {
    return this.state;
  }
}

// ============================================================================
// Stress Test Runner
// ============================================================================

export class StressTestRunner {
  private config: StressTestConfig;
  private state: SimulatedState;
  private priceSimulator: PriceSimulator;
  private metrics: MetricsCollector;
  private actionSimulator: ActionSimulator;
  private invariants: InvariantCheck[];
  private violations: InvariantViolation[] = [];
  private priceHistory: PricePoint[] = [];
  private isRunning = false;

  constructor(config: StressTestConfig) {
    this.config = config;
    this.invariants = [...DEFAULT_INVARIANTS, ...(config.customInvariants ?? [])];
    this.metrics = new MetricsCollector();

    // Initialize state
    this.state = this.initializeState(config.initialState);

    // Initialize price simulator
    const basePrice = config.initialState?.initialPrice ?? 90_000_00000000n; // $90,000
    this.priceSimulator = new PriceSimulator(
      basePrice,
      config.priceScenario,
      config.duration
    );
    this.state.currentPrice = basePrice;

    // Initialize action simulator
    this.actionSimulator = new ActionSimulator(this.state, this.metrics);
  }

  private initializeState(initial?: InitialStateConfig): SimulatedState {
    const state: SimulatedState = {
      vaults: new Map(),
      users: new Map(),
      protocol: {
        totalCollateral: 0n,
        totalDebt: 0n,
        activeVaultCount: 0,
        baseRate: 50,
        lastFeeUpdateBlock: 0,
        admin: 'admin',
        isPaused: false,
      },
      stabilityPool: {
        totalDeposits: 0n,
        totalCollateralGains: 0n,
        depositorCount: 0,
        epochScale: 0,
        lastUpdated: 0,
      },
      currentPrice: initial?.initialPrice ?? 90_000_00000000n,
      tokenSupply: 0n,
      currentBlock: 0,
    };

    if (initial) {
      // Create initial vaults
      const collateralPerVault = initial.totalCollateral / BigInt(initial.vaultCount);
      const debtPerVault = initial.totalDebt / BigInt(initial.vaultCount);

      for (let i = 0; i < initial.vaultCount; i++) {
        const userId = `initial_user_${i}`;
        const vaultId = `initial_vault_${i}`;

        const user: SimulatedUser = {
          id: userId,
          address: `addr_${i}`,
          btcBalance: collateralPerVault / 2n, // Half as reserve
          zkusdBalance: debtPerVault,
          vaultIds: [vaultId],
          spDeposit: 0n,
        };

        const vault: SimulatedVault = {
          id: vaultId,
          owner: userId,
          collateral: collateralPerVault,
          debt: debtPerVault,
          status: 'active',
          createdAt: Date.now(),
          lastUpdated: Date.now(),
          icr: calculateICR(collateralPerVault, debtPerVault, state.currentPrice),
        };

        state.users.set(userId, user);
        state.vaults.set(vaultId, vault);
        state.protocol.totalCollateral += collateralPerVault;
        state.protocol.totalDebt += debtPerVault;
        state.protocol.activeVaultCount++;
        state.tokenSupply += debtPerVault;
      }

      // Setup stability pool
      if (initial.stabilityPoolDeposits > 0n) {
        state.stabilityPool.totalDeposits = initial.stabilityPoolDeposits;
        state.stabilityPool.depositorCount = 1;
      }
    }

    return state;
  }

  /**
   * Run the stress test
   */
  async run(): Promise<StressTestResult> {
    console.log(`\n[StressTest] Starting: ${this.config.name}`);
    console.log(`[StressTest] Duration: ${this.config.duration}s, Users: ${this.config.concurrentUsers}, Actions/sec: ${this.config.actionsPerSecond}`);
    console.log(`[StressTest] Price scenario: ${this.config.priceScenario}`);

    this.isRunning = true;
    const startTime = Date.now();
    const endTime = startTime + this.config.duration * 1000;

    const actionDistribution = this.config.actionDistribution ?? {
      openVault: 20,
      closeVault: 10,
      adjustVault: 30,
      depositSP: 15,
      withdrawSP: 10,
      liquidate: 10,
      redeem: 5,
    };

    // Record initial price
    this.priceHistory.push({
      timestamp: startTime,
      price: this.state.currentPrice,
    });

    // Main loop
    const actionInterval = 1000 / this.config.actionsPerSecond;
    let lastActionTime = startTime;
    let lastInvariantCheck = startTime;
    let lastPriceUpdate = startTime;
    const priceUpdateInterval = 1000; // Update price every second
    const invariantCheckInterval = 5000; // Check invariants every 5 seconds

    while (Date.now() < endTime && this.isRunning) {
      const now = Date.now();

      // Update price
      if (now - lastPriceUpdate >= priceUpdateInterval) {
        this.state.currentPrice = this.priceSimulator.tick();
        this.priceHistory.push({
          timestamp: now,
          price: this.state.currentPrice,
        });

        // Update all vault ICRs
        for (const vault of this.state.vaults.values()) {
          if (vault.status === 'active') {
            vault.icr = calculateICR(vault.collateral, vault.debt, this.state.currentPrice);
          }
        }

        lastPriceUpdate = now;
      }

      // Execute actions
      if (now - lastActionTime >= actionInterval) {
        // Execute multiple actions based on concurrent users
        const actionsThisTick = Math.min(
          this.config.concurrentUsers,
          Math.ceil(this.config.actionsPerSecond / 10)
        );

        const actionPromises: Promise<boolean>[] = [];
        for (let i = 0; i < actionsThisTick; i++) {
          actionPromises.push(this.actionSimulator.executeRandomAction(actionDistribution));
        }

        await Promise.all(actionPromises);
        lastActionTime = now;
      }

      // Check invariants periodically
      if (now - lastInvariantCheck >= invariantCheckInterval) {
        this.checkInvariants();
        lastInvariantCheck = now;
      }

      // Small delay to prevent CPU spinning
      await new Promise((resolve) => setTimeout(resolve, Math.max(1, actionInterval / 2)));
    }

    // Final invariant check
    this.checkInvariants();

    const duration = Date.now() - startTime;
    const stressMetrics = this.metrics.getMetrics();
    const errors = this.actionSimulator.getErrors();

    // Determine pass/fail
    const criticalViolations = this.violations.filter((v) => v.severity === 'critical');
    const passed = criticalViolations.length === 0 && stressMetrics.errorRate < 0.1;

    const result: StressTestResult = {
      name: this.config.name,
      passed,
      duration,
      totalActions: stressMetrics.totalActions,
      failedActions: stressMetrics.failedActions,
      invariantViolations: this.violations,
      metrics: stressMetrics,
      finalState: this.state,
      priceHistory: this.priceHistory,
      errors,
    };

    console.log(`\n[StressTest] Completed: ${this.config.name}`);
    console.log(`[StressTest] Result: ${passed ? 'PASSED' : 'FAILED'}`);
    console.log(`[StressTest] Actions: ${stressMetrics.totalActions}, Failed: ${stressMetrics.failedActions}`);
    console.log(`[StressTest] Invariant violations: ${this.violations.length}`);

    return result;
  }

  /**
   * Stop the test early
   */
  stop(): void {
    this.isRunning = false;
  }

  private checkInvariants(): void {
    for (const invariant of this.invariants) {
      const result = invariant.check(this.state);
      if (!result.passed) {
        this.violations.push({
          timestamp: Date.now(),
          invariant: invariant.name,
          description: result.message ?? invariant.description,
          severity: result.severity,
          state: {
            protocol: { ...this.state.protocol },
            currentPrice: this.state.currentPrice,
            tokenSupply: this.state.tokenSupply,
          },
        });
      }
    }
  }
}

// ============================================================================
// Export Types
// ============================================================================

export type {
  StressMetrics,
  LatencyMetrics,
  ActionMetric,
};
