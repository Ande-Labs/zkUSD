//! sZkUSD Staking Module
//!
//! Implements yield-bearing staked zkUSD (sZkUSD) with automatic fee distribution.
//!
//! ## Features
//!
//! - **Stake zkUSD** → Receive sZkUSD receipt tokens
//! - **Automatic Yield**: Protocol fees distributed to stakers
//! - **Compounding**: Yield accrues to sZkUSD value (not separate rewards)
//! - **UTXO-Native**: All operations atomic and deterministic
//!
//! ## Exchange Rate Mechanism
//!
//! sZkUSD uses an increasing exchange rate model (like crvUSD/yDAI):
//! - Initially: 1 sZkUSD = 1 zkUSD
//! - As fees accumulate: 1 sZkUSD = 1.x zkUSD
//! - Stakers earn by holding sZkUSD as its value increases
//!
//! ## Example Flow
//!
//! 1. Pool has 1000 zkUSD staked, 1000 sZkUSD minted (rate = 1.0)
//! 2. 100 zkUSD fees added to pool
//! 3. Pool now has 1100 zkUSD, still 1000 sZkUSD (rate = 1.1)
//! 4. User unstakes 100 sZkUSD → receives 110 zkUSD

use crate::{ZkUsdError, ZkUsdResult};
use crate::errors::AmountErrorReason;
use borsh::{BorshDeserialize, BorshSerialize};
use serde::{Deserialize, Serialize};

// ============================================================================
// Constants
// ============================================================================

/// Minimum stake amount (10 zkUSD)
pub const MIN_STAKE_AMOUNT: u64 = 10 * 100_000_000;

/// Precision for exchange rate calculations (18 decimals)
pub const RATE_PRECISION: u128 = 1_000_000_000_000_000_000;

/// Initial exchange rate (1:1)
pub const INITIAL_EXCHANGE_RATE: u128 = RATE_PRECISION;

/// Minimum time between reward distributions (in blocks, ~1 hour)
pub const MIN_DISTRIBUTION_INTERVAL: u64 = 6;

/// Maximum single distribution (prevent manipulation)
pub const MAX_DISTRIBUTION_PERCENT: u64 = 10; // 10% of total staked

// ============================================================================
// Types
// ============================================================================

/// Global staking pool state
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, BorshSerialize, BorshDeserialize)]
pub struct StakingPoolState {
    /// Total zkUSD underlying in the pool
    pub total_underlying: u64,
    /// Total sZkUSD shares outstanding
    pub total_shares: u64,
    /// Accumulated fees pending distribution
    pub pending_fees: u64,
    /// Last block when fees were distributed
    pub last_distribution_block: u64,
    /// Total fees distributed (lifetime)
    pub total_fees_distributed: u64,
    /// Whether the pool is paused
    pub is_paused: bool,
}

impl Default for StakingPoolState {
    fn default() -> Self {
        Self::new()
    }
}

impl StakingPoolState {
    /// Create a new empty staking pool
    pub fn new() -> Self {
        Self {
            total_underlying: 0,
            total_shares: 0,
            pending_fees: 0,
            last_distribution_block: 0,
            total_fees_distributed: 0,
            is_paused: false,
        }
    }

    /// Current exchange rate (zkUSD per sZkUSD) with precision
    pub fn exchange_rate(&self) -> u128 {
        if self.total_shares == 0 {
            INITIAL_EXCHANGE_RATE
        } else {
            (self.total_underlying as u128)
                .saturating_mul(RATE_PRECISION)
                / self.total_shares as u128
        }
    }

    /// Convert zkUSD amount to sZkUSD shares
    pub fn zkusd_to_shares(&self, zkusd_amount: u64) -> u64 {
        if self.total_shares == 0 || self.total_underlying == 0 {
            // First stake: 1:1 ratio
            zkusd_amount
        } else {
            let shares = (zkusd_amount as u128)
                .saturating_mul(self.total_shares as u128)
                / self.total_underlying as u128;
            shares.min(u64::MAX as u128) as u64
        }
    }

    /// Convert sZkUSD shares to zkUSD amount
    pub fn shares_to_zkusd(&self, shares: u64) -> u64 {
        if self.total_shares == 0 {
            shares
        } else {
            let zkusd = (shares as u128)
                .saturating_mul(self.total_underlying as u128)
                / self.total_shares as u128;
            zkusd.min(u64::MAX as u128) as u64
        }
    }

