/**
 * zkUSD Protocol Simulation Engine
 *
 * A comprehensive simulation environment for testing the zkUSD protocol
 * under various market conditions and user behaviors.
 *
 * Features:
 * - Multi-user simulation
 * - Price movement simulation (crashes, pumps, volatility)
 * - Liquidation mechanics
 * - Stability pool interactions
 * - Protocol invariant validation
 *
 * @module simulation
 */

import {
  PROTOCOL_CONSTANTS,
  MCR,
  CCR,
  MIN_DEBT,
  type Vault,
  type VaultStatus,
  type ProtocolState,
  type StabilityPoolState,
  type StabilityPoolDeposit,
} from '@zkusd/types';
import {
  calculateICR,
  calculateLiquidationPrice,
  calculateMaxMintable,
  calculateRequiredCollateral,
  isVaultHealthy,
  isVaultCritical,
} from '@zkusd/utils';
import { validateAllInvariants, type InvariantResult, type InvariantViolation } from './invariants';

// ============================================================================
// Configuration Types
// ============================================================================

/**
 * Configuration for a simulation run
 */
export interface SimulationConfig {
  /** Number of simulated users */
  numUsers: number;
  /** Initial BTC price in USD (8 decimals) */
  initialBtcPrice: bigint;
  /** Duration in blocks */
  simulationDuration: number;
  /** Price volatility factor (0-1, where 0.1 = 10% max swing per block) */
  priceVolatility: number;
  /** Whether liquidations are enabled */
  liquidationEnabled: boolean;
  /** Random seed for reproducibility */
  seed?: number;
  /** Minimum collateral per vault in sats */
  minCollateral?: bigint;
  /** Maximum collateral per vault in sats */
  maxCollateral?: bigint;
  /** Minimum ICR target for new vaults (basis points) */
  minTargetICR?: number;
  /** Maximum ICR target for new vaults (basis points) */
  maxTargetICR?: number;
}

/**
 * Default simulation configuration
 */
export const DEFAULT_CONFIG: SimulationConfig = {
  numUsers: 10,
  initialBtcPrice: 90_000_00000000n, // $90,000
  simulationDuration: 100,
  priceVolatility: 0.05, // 5% max swing per block
  liquidationEnabled: true,
  minCollateral: 1_000_000n, // 0.01 BTC
  maxCollateral: 100_000_000n, // 1 BTC
  minTargetICR: 15000, // 150%
  maxTargetICR: 25000, // 250%
};

// ============================================================================
// Simulated Entity Types
// ============================================================================

/**
 * A simulated user in the protocol
 */
export interface SimulatedUser {
  /** Unique user identifier */
  id: string;
  /** BTC balance in satoshis */
  btcBalance: bigint;
  /** zkUSD balance (8 decimals) */
  zkusdBalance: bigint;
  /** User's active vaults */
  vaults: SimulatedVault[];
  /** Amount deposited in stability pool */
  spDeposit: bigint;
  /** Collateral gains from liquidations */
  collateralGains: bigint;
  /** Total fees paid */
  totalFeesPaid: bigint;
  /** Number of operations performed */
  operationCount: number;
}

/**
 * A simulated vault
 */
export interface SimulatedVault {
  /** Unique vault identifier */
  id: string;
  /** Owner user ID */
  ownerId: string;
  /** Collateral in satoshis */
  collateral: bigint;
  /** Debt in zkUSD (8 decimals) */
  debt: bigint;
  /** Interest rate in basis points */
  interestRate: number;
  /** Block number when created */
  createdAt: number;
  /** Block number of last update */
  lastUpdated: number;
  /** Accrued interest */
  accruedInterest: bigint;
  /** Vault status */
  status: VaultStatus;
}

/**
 * Protocol state snapshot
 */
export interface SimulatedProtocolState {
  /** Total collateral across all vaults */
  totalCollateral: bigint;
  /** Total debt across all vaults */
  totalDebt: bigint;
  /** Number of active vaults */
  activeVaultCount: number;
  /** Current base rate */
  baseRate: number;
  /** Total zkUSD supply */
  totalSupply: bigint;
  /** Current BTC price */
  btcPrice: bigint;
  /** Current block number */
  currentBlock: number;
  /** Is protocol paused */
  isPaused: boolean;
}

/**
 * Stability pool state
 */
