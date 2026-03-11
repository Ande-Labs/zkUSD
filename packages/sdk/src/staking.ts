/**
 * Staking Service - sZkUSD yield-bearing staking
 *
 * Users can stake zkUSD to receive sZkUSD tokens that automatically
 * accrue yield from protocol fees.
 *
 * Based on exchange rate model (like yDAI/sDAI):
 * - 1 sZkUSD always represents a share of the total pool
 * - As fees accumulate, 1 sZkUSD becomes worth more zkUSD
 * - Stakers earn by holding sZkUSD
 */

import type { ZkUsdClient } from './client';

// ============================================================================
// Types
// ============================================================================

/** Staking pool state */
export interface StakingPoolState {
  /** Total zkUSD underlying in the pool */
  totalUnderlying: bigint;
  /** Total sZkUSD shares outstanding */
  totalShares: bigint;
  /** Accumulated fees pending distribution */
  pendingFees: bigint;
  /** Last block when fees were distributed */
  lastDistributionBlock: number;
  /** Total fees distributed (lifetime) */
  totalFeesDistributed: bigint;
  /** Current exchange rate (zkUSD per sZkUSD, with 18 decimals) */
  exchangeRate: bigint;
  /** Estimated APY in basis points */
  estimatedApyBps: number;
  /** Whether pool is paused */
  isPaused: boolean;
}

/** Staker position */
export interface StakerPosition {
  /** Owner address */
  owner: string;
  /** sZkUSD shares held */
  shares: bigint;
  /** Current zkUSD value of position */
  value: bigint;
  /** Block when position was created */
  createdAt: number;
  /** Unrealized gains (current value - original stake) */
  unrealizedGains: bigint;
}

/** Stake request parameters */
export interface StakeParams {
  /** Amount of zkUSD to stake (in base units, 8 decimals) */
  amount: bigint;
  /** Owner's address */
  ownerAddress: string;
  /** Owner's public key (hex) */
  ownerPubkey: string;
  /** UTXO containing zkUSD tokens */
  zkusdUtxo: string;
}

/** Unstake request parameters */
export interface UnstakeParams {
  /** Amount of sZkUSD shares to burn */
  shares: bigint;
  /** Owner's address */
  ownerAddress: string;
  /** Owner's public key (hex) */
  ownerPubkey: string;
  /** UTXO containing sZkUSD tokens */
  szkusdUtxo: string;
}

/** Stake result */
export interface StakeResult {
  /** sZkUSD shares minted */
  sharesMinted: bigint;
  /** Exchange rate at time of stake */
  exchangeRate: bigint;
  /** Estimated value in zkUSD */
  zkusdValue: bigint;
}

/** Unstake result */
export interface UnstakeResult {
  /** zkUSD amount returned */
  zkusdReturned: bigint;
  /** sZkUSD shares burned */
  sharesBurned: bigint;
  /** Profit earned (zkUsdReturned - original stake equivalent) */
  profit: bigint;
}

// ============================================================================
// Constants
// ============================================================================

/** Minimum stake amount (10 zkUSD with 8 decimals) */
const MIN_STAKE_AMOUNT = 10_00000000n;

/** Exchange rate precision (18 decimals) */
const RATE_PRECISION = 1_000_000_000_000_000_000n;

/** Initial exchange rate (1:1) */
const INITIAL_EXCHANGE_RATE = RATE_PRECISION;

// ============================================================================
// Service
// ============================================================================

/**
 * Service for staking zkUSD and earning yield through sZkUSD
 */
export class StakingService {
  private client: ZkUsdClient;

  constructor(client: ZkUsdClient) {
    this.client = client;
  }

  /**
   * Get current staking pool state
   */
  async getPoolState(): Promise<StakingPoolState> {
    // In production, this would fetch from the chain
    // For now, return demo state
    return {
      totalUnderlying: 1_000_000_00000000n, // 1M zkUSD
      totalShares: 950_000_00000000n,       // 950k sZkUSD
      pendingFees: 5_000_00000000n,         // 5k pending
      lastDistributionBlock: 125000,
      totalFeesDistributed: 50_000_00000000n, // 50k distributed lifetime
      exchangeRate: this.calculateExchangeRate(1_000_000_00000000n, 950_000_00000000n),
      estimatedApyBps: 500, // 5% estimated
      isPaused: false,
    };
  }