    /// Check if fee distribution is allowed
    pub fn can_distribute(&self, current_block: u64) -> bool {
        !self.is_paused
            && self.pending_fees > 0
            && self.total_shares > 0
            && current_block >= self.last_distribution_block + MIN_DISTRIBUTION_INTERVAL
    }

    /// Calculate effective APY based on recent fee rate
    /// Returns APY in basis points (e.g., 500 = 5%)
    pub fn calculate_apy(&self, fees_last_year: u64) -> u64 {
        if self.total_underlying == 0 {
            return 0;
        }

        // APY = (fees / total_staked) * 10000
        ((fees_last_year as u128)
            .saturating_mul(10_000)
            / self.total_underlying as u128) as u64
    }
}

/// Individual staker position (tracked off-chain or via NFT)
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, BorshSerialize, BorshDeserialize)]
pub struct StakerPosition {
    /// Owner address
    pub owner: [u8; 32],
    /// sZkUSD shares held
    pub shares: u64,
    /// Block when position was created
    pub created_at: u64,
    /// Block when last modified
    pub last_updated: u64,
}

impl StakerPosition {
    /// Create a new staker position
    pub fn new(owner: [u8; 32], shares: u64, block_height: u64) -> Self {
        Self {
            owner,
            shares,
            created_at: block_height,
            last_updated: block_height,
        }
    }

    /// Current zkUSD value of position
    pub fn value(&self, pool: &StakingPoolState) -> u64 {
        pool.shares_to_zkusd(self.shares)
    }
}

/// Request to stake zkUSD
#[derive(Debug, Clone)]
pub struct StakeRequest {
    /// Staker's address
    pub owner: [u8; 32],
    /// Amount of zkUSD to stake
    pub zkusd_amount: u64,
    /// Current block height
    pub block_height: u64,
}

/// Result of staking operation
#[derive(Debug, Clone)]
pub struct StakeResult {
    /// sZkUSD shares minted
    pub shares_minted: u64,
    /// Updated pool state
    pub pool_state: StakingPoolState,
    /// Created/updated position
    pub position: StakerPosition,
}

/// Request to unstake
#[derive(Debug, Clone)]
pub struct UnstakeRequest {
    /// Staker's address
    pub owner: [u8; 32],
    /// sZkUSD shares to burn
    pub shares_amount: u64,
    /// Current block height
    pub block_height: u64,
}

/// Result of unstaking operation
#[derive(Debug, Clone)]
pub struct UnstakeResult {
    /// zkUSD amount returned
    pub zkusd_returned: u64,
    /// Updated pool state
    pub pool_state: StakingPoolState,
    /// Updated position (None if fully unstaked)
    pub position: Option<StakerPosition>,
}

/// Fee distribution result
#[derive(Debug, Clone)]
pub struct DistributionResult {
    /// Amount distributed
    pub amount_distributed: u64,
    /// New exchange rate
    pub new_exchange_rate: u128,
    /// Updated pool state
    pub pool_state: StakingPoolState,
}

// ============================================================================
// Core Functions
// ============================================================================

/// Stake zkUSD and receive sZkUSD shares
pub fn stake(
    pool: &StakingPoolState,
    existing_position: Option<&StakerPosition>,
    request: &StakeRequest,
) -> ZkUsdResult<StakeResult> {
    // Validate pool is not paused
    if pool.is_paused {
        return Err(ZkUsdError::ProtocolPaused);
    }

    // Validate minimum stake
    if request.zkusd_amount < MIN_STAKE_AMOUNT {
        return Err(ZkUsdError::InvalidAmount {
            amount: request.zkusd_amount,
            reason: AmountErrorReason::TooSmall,
        });
    }

    // Calculate shares to mint
    let shares_minted = pool.zkusd_to_shares(request.zkusd_amount);

    if shares_minted == 0 {
        return Err(ZkUsdError::InvalidAmount {
            amount: request.zkusd_amount,
            reason: AmountErrorReason::TooSmall,
        });
    }

    // Update pool state
    let mut new_pool = pool.clone();
    new_pool.total_underlying = new_pool.total_underlying.saturating_add(request.zkusd_amount);
    new_pool.total_shares = new_pool.total_shares.saturating_add(shares_minted);

    // Update or create position
    let position = if let Some(existing) = existing_position {
        StakerPosition {
            owner: existing.owner,
            shares: existing.shares.saturating_add(shares_minted),
            created_at: existing.created_at,
            last_updated: request.block_height,
        }
    } else {
        StakerPosition::new(request.owner, shares_minted, request.block_height)
    };

    Ok(StakeResult {
        shares_minted,
        pool_state: new_pool,
        position,
    })
}