export interface SimulatedStabilityPool {
  /** Total zkUSD deposited */
  totalDeposits: bigint;
  /** Total collateral from liquidations */
  totalCollateralGains: bigint;
  /** Number of depositors */
  depositorCount: number;
  /** Deposits by user ID */
  deposits: Map<string, SimulatedSPDeposit>;
}

/**
 * Stability pool deposit
 */
export interface SimulatedSPDeposit {
  userId: string;
  amount: bigint;
  collateralGain: bigint;
  depositBlock: number;
}

// ============================================================================
// Event Types
// ============================================================================

/**
 * Types of events that can occur during simulation
 */
export type SimulationEventType =
  | 'vault_opened'
  | 'vault_closed'
  | 'vault_adjusted'
  | 'vault_liquidated'
  | 'sp_deposit'
  | 'sp_withdraw'
  | 'price_update'
  | 'block_advance'
  | 'invariant_violation';

/**
 * A simulation event
 */
export interface SimulationEvent {
  type: SimulationEventType;
  block: number;
  timestamp: number;
  data: Record<string, unknown>;
}

/**
 * Liquidation event data
 */
export interface LiquidationEvent {
  vaultId: string;
  ownerId: string;
  collateral: bigint;
  debt: bigint;
  icr: number;
  btcPrice: bigint;
  spOffset: bigint;
  redistributed: bigint;
}

// ============================================================================
// Simulation Statistics
// ============================================================================

/**
 * Statistics collected during simulation
 */
export interface SimulationStats {
  /** Total vaults opened */
  totalVaultsOpened: number;
  /** Total vaults closed voluntarily */
  totalVaultsClosed: number;
  /** Total vaults liquidated */
  totalLiquidations: number;
  /** Total collateral liquidated */
  totalCollateralLiquidated: bigint;
  /** Total debt offset by SP */
  totalDebtOffset: bigint;
  /** Total debt redistributed */
  totalDebtRedistributed: bigint;
  /** Peak protocol TVL */
  peakTVL: bigint;
  /** Minimum global CR seen */
  minGlobalCR: number;
  /** Maximum global CR seen */
  maxGlobalCR: number;
  /** Price at simulation end */
  finalPrice: bigint;
  /** Price change percentage */
  priceChangePercent: number;
  /** Number of invariant violations */
  invariantViolations: number;
  /** Events log */
  events: SimulationEvent[];
}

// ============================================================================
// Simulation Result
// ============================================================================

/**
 * Result of a simulation run
 */
export interface SimulationResult {
  /** Whether simulation completed successfully */
  success: boolean;
  /** Configuration used */
  config: SimulationConfig;
  /** Final protocol state */
  protocolState: SimulatedProtocolState;
  /** Final stability pool state */
  stabilityPool: SimulatedStabilityPool;
  /** Final user states */
  users: SimulatedUser[];
  /** Simulation statistics */
  stats: SimulationStats;
  /** Invariant validation result */
  invariantResult: InvariantResult;
  /** Error message if failed */
  error?: string;
}

// ============================================================================
// Random Number Generator (Seeded)
// ============================================================================

/**
 * Seeded random number generator for reproducible simulations
 */
class SeededRandom {
  private seed: number;

  constructor(seed: number = Date.now()) {
    this.seed = seed;
  }