  /**
   * Get staker's current position
   */
  async getPosition(ownerAddress: string): Promise<StakerPosition | null> {
    // In production, this would look up UTXOs with sZkUSD
    // For now, return null (no position)
    return null;
  }

  /**
   * Calculate how many shares would be minted for a given zkUSD amount
   */
  calculateSharesForDeposit(zkusdAmount: bigint, poolState: StakingPoolState): bigint {
    if (poolState.totalShares === 0n || poolState.totalUnderlying === 0n) {
      // First deposit: 1:1
      return zkusdAmount;
    }

    return (zkusdAmount * poolState.totalShares) / poolState.totalUnderlying;
  }

  /**
   * Calculate how much zkUSD would be returned for burning shares
   */
  calculateZkusdForShares(shares: bigint, poolState: StakingPoolState): bigint {
    if (poolState.totalShares === 0n) {
      return shares;
    }

    return (shares * poolState.totalUnderlying) / poolState.totalShares;
  }

  /**
   * Calculate exchange rate (zkUSD per sZkUSD with 18 decimals)
   */
  calculateExchangeRate(totalUnderlying: bigint, totalShares: bigint): bigint {
    if (totalShares === 0n) {
      return INITIAL_EXCHANGE_RATE;
    }

    return (totalUnderlying * RATE_PRECISION) / totalShares;
  }

  /**
   * Calculate APY from fee data
   */
  calculateApy(feesLast30Days: bigint, totalStaked: bigint): number {
    if (totalStaked === 0n) {
      return 0;
    }

    // Annualize: (fees / 30 days) * 365 days
    const annualizedFees = (feesLast30Days * 365n) / 30n;
    const apyBps = Number((annualizedFees * 10000n) / totalStaked);

    return apyBps;
  }

  /**
   * Preview a stake operation
   */
  async previewStake(params: StakeParams): Promise<StakeResult> {
    if (params.amount < MIN_STAKE_AMOUNT) {
      throw new Error(`Minimum stake is 10 zkUSD (${MIN_STAKE_AMOUNT} base units)`);
    }

    const poolState = await this.getPoolState();
    const sharesMinted = this.calculateSharesForDeposit(params.amount, poolState);

    return {
      sharesMinted,
      exchangeRate: poolState.exchangeRate,
      zkusdValue: params.amount, // At deposit time, value equals deposit
    };
  }

  /**
   * Preview an unstake operation
   */
  async previewUnstake(params: UnstakeParams): Promise<UnstakeResult> {
    const poolState = await this.getPoolState();
    const zkusdReturned = this.calculateZkusdForShares(params.shares, poolState);

    // Calculate approximate profit
    // In real implementation, would need to know original deposit amount
    const originalValue = params.shares; // Simplified: assume 1:1 at deposit
    const profit = zkusdReturned - originalValue;

    return {
      zkusdReturned,
      sharesBurned: params.shares,
      profit: profit > 0n ? profit : 0n,
    };
  }

  /**
   * Build a stake spell (not implemented - placeholder for future)
   */
  async buildStakeSpell(_params: StakeParams): Promise<never> {
    throw new Error('Staking spells not yet implemented. Coming soon!');
  }

  /**
   * Build an unstake spell (not implemented - placeholder for future)
   */
  async buildUnstakeSpell(_params: UnstakeParams): Promise<never> {
    throw new Error('Unstaking spells not yet implemented. Coming soon!');
  }

  /**
   * Format exchange rate for display
   * Example: 1.052631 means 1 sZkUSD = 1.052631 zkUSD
   */
  formatExchangeRate(rate: bigint): string {
    const wholePart = rate / RATE_PRECISION;
    const fractionalPart = (rate % RATE_PRECISION) / (RATE_PRECISION / 1_000_000n);
    return `${wholePart}.${fractionalPart.toString().padStart(6, '0')}`;
  }

  /**
   * Format APY for display
   * Example: 500 bps -> "5.00%"
   */
  formatApy(apyBps: number): string {
    return `${(apyBps / 100).toFixed(2)}%`;
  }
}