/// Unstake sZkUSD and receive zkUSD
pub fn unstake(
    pool: &StakingPoolState,
    position: &StakerPosition,
    request: &UnstakeRequest,
) -> ZkUsdResult<UnstakeResult> {
    // Validate owner
    if position.owner != request.owner {
        return Err(ZkUsdError::Unauthorized {
            expected: position.owner,
            actual: request.owner,
        });
    }

    // Validate shares
    if request.shares_amount > position.shares {
        return Err(ZkUsdError::InvalidAmount {
            amount: request.shares_amount,
            reason: AmountErrorReason::TooLarge,
        });
    }

    if request.shares_amount == 0 {
        return Err(ZkUsdError::InvalidAmount {
            amount: 0,
            reason: AmountErrorReason::TooSmall,
        });
    }

    // Calculate zkUSD to return
    let zkusd_returned = pool.shares_to_zkusd(request.shares_amount);

    // Update pool state
    let mut new_pool = pool.clone();
    new_pool.total_underlying = new_pool.total_underlying.saturating_sub(zkusd_returned);
    new_pool.total_shares = new_pool.total_shares.saturating_sub(request.shares_amount);

    // Update position
    let remaining_shares = position.shares.saturating_sub(request.shares_amount);
    let updated_position = if remaining_shares > 0 {
        Some(StakerPosition {
            owner: position.owner,
            shares: remaining_shares,
            created_at: position.created_at,
            last_updated: request.block_height,
        })
    } else {
        None
    };

    Ok(UnstakeResult {
        zkusd_returned,
        pool_state: new_pool,
        position: updated_position,
    })
}

/// Add fees to pending distribution
pub fn add_fees(pool: &mut StakingPoolState, fee_amount: u64) {
    pool.pending_fees = pool.pending_fees.saturating_add(fee_amount);
}

/// Distribute pending fees to stakers
pub fn distribute_fees(
    pool: &StakingPoolState,
    current_block: u64,
) -> ZkUsdResult<DistributionResult> {
    if !pool.can_distribute(current_block) {
        return Err(ZkUsdError::InvalidOperation);
    }

    // Cap distribution at MAX_DISTRIBUTION_PERCENT
    let max_distribution = pool.total_underlying
        .saturating_mul(MAX_DISTRIBUTION_PERCENT as u64)
        / 100;
    let amount_to_distribute = pool.pending_fees.min(max_distribution);

    // Update pool state
    let mut new_pool = pool.clone();
    new_pool.total_underlying = new_pool.total_underlying.saturating_add(amount_to_distribute);
    new_pool.pending_fees = new_pool.pending_fees.saturating_sub(amount_to_distribute);
    new_pool.last_distribution_block = current_block;
    new_pool.total_fees_distributed = new_pool.total_fees_distributed.saturating_add(amount_to_distribute);

    let new_rate = new_pool.exchange_rate();

    Ok(DistributionResult {
        amount_distributed: amount_to_distribute,
        new_exchange_rate: new_rate,
        pool_state: new_pool,
    })
}

/// Calculate staking metrics
pub fn calculate_staking_metrics(pool: &StakingPoolState) -> StakingMetrics {
    StakingMetrics {
        total_staked: pool.total_underlying,
        total_shares: pool.total_shares,
        exchange_rate: pool.exchange_rate(),
        pending_fees: pool.pending_fees,
        total_fees_distributed: pool.total_fees_distributed,
    }
}

/// Staking metrics for display
#[derive(Debug, Clone)]
pub struct StakingMetrics {
    /// Total zkUSD staked
    pub total_staked: u64,
    /// Total sZkUSD shares
    pub total_shares: u64,
    /// Current exchange rate (with RATE_PRECISION)
    pub exchange_rate: u128,
    /// Fees pending distribution
    pub pending_fees: u64,
    /// Total fees distributed (lifetime)
    pub total_fees_distributed: u64,
}