  /**
   * Generate a random number between 0 and 1
   */
  next(): number {
    // Mulberry32 algorithm
    let t = (this.seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /**
   * Generate a random integer in range [min, max]
   */
  nextInt(min: number, max: number): number {
    return Math.floor(this.next() * (max - min + 1)) + min;
  }

  /**
   * Generate a random bigint in range [min, max]
   */
  nextBigInt(min: bigint, max: bigint): bigint {
    const range = Number(max - min);
    return min + BigInt(Math.floor(this.next() * range));
  }

  /**
   * Generate a random boolean with given probability
   */
  nextBoolean(probability: number = 0.5): boolean {
    return this.next() < probability;
  }
}

// ============================================================================
// Protocol Simulator
// ============================================================================

/**
 * Main simulation engine for zkUSD protocol
 */
export class ProtocolSimulator {
  private config: SimulationConfig;
  private rng: SeededRandom;

  // State
  private users: Map<string, SimulatedUser> = new Map();
  private vaults: Map<string, SimulatedVault> = new Map();
  private protocolState: SimulatedProtocolState;
  private stabilityPool: SimulatedStabilityPool;
  private vaultCounter = 0;
  private userCounter = 0;

  // Statistics
  private stats: SimulationStats;
  private events: SimulationEvent[] = [];

  constructor(config: Partial<SimulationConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.rng = new SeededRandom(this.config.seed ?? Date.now());

    // Initialize protocol state
    this.protocolState = {
      totalCollateral: 0n,
      totalDebt: 0n,
      activeVaultCount: 0,
      baseRate: 50, // 0.5%
      totalSupply: 0n,
      btcPrice: this.config.initialBtcPrice,
      currentBlock: 0,
      isPaused: false,
    };

    // Initialize stability pool
    this.stabilityPool = {
      totalDeposits: 0n,
      totalCollateralGains: 0n,
      depositorCount: 0,
      deposits: new Map(),
    };

    // Initialize statistics
    this.stats = {
      totalVaultsOpened: 0,
      totalVaultsClosed: 0,
      totalLiquidations: 0,
      totalCollateralLiquidated: 0n,
      totalDebtOffset: 0n,
      totalDebtRedistributed: 0n,
      peakTVL: 0n,
      minGlobalCR: Number.MAX_SAFE_INTEGER,
      maxGlobalCR: 0,
      finalPrice: this.config.initialBtcPrice,
      priceChangePercent: 0,
      invariantViolations: 0,
      events: [],
    };
  }

  // ==========================================================================
  // Initialization
  // ==========================================================================

  /**
   * Initialize the simulation with users
   */
  initialize(): void {
    for (let i = 0; i < this.config.numUsers; i++) {
      this.addUser();
    }
  }

  /**
   * Add a new user to the simulation
   */
  addUser(initialBtc?: bigint, initialZkUsd?: bigint): SimulatedUser {
    const userId = `user_${++this.userCounter}`;

    const user: SimulatedUser = {
      id: userId,
      btcBalance: initialBtc ?? this.rng.nextBigInt(
        this.config.minCollateral! * 10n,
        this.config.maxCollateral! * 10n
      ),
      zkusdBalance: initialZkUsd ?? 0n,
      vaults: [],
      spDeposit: 0n,
      collateralGains: 0n,
      totalFeesPaid: 0n,
      operationCount: 0,
    };

    this.users.set(userId, user);
    return user;
  }

  // ==========================================================================
  // Vault Operations
  // ==========================================================================

  /**
   * Open a new vault for a user
   */
  openVault(
    userId: string,
    collateral: bigint,
    debt: bigint
  ): { success: boolean; vaultId?: string; error?: string } {
    const user = this.users.get(userId);
    if (!user) {
      return { success: false, error: 'User not found' };
    }

    // Validate user has enough BTC
    if (user.btcBalance < collateral) {
      return { success: false, error: 'Insufficient BTC balance' };
    }

    // Validate minimum debt
    if (debt < MIN_DEBT) {
      return { success: false, error: `Debt below minimum (${MIN_DEBT})` };
    }

    // Calculate ICR
    const icr = calculateICR(collateral, debt, this.protocolState.btcPrice);
    if (icr < MCR) {
      return { success: false, error: `ICR ${icr} below MCR ${MCR}` };
    }

    // Calculate fee
    const fee = this.calculateOpeningFee(debt);

    // Create vault
    const vaultId = `vault_${++this.vaultCounter}`;
    const vault: SimulatedVault = {
      id: vaultId,
      ownerId: userId,
      collateral,
      debt: debt + PROTOCOL_CONSTANTS.GAS_COMPENSATION, // Include liquidation reserve
      interestRate: 100, // 1%
      createdAt: this.protocolState.currentBlock,
      lastUpdated: this.protocolState.currentBlock,
      accruedInterest: 0n,
      status: 'active',
    };

    // Update user state
    user.btcBalance -= collateral;
    user.zkusdBalance += debt - fee;
    user.totalFeesPaid += fee;
    user.vaults.push(vault);
    user.operationCount++;

    // Update protocol state
    this.vaults.set(vaultId, vault);
    this.protocolState.totalCollateral += collateral;
    this.protocolState.totalDebt += vault.debt;
    this.protocolState.activeVaultCount++;
    this.protocolState.totalSupply += debt;

    // Update stats
    this.stats.totalVaultsOpened++;
    this.updateTVLStats();

    // Log event
    this.logEvent('vault_opened', {
      vaultId,
      userId,
      collateral: collateral.toString(),
      debt: debt.toString(),
      icr,
      fee: fee.toString(),
    });

    return { success: true, vaultId };
  }

  /**
   * Close a vault and return collateral
   */
  closeVault(
    userId: string,
    vaultId: string
  ): { success: boolean; error?: string } {
    const user = this.users.get(userId);
    const vault = this.vaults.get(vaultId);

    if (!user || !vault) {
      return { success: false, error: 'User or vault not found' };
    }

    if (vault.ownerId !== userId) {
      return { success: false, error: 'Not vault owner' };
    }

    if (vault.status !== 'active') {
      return { success: false, error: 'Vault not active' };
    }

    // Calculate total debt (including interest and gas compensation)
    const totalDebt = vault.debt + vault.accruedInterest;
    const debtToRepay = totalDebt - PROTOCOL_CONSTANTS.GAS_COMPENSATION;

    // Check user has enough zkUSD
    if (user.zkusdBalance < debtToRepay) {
      return { success: false, error: 'Insufficient zkUSD to repay debt' };
    }

    // Close vault
    vault.status = 'closed';
    user.zkusdBalance -= debtToRepay;
    user.btcBalance += vault.collateral;
    user.operationCount++;

    // Update protocol state
    this.protocolState.totalCollateral -= vault.collateral;
    this.protocolState.totalDebt -= totalDebt;
    this.protocolState.activeVaultCount--;
    this.protocolState.totalSupply -= debtToRepay;

    // Remove from user's vaults
    const vaultIndex = user.vaults.findIndex(v => v.id === vaultId);
    if (vaultIndex !== -1) {
      user.vaults.splice(vaultIndex, 1);
    }

    // Update stats
    this.stats.totalVaultsClosed++;

    // Log event
    this.logEvent('vault_closed', {
      vaultId,
      userId,
      collateralReturned: vault.collateral.toString(),
      debtRepaid: debtToRepay.toString(),
    });

    return { success: true };
  }

  /**
   * Adjust a vault's collateral and/or debt
   */
  adjustVault(
    userId: string,
    vaultId: string,
    collateralDelta: bigint,
    debtDelta: bigint
  ): { success: boolean; error?: string } {
    const user = this.users.get(userId);
    const vault = this.vaults.get(vaultId);

    if (!user || !vault) {
      return { success: false, error: 'User or vault not found' };
    }

    if (vault.ownerId !== userId) {
      return { success: false, error: 'Not vault owner' };
    }

    if (vault.status !== 'active') {
      return { success: false, error: 'Vault not active' };
    }

    // Calculate new values
    const newCollateral = vault.collateral + collateralDelta;
    const newDebt = vault.debt + debtDelta;

    // Validate collateral change
    if (collateralDelta > 0n && user.btcBalance < collateralDelta) {
      return { success: false, error: 'Insufficient BTC for collateral increase' };
    }

    // Validate debt change
    if (debtDelta < 0n) {
      // Repaying debt
      const repayAmount = -debtDelta;
      if (user.zkusdBalance < repayAmount) {
        return { success: false, error: 'Insufficient zkUSD to repay' };
      }
    }

    // Validate new position
    if (newCollateral <= 0n) {
      return { success: false, error: 'Collateral must be positive' };
    }

    if (newDebt < MIN_DEBT + PROTOCOL_CONSTANTS.GAS_COMPENSATION) {
      return { success: false, error: 'Debt below minimum' };
    }

    // Check new ICR
    const newICR = calculateICR(newCollateral, newDebt, this.protocolState.btcPrice);
    if (newICR < MCR) {
      return { success: false, error: `New ICR ${newICR} below MCR ${MCR}` };
    }

    // Calculate fee for debt increase
    let fee = 0n;
    if (debtDelta > 0n) {
      fee = this.calculateOpeningFee(debtDelta);
    }

    // Apply changes
    const oldCollateral = vault.collateral;
    const oldDebt = vault.debt;

    vault.collateral = newCollateral;
    vault.debt = newDebt;
    vault.lastUpdated = this.protocolState.currentBlock;

    // Update user state
    user.btcBalance -= collateralDelta;
    if (debtDelta > 0n) {
      user.zkusdBalance += debtDelta - fee;
      user.totalFeesPaid += fee;
    } else {
      user.zkusdBalance += debtDelta; // debtDelta is negative, so this subtracts
    }
    user.operationCount++;

    // Update protocol state
    this.protocolState.totalCollateral += collateralDelta;
    this.protocolState.totalDebt += debtDelta;
    if (debtDelta > 0n) {
      this.protocolState.totalSupply += debtDelta;
    } else {
      this.protocolState.totalSupply += debtDelta; // Negative, so reduces supply
    }

    // Update stats
    this.updateTVLStats();

    // Log event
    this.logEvent('vault_adjusted', {
      vaultId,
      userId,
      collateralDelta: collateralDelta.toString(),
      debtDelta: debtDelta.toString(),
      newICR,
      fee: fee.toString(),
    });

    return { success: true };
  }

  // ==========================================================================
  // Stability Pool Operations
  // ==========================================================================

  /**
   * Deposit zkUSD to stability pool
   */
  depositToSP(
    userId: string,
    amount: bigint
  ): { success: boolean; error?: string } {
    const user = this.users.get(userId);
    if (!user) {
      return { success: false, error: 'User not found' };
    }

    if (amount <= 0n) {
      return { success: false, error: 'Amount must be positive' };
    }

    if (user.zkusdBalance < amount) {
      return { success: false, error: 'Insufficient zkUSD balance' };
    }

    // Get or create deposit
    let deposit = this.stabilityPool.deposits.get(userId);
    const isNewDepositor = !deposit;

    if (!deposit) {
      deposit = {
        userId,
        amount: 0n,
        collateralGain: 0n,
        depositBlock: this.protocolState.currentBlock,
      };
      this.stabilityPool.deposits.set(userId, deposit);
    }

    // Update deposit
    deposit.amount += amount;
    user.zkusdBalance -= amount;
    user.spDeposit += amount;
    user.operationCount++;

    // Update stability pool
    this.stabilityPool.totalDeposits += amount;
    if (isNewDepositor) {
      this.stabilityPool.depositorCount++;
    }

    // Log event
    this.logEvent('sp_deposit', {
      userId,
      amount: amount.toString(),
      newTotalDeposit: deposit.amount.toString(),
    });

    return { success: true };
  }

  /**
   * Withdraw zkUSD from stability pool
   */
  withdrawFromSP(
    userId: string,
    amount: bigint
  ): { success: boolean; collateralClaimed?: bigint; error?: string } {
    const user = this.users.get(userId);
    const deposit = this.stabilityPool.deposits.get(userId);

    if (!user) {
      return { success: false, error: 'User not found' };
    }

    if (!deposit || deposit.amount === 0n) {
      return { success: false, error: 'No deposit found' };
    }

    // If amount is 0, withdraw all
    const withdrawAmount = amount === 0n ? deposit.amount : amount;

    if (withdrawAmount > deposit.amount) {
      return { success: false, error: 'Withdraw amount exceeds deposit' };
    }

    // Claim collateral gains
    const collateralClaimed = deposit.collateralGain;

    // Update deposit
    deposit.amount -= withdrawAmount;
    deposit.collateralGain = 0n;

    // Update user
    user.zkusdBalance += withdrawAmount;
    user.btcBalance += collateralClaimed;
    user.spDeposit -= withdrawAmount;
    user.collateralGains += collateralClaimed;
    user.operationCount++;

    // Update stability pool
    this.stabilityPool.totalDeposits -= withdrawAmount;
    this.stabilityPool.totalCollateralGains -= collateralClaimed;

    // Remove depositor if fully withdrawn
    if (deposit.amount === 0n) {
      this.stabilityPool.deposits.delete(userId);
      this.stabilityPool.depositorCount--;
    }

    // Log event
    this.logEvent('sp_withdraw', {
      userId,
      zkusdWithdrawn: withdrawAmount.toString(),
      collateralClaimed: collateralClaimed.toString(),
    });

    return { success: true, collateralClaimed };
  }

  // ==========================================================================
  // Price and Block Operations
  // ==========================================================================

  /**
   * Update BTC price
   */
  updatePrice(newPrice: bigint): void {
    const oldPrice = this.protocolState.btcPrice;
    this.protocolState.btcPrice = newPrice;

    // Update global CR stats
    this.updateGlobalCRStats();

    // Log event
    this.logEvent('price_update', {
      oldPrice: oldPrice.toString(),
      newPrice: newPrice.toString(),
      changePercent: Number((newPrice - oldPrice) * 100n / oldPrice),
    });
  }

  /**
   * Advance simulation by one block
   */
  advanceBlock(): void {
    this.protocolState.currentBlock++;

    // Accrue interest on all vaults
    this.accrueInterest();

    // Log event
    this.logEvent('block_advance', {
      block: this.protocolState.currentBlock,
    });
  }

  /**
   * Run liquidations for all undercollateralized vaults
   */
  runLiquidations(): LiquidationEvent[] {
    if (!this.config.liquidationEnabled) {
      return [];
    }

    const liquidations: LiquidationEvent[] = [];
    const vaultsToLiquidate: SimulatedVault[] = [];

    // Find all vaults below MCR
    for (const vault of this.vaults.values()) {
      if (vault.status !== 'active') continue;

      const icr = calculateICR(
        vault.collateral,
        vault.debt + vault.accruedInterest,
        this.protocolState.btcPrice
      );

      if (icr < MCR) {
        vaultsToLiquidate.push(vault);
      }
    }

    // Sort by ICR (lowest first)
    vaultsToLiquidate.sort((a, b) => {
      const icrA = calculateICR(a.collateral, a.debt, this.protocolState.btcPrice);
      const icrB = calculateICR(b.collateral, b.debt, this.protocolState.btcPrice);
      return icrA - icrB;
    });

    // Liquidate each vault
    for (const vault of vaultsToLiquidate) {
      const liquidation = this.liquidateVault(vault);
      if (liquidation) {
        liquidations.push(liquidation);
      }
    }

    return liquidations;
  }

  /**
   * Liquidate a single vault
   */
  private liquidateVault(vault: SimulatedVault): LiquidationEvent | null {
    const totalDebt = vault.debt + vault.accruedInterest;
    const icr = calculateICR(vault.collateral, totalDebt, this.protocolState.btcPrice);

    // Verify still liquidatable
    if (icr >= MCR) {
      return null;
    }

    const user = this.users.get(vault.ownerId);
    let spOffset = 0n;
    let redistributed = 0n;

    // Try to offset with stability pool
    if (this.stabilityPool.totalDeposits > 0n) {
      const debtToOffset = totalDebt < this.stabilityPool.totalDeposits
        ? totalDebt
        : this.stabilityPool.totalDeposits;

      spOffset = debtToOffset;

      // Calculate collateral to distribute proportionally
      const collateralToDistribute = (vault.collateral * debtToOffset) / totalDebt;

      // Distribute collateral gains to SP depositors
      this.distributeSPGains(collateralToDistribute);

      // Reduce each depositor's balance proportionally BEFORE updating totalDeposits
      const totalBeforeReduction = this.stabilityPool.totalDeposits;
      if (totalBeforeReduction > 0n) {
        for (const deposit of this.stabilityPool.deposits.values()) {
          const reduction = (deposit.amount * debtToOffset) / totalBeforeReduction;
          deposit.amount = deposit.amount > reduction ? deposit.amount - reduction : 0n;
        }
      }

      // Burn the offset debt from SP
      this.stabilityPool.totalDeposits -= debtToOffset;
    }

    // Redistribute remaining debt
    if (spOffset < totalDebt) {
      redistributed = totalDebt - spOffset;
      this.redistributeDebt(redistributed, vault.collateral * (totalDebt - spOffset) / totalDebt);
    }

    // Mark vault as liquidated
    vault.status = 'liquidated';

    // Update protocol state
    // Only subtract what was actually removed (SP offset portion collateral goes to SP depositors)
    // Redistributed collateral stays in remaining vaults
    const collateralToSP = (vault.collateral * spOffset) / totalDebt;
    const collateralRedistributed = vault.collateral - collateralToSP;

    // Total collateral decreases only by collateral distributed to SP (exits active vaults)
    this.protocolState.totalCollateral -= collateralToSP;
    // Total debt decreases only by SP offset (burned), redistributed debt stays
    this.protocolState.totalDebt -= spOffset;
    this.protocolState.activeVaultCount--;
    // Supply decreases by debt burned (minus gas compensation which is a reserve)
    this.protocolState.totalSupply -= spOffset > PROTOCOL_CONSTANTS.GAS_COMPENSATION
      ? spOffset - PROTOCOL_CONSTANTS.GAS_COMPENSATION
      : 0n;

    // Remove from user's vaults
    if (user) {
      const vaultIndex = user.vaults.findIndex(v => v.id === vault.id);
      if (vaultIndex !== -1) {
        user.vaults.splice(vaultIndex, 1);
      }
    }

    // Update stats
    this.stats.totalLiquidations++;
    this.stats.totalCollateralLiquidated += vault.collateral;
    this.stats.totalDebtOffset += spOffset;
    this.stats.totalDebtRedistributed += redistributed;

    const liquidationEvent: LiquidationEvent = {
      vaultId: vault.id,
      ownerId: vault.ownerId,
      collateral: vault.collateral,
      debt: totalDebt,
      icr,
      btcPrice: this.protocolState.btcPrice,
      spOffset,
      redistributed,
    };

    // Log event
    this.logEvent('vault_liquidated', liquidationEvent as unknown as Record<string, unknown>);

    return liquidationEvent;
  }

  /**
   * Distribute collateral gains to SP depositors
   */
  private distributeSPGains(collateral: bigint): void {
    if (this.stabilityPool.totalDeposits === 0n) return;

    for (const deposit of this.stabilityPool.deposits.values()) {
      const share = (deposit.amount * collateral) / this.stabilityPool.totalDeposits;
      deposit.collateralGain += share;
    }

    this.stabilityPool.totalCollateralGains += collateral;
  }

  /**
   * Redistribute debt and collateral to remaining vaults
   *
   * Note: Protocol totals are NOT updated here because:
   * - The liquidated vault's debt/collateral is subtracted in liquidateVault()
   * - Redistribution just moves existing debt/collateral to other vaults
   * - Adding to protocol totals here would double-count
   */
  private redistributeDebt(debt: bigint, collateral: bigint): void {
    const activeVaults = Array.from(this.vaults.values()).filter(
      v => v.status === 'active'
    );

    if (activeVaults.length === 0) return;

    // Redistribute proportionally based on collateral
    const totalCollateral = activeVaults.reduce((sum, v) => sum + v.collateral, 0n);

    if (totalCollateral === 0n) return;

    for (const vault of activeVaults) {
      vault.debt += (debt * vault.collateral) / totalCollateral;
      vault.collateral += (collateral * vault.collateral) / totalCollateral;
    }

    // NOTE: Do NOT update protocol state totals here!
    // The liquidation already subtracted the full vault amounts.
    // Redistribution moves debt/collateral between vaults, not into/out of protocol.
  }

  // ==========================================================================
  // Helper Methods
  // ==========================================================================

  /**
   * Calculate opening fee for a given debt
   */
  private calculateOpeningFee(debt: bigint): bigint {
    const feeRate = BigInt(this.protocolState.baseRate + 50); // base rate + 0.5% floor
    return (debt * feeRate) / 10000n;
  }

  /**
   * Accrue interest on all active vaults
   * Note: Interest accrual is tracked separately and updated in protocol state
   */
  private accrueInterest(): void {
    let totalInterestAccrued = 0n;

    for (const vault of this.vaults.values()) {
      if (vault.status !== 'active') continue;

      // Simple interest accrual (per block)
      // In reality, this would be more sophisticated
      const blocksElapsed = BigInt(this.protocolState.currentBlock - vault.lastUpdated);
      if (blocksElapsed <= 0n) continue;

      const interestRate = BigInt(vault.interestRate);
      const interest = (vault.debt * interestRate * blocksElapsed) / (10000n * 52560n); // Assume ~52560 blocks/year

      vault.accruedInterest += interest;
      totalInterestAccrued += interest;
      vault.lastUpdated = this.protocolState.currentBlock;
    }

    // Update protocol total debt to include accrued interest
    this.protocolState.totalDebt += totalInterestAccrued;
  }

  /**
   * Update TVL statistics
   */
  private updateTVLStats(): void {
    const tvl = this.protocolState.totalCollateral;
    if (tvl > this.stats.peakTVL) {
      this.stats.peakTVL = tvl;
    }
  }

  /**
   * Update global CR statistics
   */
  private updateGlobalCRStats(): void {
    if (this.protocolState.totalDebt === 0n) return;

    const collateralValue = (this.protocolState.totalCollateral * this.protocolState.btcPrice) / 100_000_000n;
    const globalCR = Number((collateralValue * 10000n) / this.protocolState.totalDebt);

    if (globalCR < this.stats.minGlobalCR) {
      this.stats.minGlobalCR = globalCR;
    }
    if (globalCR > this.stats.maxGlobalCR) {
      this.stats.maxGlobalCR = globalCR;
    }
  }

  /**
   * Log a simulation event
   */
  private logEvent(type: SimulationEventType, data: Record<string, unknown>): void {
    const event: SimulationEvent = {
      type,
      block: this.protocolState.currentBlock,
      timestamp: Date.now(),
      data,
    };
    this.events.push(event);
  }

  // ==========================================================================
  // State Access
  // ==========================================================================

  /**
   * Get current protocol state
   */
  getProtocolState(): SimulatedProtocolState {
    return { ...this.protocolState };
  }

  /**
   * Get current stability pool state
   */
  getStabilityPoolState(): SimulatedStabilityPool {
    return {
      totalDeposits: this.stabilityPool.totalDeposits,
      totalCollateralGains: this.stabilityPool.totalCollateralGains,
      depositorCount: this.stabilityPool.depositorCount,
      deposits: new Map(this.stabilityPool.deposits),
    };
  }

  /**
   * Get all users
   */
  getUsers(): SimulatedUser[] {
    return Array.from(this.users.values());
  }

  /**
   * Get a specific user
   */
  getUser(userId: string): SimulatedUser | undefined {
    return this.users.get(userId);
  }

  /**
   * Get all vaults
   */
  getVaults(): SimulatedVault[] {
    return Array.from(this.vaults.values());
  }

  /**
   * Get active vaults only
   */
  getActiveVaults(): SimulatedVault[] {
    return Array.from(this.vaults.values()).filter(v => v.status === 'active');
  }

  /**
   * Get current BTC price
   */
  getCurrentPrice(): bigint {
    return this.protocolState.btcPrice;
  }

  /**
   * Get current block number
   */
  getCurrentBlock(): number {
    return this.protocolState.currentBlock;
  }

  /**
   * Get global collateral ratio
   */
  getGlobalCR(): number {
    if (this.protocolState.totalDebt === 0n) {
      return Number.MAX_SAFE_INTEGER;
    }

    const collateralValue = (this.protocolState.totalCollateral * this.protocolState.btcPrice) / 100_000_000n;
    return Number((collateralValue * 10000n) / this.protocolState.totalDebt);
  }

  /**
   * Get events log
   */
  getEvents(): SimulationEvent[] {
    return [...this.events];
  }

  // ==========================================================================
  // Validation
  // ==========================================================================

  /**
   * Validate all protocol invariants
   */
  validateInvariants(): InvariantResult {
    return validateAllInvariants(
      this.protocolState,
      this.stabilityPool,
      Array.from(this.vaults.values()),
      Array.from(this.users.values())
    );
  }

  // ==========================================================================
  // Scenario Running
  // ==========================================================================

  /**
   * Run a complete simulation scenario
   */
  async runScenario(
    scenario: (simulator: ProtocolSimulator) => Promise<void> | void
  ): Promise<SimulationResult> {
    try {
      // Initialize
      this.initialize();

      // Run scenario
      await scenario(this);

      // Validate invariants
      const invariantResult = this.validateInvariants();

      // Update final stats
      this.stats.finalPrice = this.protocolState.btcPrice;
      this.stats.priceChangePercent = Number(
        (this.protocolState.btcPrice - this.config.initialBtcPrice) * 100n /
        this.config.initialBtcPrice
      );
      this.stats.events = [...this.events];
      this.stats.invariantViolations = invariantResult.violations.length;

      return {
        success: invariantResult.passed,
        config: this.config,
        protocolState: this.getProtocolState(),
        stabilityPool: this.getStabilityPoolState(),
        users: this.getUsers(),
        stats: this.stats,
        invariantResult,
      };
    } catch (error) {
      return {
        success: false,
        config: this.config,
        protocolState: this.getProtocolState(),
        stabilityPool: this.getStabilityPoolState(),
        users: this.getUsers(),
        stats: this.stats,
        invariantResult: {
          passed: false,
          violations: [{
            code: 'SIM_ERROR',
            message: error instanceof Error ? error.message : 'Unknown error',
            severity: 'critical',
          }],
          checkedAt: Date.now(),
        },
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }
}

// ============================================================================
// Exports
// ============================================================================

export { validateAllInvariants } from './invariants';
export type { InvariantResult, InvariantViolation } from './invariants';