// ============================================================================
// Tests
// ============================================================================

#[cfg(test)]
mod tests {
    use super::*;

    const ONE_ZKUSD: u64 = 100_000_000;

    fn test_owner() -> [u8; 32] {
        [1u8; 32]
    }

    fn other_owner() -> [u8; 32] {
        [2u8; 32]
    }

    #[test]
    fn test_initial_stake() {
        let pool = StakingPoolState::new();
        let request = StakeRequest {
            owner: test_owner(),
            zkusd_amount: 1000 * ONE_ZKUSD,
            block_height: 100,
        };

        let result = stake(&pool, None, &request).unwrap();

        // First stake should be 1:1
        assert_eq!(result.shares_minted, 1000 * ONE_ZKUSD);
        assert_eq!(result.pool_state.total_underlying, 1000 * ONE_ZKUSD);
        assert_eq!(result.pool_state.total_shares, 1000 * ONE_ZKUSD);
        assert_eq!(result.position.shares, 1000 * ONE_ZKUSD);
    }

    #[test]
    fn test_stake_after_fees() {
        // Start with 1000 zkUSD staked, 1000 shares
        let mut pool = StakingPoolState::new();
        pool.total_underlying = 1000 * ONE_ZKUSD;
        pool.total_shares = 1000 * ONE_ZKUSD;

        // Add 100 zkUSD fees (10% yield)
        pool.total_underlying += 100 * ONE_ZKUSD;

        // Exchange rate should be 1.1
        let rate = pool.exchange_rate();
        assert_eq!(rate, RATE_PRECISION * 11 / 10);

        // New staker deposits 110 zkUSD, should get 100 shares
        let request = StakeRequest {
            owner: other_owner(),
            zkusd_amount: 110 * ONE_ZKUSD,
            block_height: 200,
        };

        let result = stake(&pool, None, &request).unwrap();
        assert_eq!(result.shares_minted, 100 * ONE_ZKUSD);
    }

    #[test]
    fn test_unstake_with_yield() {
        // Pool with 1100 zkUSD, 1000 shares (rate = 1.1)
        let mut pool = StakingPoolState::new();
        pool.total_underlying = 1100 * ONE_ZKUSD;
        pool.total_shares = 1000 * ONE_ZKUSD;

        let position = StakerPosition::new(test_owner(), 500 * ONE_ZKUSD, 100);

        let request = UnstakeRequest {
            owner: test_owner(),
            shares_amount: 500 * ONE_ZKUSD,
            block_height: 200,
        };

        let result = unstake(&pool, &position, &request).unwrap();

        // 500 shares * 1.1 = 550 zkUSD
        assert_eq!(result.zkusd_returned, 550 * ONE_ZKUSD);
        assert!(result.position.is_none()); // Fully unstaked
    }

    #[test]
    fn test_partial_unstake() {
        let mut pool = StakingPoolState::new();
        pool.total_underlying = 1000 * ONE_ZKUSD;
        pool.total_shares = 1000 * ONE_ZKUSD;

        let position = StakerPosition::new(test_owner(), 500 * ONE_ZKUSD, 100);

        let request = UnstakeRequest {
            owner: test_owner(),
            shares_amount: 200 * ONE_ZKUSD,
            block_height: 200,
        };

        let result = unstake(&pool, &position, &request).unwrap();

        assert_eq!(result.zkusd_returned, 200 * ONE_ZKUSD);
        assert!(result.position.is_some());
        assert_eq!(result.position.unwrap().shares, 300 * ONE_ZKUSD);
    }

    #[test]
    fn test_fee_distribution() {
        let mut pool = StakingPoolState::new();
        pool.total_underlying = 1000 * ONE_ZKUSD;
        pool.total_shares = 1000 * ONE_ZKUSD;
        pool.pending_fees = 50 * ONE_ZKUSD;
        pool.last_distribution_block = 0;

        let result = distribute_fees(&pool, 100).unwrap();

        assert_eq!(result.amount_distributed, 50 * ONE_ZKUSD);
        assert_eq!(result.pool_state.total_underlying, 1050 * ONE_ZKUSD);
        assert_eq!(result.pool_state.pending_fees, 0);
    }

    #[test]
    fn test_distribution_cap() {
        let mut pool = StakingPoolState::new();
        pool.total_underlying = 1000 * ONE_ZKUSD;
        pool.total_shares = 1000 * ONE_ZKUSD;
        pool.pending_fees = 200 * ONE_ZKUSD; // 20%, but max is 10%
        pool.last_distribution_block = 0;

        let result = distribute_fees(&pool, 100).unwrap();

        // Should cap at 10% = 100 zkUSD
        assert_eq!(result.amount_distributed, 100 * ONE_ZKUSD);
        assert_eq!(result.pool_state.pending_fees, 100 * ONE_ZKUSD);
    }

    #[test]
    fn test_stake_minimum() {
        let pool = StakingPoolState::new();
        let request = StakeRequest {
            owner: test_owner(),
            zkusd_amount: ONE_ZKUSD, // Only 1 zkUSD, min is 10
            block_height: 100,
        };

        let result = stake(&pool, None, &request);
        assert!(matches!(result, Err(ZkUsdError::InvalidAmount { .. })));
    }

    #[test]
    fn test_unauthorized_unstake() {
        let mut pool = StakingPoolState::new();
        pool.total_underlying = 1000 * ONE_ZKUSD;
        pool.total_shares = 1000 * ONE_ZKUSD;

        let position = StakerPosition::new(test_owner(), 500 * ONE_ZKUSD, 100);

        let request = UnstakeRequest {
            owner: other_owner(), // Wrong owner!
            shares_amount: 100 * ONE_ZKUSD,
            block_height: 200,
        };

        let result = unstake(&pool, &position, &request);
        assert!(matches!(result, Err(ZkUsdError::Unauthorized { .. })));
    }

    #[test]
    fn test_exchange_rate_precision() {
        let mut pool = StakingPoolState::new();

        // Empty pool should return initial rate
        assert_eq!(pool.exchange_rate(), RATE_PRECISION);

        // After stake, 1:1
        pool.total_underlying = 1000 * ONE_ZKUSD;
        pool.total_shares = 1000 * ONE_ZKUSD;
        assert_eq!(pool.exchange_rate(), RATE_PRECISION);

        // After fees, rate increases
        pool.total_underlying = 1500 * ONE_ZKUSD;
        assert_eq!(pool.exchange_rate(), RATE_PRECISION * 15 / 10);
    }

    #[test]
    fn test_add_to_existing_position() {
        let mut pool = StakingPoolState::new();
        pool.total_underlying = 1000 * ONE_ZKUSD;
        pool.total_shares = 1000 * ONE_ZKUSD;

        let existing = StakerPosition::new(test_owner(), 500 * ONE_ZKUSD, 100);

        let request = StakeRequest {
            owner: test_owner(),
            zkusd_amount: 200 * ONE_ZKUSD,
            block_height: 200,
        };

        let result = stake(&pool, Some(&existing), &request).unwrap();

        assert_eq!(result.position.shares, 700 * ONE_ZKUSD);
        assert_eq!(result.position.created_at, 100); // Original creation time
        assert_eq!(result.position.last_updated, 200);
    }

    #[test]
    fn test_apy_calculation() {
        let mut pool = StakingPoolState::new();
        pool.total_underlying = 1000 * ONE_ZKUSD;

        // 50 zkUSD fees on 1000 staked = 5% APY
        let apy = pool.calculate_apy(50 * ONE_ZKUSD);
        assert_eq!(apy, 500); // 5% in basis points
    }

    #[test]
    fn test_staking_metrics() {
        let mut pool = StakingPoolState::new();
        pool.total_underlying = 1000 * ONE_ZKUSD;
        pool.total_shares = 900 * ONE_ZKUSD;
        pool.pending_fees = 50 * ONE_ZKUSD;
        pool.total_fees_distributed = 100 * ONE_ZKUSD;

        let metrics = calculate_staking_metrics(&pool);

        assert_eq!(metrics.total_staked, 1000 * ONE_ZKUSD);
        assert_eq!(metrics.total_shares, 900 * ONE_ZKUSD);
        assert_eq!(metrics.pending_fees, 50 * ONE_ZKUSD);
        assert_eq!(metrics.total_fees_distributed, 100 * ONE_ZKUSD);
    }
}
