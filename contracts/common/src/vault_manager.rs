//! Vault Manager Module
//!
//! Comprehensive vault lifecycle management for the zkUSD protocol.
//! Handles vault creation, updates, closures, and registry operations.
//!
//! ## Key Features
//!
//! - **Vault Lifecycle**: Create, update, and close vaults atomically
//! - **Sorted Vaults**: Maintain sorted list by ICR for efficient redemption
//! - **Batch Operations**: Process multiple vault operations atomically
//! - **Vault Registry**: Efficient lookup and iteration of all vaults
//! - **Health Monitoring**: Continuous vault health tracking
//! - **UTXO-Native**: All operations designed for UTXO atomicity

use crate::{Vec, ZkUsdError, ZkUsdResult, Vault, calculate_icr};
use crate::errors::AmountErrorReason;
use crate::constants::token;

// ============================================================================
// Constants
// ============================================================================

/// Maximum number of vaults a single owner can have
pub const MAX_VAULTS_PER_OWNER: usize = 100;

/// Minimum collateral amount in satoshis (0.001 BTC = 100,000 sats)
pub const VM_MIN_COLLATERAL: u64 = 100_000;

/// Minimum debt amount in zkUSD (10 zkUSD with 8 decimals)
pub const VM_MIN_DEBT: u64 = 10 * token::ONE;

/// Maximum vaults in a single batch operation
pub const MAX_BATCH_SIZE: usize = 50;

/// Grace period in blocks before a vault can be liquidated after going unhealthy
pub const LIQUIDATION_GRACE_BLOCKS: u64 = 6;

// ============================================================================
// Types
// ============================================================================

/// Vault status in the vault manager system
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum VmVaultStatus {
    /// Active and healthy
    Active,
    /// Below MCR but in grace period
    AtRisk,
    /// Eligible for liquidation
    Liquidatable,
    /// Vault has been closed
    Closed,
    /// Vault has been liquidated
    Liquidated,
}

/// Operation type for vault modifications
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum VaultOperation {
    /// Add collateral to vault
    AddCollateral,
    /// Withdraw collateral from vault
    WithdrawCollateral,
    /// Borrow more zkUSD
    BorrowMore,
    /// Repay debt
    RepayDebt,
    /// Adjust both collateral and debt
    AdjustBoth,
    /// Close the vault
    Close,
}

/// Vault position in sorted list
#[derive(Debug, Clone)]
pub struct VaultPosition {
    /// Vault identifier
    pub vault_id: [u8; 32],
    /// Owner's public key
    pub owner: [u8; 32],
    /// Individual Collateral Ratio in basis points
    pub icr_bps: u64,
    /// Previous vault in sorted list (None if first)
    pub prev: Option<[u8; 32]>,
    /// Next vault in sorted list (None if last)
    pub next: Option<[u8; 32]>,
}

/// Request to create a new vault
#[derive(Debug, Clone)]
pub struct CreateVaultRequest {
    /// Owner's public key
    pub owner: [u8; 32],
    /// Initial collateral in satoshis
    pub collateral: u64,
    /// Initial debt to mint in zkUSD
    pub debt: u64,
    /// Current BTC price in USD (8 decimals)
    pub btc_price: u64,
    /// Current block height
    pub block_height: u64,
    /// Interest rate in basis points
    pub interest_rate_bps: u64,
}

/// Request to adjust an existing vault
#[derive(Debug, Clone)]
pub struct AdjustVaultRequest {
    /// Vault identifier
    pub vault_id: [u8; 32],
    /// Collateral change (positive = add, negative = withdraw)
    pub collateral_change: i64,
    /// Debt change (positive = borrow, negative = repay)
    pub debt_change: i64,
    /// Current BTC price in USD (8 decimals)
    pub btc_price: u64,
    /// Current block height
    pub block_height: u64,
}

/// Fee split breakdown for protocol fee distribution
#[derive(Debug, Clone, Copy, Default)]
pub struct FeeSplit {
    /// Total fee amount
    pub total: u64,
    /// Portion going to insurance reserve
    pub insurance_reserve: u64,
    /// Portion going to sZkUSD stakers
    pub stakers: u64,
    /// Portion going to protocol treasury
    pub protocol: u64,
}

impl FeeSplit {
    /// Create a new fee split from total fee
    pub fn new(total: u64, insurance_rate_bps: u64, has_stakers: bool) -> Self {
        // Insurance reserve gets its percentage first
        let insurance_reserve = total
            .saturating_mul(insurance_rate_bps)
            / 10_000;

        let remaining = total.saturating_sub(insurance_reserve);

        // If there are stakers, they get 50% of remaining
        let stakers = if has_stakers {
            remaining / 2
        } else {
            0
        };

        let protocol = remaining.saturating_sub(stakers);

        Self {
            total,
            insurance_reserve,
            stakers,
            protocol,
        }
    }
}

/// Result of a vault creation
#[derive(Debug, Clone)]
pub struct CreateVaultResult {
    /// The created vault
    pub vault: Vault,
    /// Position in sorted list
    pub position: VaultPosition,
    /// Mint fee charged
    pub mint_fee: u64,
    /// Fee split breakdown (for protocol state updates)
    pub fee_split: FeeSplit,
}

/// Result of a vault adjustment
#[derive(Debug, Clone)]
pub struct AdjustVaultResult {
    /// The updated vault
    pub vault: Vault,
    /// New position in sorted list
    pub position: VaultPosition,
    /// Any fees charged
    pub fees: u64,
    /// Operation performed
    pub operation: VaultOperation,
    /// Fee split breakdown (for protocol state updates)
    pub fee_split: FeeSplit,
}

/// Vault health report
#[derive(Debug, Clone)]
pub struct VaultHealth {
    /// Vault identifier
    pub vault_id: [u8; 32],
    /// Current status
    pub status: VmVaultStatus,
    /// Current ICR in basis points
    pub icr_bps: u64,
    /// Minimum required ICR
    pub min_icr_bps: u64,
    /// Distance to liquidation in basis points
    pub buffer_bps: i64,
    /// Estimated time until unhealthy (blocks)
    pub blocks_until_unhealthy: Option<u64>,
    /// Block when vault became at risk (if applicable)
    pub at_risk_since: Option<u64>,
}

/// Batch operation request
#[derive(Debug, Clone)]
pub struct BatchVaultOperation {
    /// Vault to operate on
    pub vault_id: [u8; 32],
    /// Operation to perform
    pub operation: VaultOperation,
    /// Amount for the operation
    pub amount: u64,
}

/// Registry statistics
#[derive(Debug, Clone, Default)]
pub struct RegistryStats {
    /// Total number of active vaults
    pub total_vaults: u64,
    /// Total collateral locked in satoshis
    pub total_collateral: u64,
    /// Total debt minted in zkUSD
    pub total_debt: u64,
    /// Average ICR in basis points
    pub average_icr_bps: u64,
    /// Median ICR in basis points
    pub median_icr_bps: u64,
    /// Number of vaults at risk
    pub vaults_at_risk: u64,
    /// Number of liquidatable vaults
    pub liquidatable_vaults: u64,
}

/// Sorted vault list for efficient operations
#[derive(Debug, Clone)]
pub struct SortedVaults {
    /// Head of the list (lowest ICR)
    pub head: Option<[u8; 32]>,
    /// Tail of the list (highest ICR)
    pub tail: Option<[u8; 32]>,
    /// Number of vaults in the list
    pub size: u64,
}

impl Default for SortedVaults {
    fn default() -> Self {
        Self::new()
    }
}

impl SortedVaults {
    /// Create a new empty sorted list
    pub fn new() -> Self {
        Self {
            head: None,
            tail: None,
            size: 0,
        }
    }

    /// Check if the list is empty
    pub fn is_empty(&self) -> bool {
        self.size == 0
    }
}

// ============================================================================
// Core Vault Manager Functions
// ============================================================================

/// Validate vault creation parameters
pub fn validate_create_params(request: &CreateVaultRequest) -> ZkUsdResult<()> {
    // Check minimum collateral
    if request.collateral < VM_MIN_COLLATERAL {
        return Err(ZkUsdError::InvalidAmount {
            amount: request.collateral,
            reason: AmountErrorReason::TooSmall,
        });
    }

    // Check minimum debt
    if request.debt < VM_MIN_DEBT {
        return Err(ZkUsdError::InvalidAmount {
            amount: request.debt,
            reason: AmountErrorReason::TooSmall,
        });
    }

    // Check price is valid
    if request.btc_price == 0 {
        return Err(ZkUsdError::InvalidParameter);
    }

    Ok(())
}

/// Protocol fee configuration for vault operations
#[derive(Debug, Clone, Copy)]
pub struct FeeConfig {
    /// Insurance reserve rate in basis points (e.g., 1000 = 10%)
    pub insurance_rate_bps: u64,
    /// Whether there are stakers to share fees with
    pub has_stakers: bool,
}

impl Default for FeeConfig {
    fn default() -> Self {
        Self {
            insurance_rate_bps: 1000, // 10% default
            has_stakers: false,
        }
    }
}

/// Create a new vault
pub fn create_vault(request: CreateVaultRequest, mcr_bps: u64) -> ZkUsdResult<CreateVaultResult> {
    create_vault_with_fee_config(request, mcr_bps, FeeConfig::default())
}

/// Create a new vault with specific fee configuration
pub fn create_vault_with_fee_config(
    request: CreateVaultRequest,
    mcr_bps: u64,
    fee_config: FeeConfig,
) -> ZkUsdResult<CreateVaultResult> {
    // Validate parameters
    validate_create_params(&request)?;

    // Calculate ICR
    let icr = calculate_icr(request.collateral, request.debt, request.btc_price)?;
    let icr_bps = icr * 100; // Convert ratio to basis points

    // Check MCR requirement
    if icr_bps < mcr_bps {
        return Err(ZkUsdError::InsufficientCollateralRatio);
    }

    // Generate vault ID (hash of owner + block + collateral + debt)
    let vault_id = generate_vault_id(&request.owner, request.block_height, request.collateral);

    // Calculate mint fee (0.5% = 50 bps)
    let mint_fee = request.debt * 50 / 10000;

    // Calculate fee split for protocol distribution
    let fee_split = FeeSplit::new(
        mint_fee,
        fee_config.insurance_rate_bps,
        fee_config.has_stakers,
    );

    // Create the vault
    let vault = Vault::with_interest_rate(
        vault_id,
        request.owner,
        request.collateral,
        request.debt,
        request.block_height,
        request.interest_rate_bps,
    );

    // Create position entry
    let position = VaultPosition {
        vault_id,
        owner: request.owner,
        icr_bps,
        prev: None,
        next: None,
    };

    Ok(CreateVaultResult {
        vault,
        position,
        mint_fee,
        fee_split,
    })
}

/// Generate a deterministic vault ID
pub fn generate_vault_id(owner: &[u8; 32], block_height: u64, collateral: u64) -> [u8; 32] {
    let mut id = [0u8; 32];
    // Simple deterministic ID generation
    for i in 0..24 {
        id[i] = owner[i];
    }
    id[24..32].copy_from_slice(&(block_height ^ collateral).to_le_bytes());
    id
}

/// Adjust an existing vault
pub fn adjust_vault(
    vault: &Vault,
    request: &AdjustVaultRequest,
    mcr_bps: u64,
) -> ZkUsdResult<AdjustVaultResult> {
    adjust_vault_with_fee_config(vault, request, mcr_bps, FeeConfig::default())
}

/// Adjust an existing vault with specific fee configuration
pub fn adjust_vault_with_fee_config(
    vault: &Vault,
    request: &AdjustVaultRequest,
    mcr_bps: u64,
    fee_config: FeeConfig,
) -> ZkUsdResult<AdjustVaultResult> {
    // Calculate new collateral
    let new_collateral = if request.collateral_change >= 0 {
        vault.collateral.saturating_add(request.collateral_change as u64)
    } else {
        vault.collateral.saturating_sub((-request.collateral_change) as u64)
    };

    // Calculate new debt
    let new_debt = if request.debt_change >= 0 {
        vault.debt.saturating_add(request.debt_change as u64)
    } else {
        vault.debt.saturating_sub((-request.debt_change) as u64)
    };

    // Validate minimum amounts if not closing
    if new_debt > 0 {
        if new_collateral < VM_MIN_COLLATERAL {
            return Err(ZkUsdError::InvalidAmount {
                amount: new_collateral,
                reason: AmountErrorReason::TooSmall,
            });
        }
        if new_debt < VM_MIN_DEBT {
            return Err(ZkUsdError::InvalidAmount {
                amount: new_debt,
                reason: AmountErrorReason::TooSmall,
            });
        }
    }

    // Calculate new ICR
    let icr_bps = if new_debt == 0 {
        u64::MAX
    } else {
        let icr = calculate_icr(new_collateral, new_debt, request.btc_price)?;
        icr * 100
    };

    // Check MCR requirement (unless closing)
    if new_debt > 0 && icr_bps < mcr_bps {
        return Err(ZkUsdError::InsufficientCollateralRatio);
    }

    // Determine operation type
    let operation = match (request.collateral_change, request.debt_change) {
        (c, d) if c > 0 && d == 0 => VaultOperation::AddCollateral,
        (c, d) if c < 0 && d == 0 => VaultOperation::WithdrawCollateral,
        (c, d) if c == 0 && d > 0 => VaultOperation::BorrowMore,
        (c, d) if c == 0 && d < 0 => VaultOperation::RepayDebt,
        (_, d) if d < 0 && new_debt == 0 => VaultOperation::Close,
        _ => VaultOperation::AdjustBoth,
    };

    // Calculate fees (only for new debt)
    let fees = if request.debt_change > 0 {
        (request.debt_change as u64) * 50 / 10000
    } else {
        0
    };

    // Calculate fee split for protocol distribution
    let fee_split = FeeSplit::new(
        fees,
        fee_config.insurance_rate_bps,
        fee_config.has_stakers,
    );

    // Create updated vault
    let updated_vault = Vault::with_interest_rate(
        vault.id,
        vault.owner,
        new_collateral,
        new_debt,
        request.block_height,
        vault.interest_rate_bps,
    );

    // Create new position
    let position = VaultPosition {
        vault_id: request.vault_id,
        owner: vault.owner,
        icr_bps,
        prev: None,
        next: None,
    };

    Ok(AdjustVaultResult {
        vault: updated_vault,
        position,
        fees,
        operation,
        fee_split,
    })
}

/// Close a vault (repay all debt)
pub fn close_vault(vault: &Vault, repayment: u64, block_height: u64) -> ZkUsdResult<Vault> {
    // Check if repayment covers debt
    if repayment < vault.debt {
        return Err(ZkUsdError::InvalidAmount {
            amount: repayment,
            reason: AmountErrorReason::TooSmall,
        });
    }

    // Create closed vault (zero debt)
    Ok(Vault::with_interest_rate(
        vault.id,
        vault.owner,
        vault.collateral,
        0,
        block_height,
        vault.interest_rate_bps,
    ))
}

/// Calculate vault health status
pub fn calculate_vault_health(
    vault: &Vault,
    btc_price: u64,
    mcr_bps: u64,
    current_block: u64,
    at_risk_block: Option<u64>,
) -> VaultHealth {
    let icr = calculate_icr(vault.collateral, vault.debt, btc_price).unwrap_or(0);
    let icr_bps = icr * 100;
    let buffer_bps = icr_bps as i64 - mcr_bps as i64;

    // Determine status
    let status = if vault.debt == 0 {
        VmVaultStatus::Closed
    } else if icr_bps >= mcr_bps {
        VmVaultStatus::Active
    } else if let Some(risk_block) = at_risk_block {
        if current_block >= risk_block + LIQUIDATION_GRACE_BLOCKS {
            VmVaultStatus::Liquidatable
        } else {
            VmVaultStatus::AtRisk
        }
    } else {
        VmVaultStatus::AtRisk
    };

    VaultHealth {
        vault_id: vault.id,
        status,
        icr_bps,
        min_icr_bps: mcr_bps,
        buffer_bps,
        blocks_until_unhealthy: None, // Would need price prediction
        at_risk_since: at_risk_block,
    }
}

/// Find insert position in sorted list (binary search style hint)
pub fn find_insert_position(
    new_icr_bps: u64,
    positions: &[VaultPosition],
) -> (Option<[u8; 32]>, Option<[u8; 32]>) {
    if positions.is_empty() {
        return (None, None);
    }

    // Find position where new_icr_bps fits
    let mut prev: Option<[u8; 32]> = None;
    let mut next: Option<[u8; 32]> = None;

    for pos in positions {
        if pos.icr_bps <= new_icr_bps {
            prev = Some(pos.vault_id);
        } else {
            next = Some(pos.vault_id);
            break;
        }
    }

    (prev, next)
}

/// Execute batch vault operations
pub fn execute_batch_operations(
    vaults: &mut [(Vault, VaultPosition)],
    operations: &[BatchVaultOperation],
    btc_price: u64,
    mcr_bps: u64,
    block_height: u64,
) -> ZkUsdResult<Vec<AdjustVaultResult>> {
    if operations.len() > MAX_BATCH_SIZE {
        return Err(ZkUsdError::InvalidAmount {
            amount: operations.len() as u64,
            reason: AmountErrorReason::TooLarge,
        });
    }

    let mut results = Vec::new();

    for op in operations {
        // Find the vault
        let vault_opt = vaults.iter().find(|(_, p)| p.vault_id == op.vault_id);
        let (vault, _) = vault_opt.ok_or(ZkUsdError::VaultNotFound { vault_id: op.vault_id })?;

        // Build adjustment request based on operation type
        let request = match op.operation {
            VaultOperation::AddCollateral => AdjustVaultRequest {
                vault_id: op.vault_id,
                collateral_change: op.amount as i64,
                debt_change: 0,
                btc_price,
                block_height,
            },
            VaultOperation::WithdrawCollateral => AdjustVaultRequest {
                vault_id: op.vault_id,
                collateral_change: -(op.amount as i64),
                debt_change: 0,
                btc_price,
                block_height,
            },
            VaultOperation::BorrowMore => AdjustVaultRequest {
                vault_id: op.vault_id,
                collateral_change: 0,
                debt_change: op.amount as i64,
                btc_price,
                block_height,
            },
            VaultOperation::RepayDebt => AdjustVaultRequest {
                vault_id: op.vault_id,
                collateral_change: 0,
                debt_change: -(op.amount as i64),
                btc_price,
                block_height,
            },
            VaultOperation::AdjustBoth | VaultOperation::Close => {
                return Err(ZkUsdError::InvalidOperation);
            }
        };

        let result = adjust_vault(vault, &request, mcr_bps)?;
        results.push(result);
    }

    Ok(results)
}

/// Calculate registry statistics
pub fn calculate_registry_stats(vaults: &[(Vault, VaultPosition)], btc_price: u64, mcr_bps: u64) -> RegistryStats {
    if vaults.is_empty() {
        return RegistryStats::default();
    }

    let mut total_collateral: u64 = 0;
    let mut total_debt: u64 = 0;
    let mut vaults_at_risk: u64 = 0;
    let mut liquidatable_vaults: u64 = 0;
    let mut icrs: Vec<u64> = Vec::new();

    for (vault, _) in vaults {
        if vault.debt == 0 {
            continue;
        }

        total_collateral = total_collateral.saturating_add(vault.collateral);
        total_debt = total_debt.saturating_add(vault.debt);

        let icr = calculate_icr(vault.collateral, vault.debt, btc_price).unwrap_or(0);
        let icr_bps = icr * 100;
        icrs.push(icr_bps);

        if icr_bps < mcr_bps {
            vaults_at_risk += 1;
            liquidatable_vaults += 1;
        }
    }

    let total_vaults = icrs.len() as u64;

    // Calculate average ICR
    let average_icr_bps = if !icrs.is_empty() {
        icrs.iter().sum::<u64>() / icrs.len() as u64
    } else {
        0
    };

    // Calculate median ICR
    let median_icr_bps = if !icrs.is_empty() {
        icrs.sort();
        icrs[icrs.len() / 2]
    } else {
        0
    };

    RegistryStats {
        total_vaults,
        total_collateral,
        total_debt,
        average_icr_bps,
        median_icr_bps,
        vaults_at_risk,
        liquidatable_vaults,
    }
}

/// Get vaults eligible for redemption (sorted by ICR, lowest first)
/// DEPRECATED: Use get_redemption_candidates_by_rate for Liquity V2 style ordering
pub fn get_redemption_candidates(
    positions: &[VaultPosition],
    amount_to_redeem: u64,
    _btc_price: u64,
) -> Vec<[u8; 32]> {
    // Positions should already be sorted by ICR
    let mut candidates = Vec::new();
    let mut remaining = amount_to_redeem;

    for pos in positions {
        if remaining == 0 {
            break;
        }
        candidates.push(pos.vault_id);
        // In real implementation, would track how much each vault can provide
        remaining = remaining.saturating_sub(pos.icr_bps); // Simplified
    }

    candidates
}

// ============================================================================
// Liquity V2 Style Redemption (by Interest Rate)
// ============================================================================

/// Extended vault position with interest rate for redemption ordering
#[derive(Debug, Clone)]
pub struct RedemptionCandidate {
    /// Vault identifier
    pub vault_id: [u8; 32],
    /// Vault debt available for redemption
    pub debt: u64,
    /// Vault collateral
    pub collateral: u64,
    /// User-set interest rate (basis points)
    pub interest_rate_bps: u64,
    /// Current ICR (for reference)
    pub icr_bps: u64,
}

/// Result of processing a single redemption against a vault
#[derive(Debug, Clone)]
pub struct RedemptionAllocation {
    /// Vault being redeemed against
    pub vault_id: [u8; 32],
    /// zkUSD redeemed from this vault
    pub debt_redeemed: u64,
    /// BTC collateral released to redeemer
    pub collateral_released: u64,
    /// Remaining debt in vault after redemption
    pub remaining_debt: u64,
    /// Whether vault was fully redeemed (should be closed)
    pub vault_closed: bool,
}

/// Request for a redemption
#[derive(Debug, Clone)]
pub struct RedemptionRequest {
    /// Total zkUSD to redeem
    pub zkusd_amount: u64,
    /// Current BTC price (8 decimals)
    pub btc_price: u64,
    /// Current base rate (basis points)
    pub base_rate_bps: u64,
    /// Current block height
    pub block_height: u64,
}

/// Result of a redemption operation
#[derive(Debug, Clone)]
pub struct RedemptionResult {
    /// Individual allocations per vault
    pub allocations: Vec<RedemptionAllocation>,
    /// Total zkUSD redeemed
    pub total_redeemed: u64,
    /// Total BTC received
    pub total_collateral: u64,
    /// Redemption fee in zkUSD
    pub redemption_fee: u64,
    /// Number of vaults affected
    pub vaults_affected: u64,
    /// Number of vaults closed
    pub vaults_closed: u64,
}

/// Get vaults eligible for redemption, sorted by interest rate (highest first)
///
/// Liquity V2 Innovation: Users who pay higher interest rates are protected
/// from redemptions. Lower rate vaults are redeemed first.
///
/// This creates a market for redemption protection:
/// - Pay higher rate → less likely to be redeemed
/// - Pay lower rate → first in line for redemption
pub fn get_redemption_candidates_by_rate(
    candidates: &mut [RedemptionCandidate],
) {
    // Sort by interest rate ascending (lowest rate first = redeemed first)
    candidates.sort_by(|a, b| a.interest_rate_bps.cmp(&b.interest_rate_bps));
}

/// Process a redemption against multiple vaults (ordered by interest rate)
pub fn process_redemption(
    candidates: &[RedemptionCandidate],
    request: &RedemptionRequest,
    min_debt_remaining: u64, // Minimum debt to keep vault open
) -> ZkUsdResult<RedemptionResult> {
    if request.zkusd_amount == 0 {
        return Err(ZkUsdError::InvalidAmount {
            amount: 0,
            reason: AmountErrorReason::TooSmall,
        });
    }

    let mut allocations = Vec::new();
    let mut remaining_to_redeem = request.zkusd_amount;
    let mut total_collateral = 0u64;
    let mut vaults_closed = 0u64;

    // Calculate redemption fee (base rate + 0.5% minimum)
    let fee_rate_bps = request.base_rate_bps.max(50);
    let redemption_fee = request.zkusd_amount
        .saturating_mul(fee_rate_bps)
        / 10_000;

    // Effective amount to redeem (after fee)
    let effective_redeem = request.zkusd_amount.saturating_sub(redemption_fee);

    for candidate in candidates {
        if remaining_to_redeem == 0 {
            break;
        }

        // How much can we redeem from this vault?
        let available_debt = if candidate.debt > min_debt_remaining {
            candidate.debt - min_debt_remaining
        } else {
            0
        };

        if available_debt == 0 {
            continue;
        }

        let debt_to_redeem = remaining_to_redeem.min(available_debt);

        // Calculate collateral to release (debt * price_ratio)
        // collateral = debt_zkusd / btc_price * 1e8 (sats)
        let collateral_released = (debt_to_redeem as u128)
            .saturating_mul(100_000_000)
            / request.btc_price as u128;
        let collateral_released = (collateral_released as u64).min(candidate.collateral);

        let remaining_debt = candidate.debt.saturating_sub(debt_to_redeem);
        // Vault closes if remaining debt is zero or below the minimum threshold
        let vault_closed = remaining_debt == 0 || remaining_debt < min_debt_remaining;

        if vault_closed {
            vaults_closed += 1;
        }

        allocations.push(RedemptionAllocation {
            vault_id: candidate.vault_id,
            debt_redeemed: debt_to_redeem,
            collateral_released,
            remaining_debt,
            vault_closed,
        });

        remaining_to_redeem = remaining_to_redeem.saturating_sub(debt_to_redeem);
        total_collateral = total_collateral.saturating_add(collateral_released);
    }

    let total_redeemed = effective_redeem.saturating_sub(remaining_to_redeem);
    let vaults_affected = allocations.len() as u64;

    Ok(RedemptionResult {
        allocations,
        total_redeemed,
        total_collateral,
        redemption_fee,
        vaults_affected,
        vaults_closed,
    })
}

/// Calculate the interest rate at which a vault would be "safe" from redemption
/// given current system state
pub fn calculate_safe_interest_rate(
    sorted_candidates: &[RedemptionCandidate],
    total_debt: u64,
    safety_percentile: u64, // e.g., 80 = top 80% protected
) -> u64 {
    if sorted_candidates.is_empty() {
        return 0;
    }

    // Find the rate at which `safety_percentile`% of debt is protected
    let target_debt = total_debt
        .saturating_mul(100 - safety_percentile)
        / 100;

    let mut cumulative_debt = 0u64;
    for candidate in sorted_candidates {
        cumulative_debt = cumulative_debt.saturating_add(candidate.debt);
        if cumulative_debt >= target_debt {
            return candidate.interest_rate_bps;
        }
    }

    // Return highest rate if not found
    sorted_candidates.last()
        .map(|c| c.interest_rate_bps)
        .unwrap_or(0)
}

/// Check if owner has reached vault limit
pub fn check_vault_limit(owner_vault_count: usize) -> ZkUsdResult<()> {
    if owner_vault_count >= MAX_VAULTS_PER_OWNER {
        return Err(ZkUsdError::InvalidAmount {
            amount: owner_vault_count as u64,
            reason: AmountErrorReason::TooLarge,
        });
    }
    Ok(())
}

// ============================================================================
// Tests
// ============================================================================

#[cfg(test)]
mod tests {
    use super::*;

    const TEST_BTC_PRICE: u64 = 50_000_00000000; // $50,000 with 8 decimals
    const MCR_BPS: u64 = 11000; // 110%
    const ONE_BTC: u64 = 100_000_000; // 1 BTC in satoshis
    const ONE_ZKUSD: u64 = 100_000_000; // 1 zkUSD with 8 decimals

    fn test_owner() -> [u8; 32] {
        [1u8; 32]
    }

    #[test]
    fn test_create_vault() {
        let request = CreateVaultRequest {
            owner: test_owner(),
            collateral: ONE_BTC,
            debt: 30_000 * ONE_ZKUSD,
            btc_price: TEST_BTC_PRICE,
            block_height: 1000,
            interest_rate_bps: 500,
        };

        let result = create_vault(request, MCR_BPS).unwrap();

        assert_eq!(result.vault.collateral, ONE_BTC);
        assert_eq!(result.vault.debt, 30_000 * ONE_ZKUSD);
        assert!(result.position.icr_bps > MCR_BPS);
        assert_eq!(result.mint_fee, 30_000 * ONE_ZKUSD * 50 / 10000);
    }

    #[test]
    fn test_create_vault_insufficient_collateral() {
        let request = CreateVaultRequest {
            owner: test_owner(),
            collateral: ONE_BTC,
            debt: 48_000 * ONE_ZKUSD, // Too much debt for 1 BTC at $50k (ICR < 110%)
            btc_price: TEST_BTC_PRICE,
            block_height: 1000,
            interest_rate_bps: 500,
        };

        let result = create_vault(request, MCR_BPS);
        assert!(matches!(result, Err(ZkUsdError::InsufficientCollateralRatio)));
    }

    #[test]
    fn test_create_vault_below_minimum() {
        let request = CreateVaultRequest {
            owner: test_owner(),
            collateral: 1000, // Too little collateral
            debt: 100 * ONE_ZKUSD,
            btc_price: TEST_BTC_PRICE,
            block_height: 1000,
            interest_rate_bps: 500,
        };

        let result = create_vault(request, MCR_BPS);
        assert!(matches!(result, Err(ZkUsdError::InvalidAmount { .. })));
    }

    #[test]
    fn test_adjust_vault_add_collateral() {
        let vault_id = generate_vault_id(&test_owner(), 1000, ONE_BTC);
        let vault = Vault::new(vault_id, test_owner(), ONE_BTC, 30_000 * ONE_ZKUSD, 1000);

        let request = AdjustVaultRequest {
            vault_id,
            collateral_change: (ONE_BTC / 2) as i64, // Add 0.5 BTC
            debt_change: 0,
            btc_price: TEST_BTC_PRICE,
            block_height: 1001,
        };

        let result = adjust_vault(&vault, &request, MCR_BPS).unwrap();

        assert_eq!(result.vault.collateral, ONE_BTC + ONE_BTC / 2);
        assert_eq!(result.operation, VaultOperation::AddCollateral);
        assert_eq!(result.fees, 0);
    }

    #[test]
    fn test_adjust_vault_borrow_more() {
        let vault_id = generate_vault_id(&test_owner(), 1000, 2 * ONE_BTC);
        let vault = Vault::new(vault_id, test_owner(), 2 * ONE_BTC, 30_000 * ONE_ZKUSD, 1000);

        let request = AdjustVaultRequest {
            vault_id,
            collateral_change: 0,
            debt_change: (10_000 * ONE_ZKUSD) as i64, // Borrow 10k more
            btc_price: TEST_BTC_PRICE,
            block_height: 1001,
        };

        let result = adjust_vault(&vault, &request, MCR_BPS).unwrap();

        assert_eq!(result.vault.debt, 40_000 * ONE_ZKUSD);
        assert_eq!(result.operation, VaultOperation::BorrowMore);
        assert!(result.fees > 0);
    }

    #[test]
    fn test_adjust_vault_withdraw_too_much() {
        let vault_id = generate_vault_id(&test_owner(), 1000, ONE_BTC);
        let vault = Vault::new(vault_id, test_owner(), ONE_BTC, 30_000 * ONE_ZKUSD, 1000);

        let request = AdjustVaultRequest {
            vault_id,
            collateral_change: -((ONE_BTC / 2) as i64), // Try to withdraw 0.5 BTC
            debt_change: 0,
            btc_price: TEST_BTC_PRICE,
            block_height: 1001,
        };

        // This should fail because ICR would drop below MCR
        let result = adjust_vault(&vault, &request, MCR_BPS);
        assert!(matches!(result, Err(ZkUsdError::InsufficientCollateralRatio)));
    }

    #[test]
    fn test_close_vault() {
        let vault_id = generate_vault_id(&test_owner(), 1000, ONE_BTC);
        let vault = Vault::new(vault_id, test_owner(), ONE_BTC, 30_000 * ONE_ZKUSD, 1000);

        let result = close_vault(&vault, 30_000 * ONE_ZKUSD, 1001).unwrap();

        assert_eq!(result.debt, 0);
        assert_eq!(result.collateral, ONE_BTC);
    }

    #[test]
    fn test_close_vault_insufficient_repayment() {
        let vault_id = generate_vault_id(&test_owner(), 1000, ONE_BTC);
        let vault = Vault::new(vault_id, test_owner(), ONE_BTC, 30_000 * ONE_ZKUSD, 1000);

        let result = close_vault(&vault, 20_000 * ONE_ZKUSD, 1001);
        assert!(matches!(result, Err(ZkUsdError::InvalidAmount { .. })));
    }

    #[test]
    fn test_vault_health_active() {
        let vault_id = generate_vault_id(&test_owner(), 1000, ONE_BTC);
        let vault = Vault::new(vault_id, test_owner(), ONE_BTC, 30_000 * ONE_ZKUSD, 1000);

        let health = calculate_vault_health(&vault, TEST_BTC_PRICE, MCR_BPS, 1001, None);

        assert_eq!(health.status, VmVaultStatus::Active);
        assert!(health.buffer_bps > 0);
    }

    #[test]
    fn test_vault_health_at_risk() {
        let vault_id = generate_vault_id(&test_owner(), 1000, ONE_BTC);
        let vault = Vault::new(vault_id, test_owner(), ONE_BTC, 46_000 * ONE_ZKUSD, 1000);

        let health = calculate_vault_health(&vault, TEST_BTC_PRICE, MCR_BPS, 1001, Some(1000));

        assert_eq!(health.status, VmVaultStatus::AtRisk);
        assert!(health.buffer_bps < 0);
    }

    #[test]
    fn test_vault_health_liquidatable() {
        let vault_id = generate_vault_id(&test_owner(), 1000, ONE_BTC);
        let vault = Vault::new(vault_id, test_owner(), ONE_BTC, 46_000 * ONE_ZKUSD, 1000);

        // Grace period has passed
        let health = calculate_vault_health(
            &vault,
            TEST_BTC_PRICE,
            MCR_BPS,
            1000 + LIQUIDATION_GRACE_BLOCKS + 1,
            Some(1000)
        );

        assert_eq!(health.status, VmVaultStatus::Liquidatable);
    }

    #[test]
    fn test_sorted_vaults() {
        let sorted = SortedVaults::new();
        assert!(sorted.is_empty());
        assert_eq!(sorted.size, 0);
    }

    #[test]
    fn test_find_insert_position() {
        let positions = vec![
            VaultPosition {
                vault_id: [1u8; 32],
                owner: test_owner(),
                icr_bps: 11500,
                prev: None,
                next: None,
            },
            VaultPosition {
                vault_id: [2u8; 32],
                owner: test_owner(),
                icr_bps: 15000,
                prev: None,
                next: None,
            },
        ];

        // Insert between
        let (prev, next) = find_insert_position(13000, &positions);
        assert_eq!(prev, Some([1u8; 32]));
        assert_eq!(next, Some([2u8; 32]));

        // Insert at beginning
        let (prev, next) = find_insert_position(11000, &positions);
        assert_eq!(prev, None);
        assert_eq!(next, Some([1u8; 32]));
    }

    #[test]
    fn test_registry_stats() {
        let vault_id1 = generate_vault_id(&test_owner(), 1000, ONE_BTC);
        let vault_id2 = generate_vault_id(&[2u8; 32], 1000, 2 * ONE_BTC);

        let vaults = vec![
            (
                Vault::new(vault_id1, test_owner(), ONE_BTC, 30_000 * ONE_ZKUSD, 1000),
                VaultPosition {
                    vault_id: vault_id1,
                    owner: test_owner(),
                    icr_bps: 16666,
                    prev: None,
                    next: None,
                },
            ),
            (
                Vault::new(vault_id2, [2u8; 32], 2 * ONE_BTC, 50_000 * ONE_ZKUSD, 1000),
                VaultPosition {
                    vault_id: vault_id2,
                    owner: [2u8; 32],
                    icr_bps: 20000,
                    prev: None,
                    next: None,
                },
            ),
        ];

        let stats = calculate_registry_stats(&vaults, TEST_BTC_PRICE, MCR_BPS);

        assert_eq!(stats.total_vaults, 2);
        assert_eq!(stats.total_collateral, 3 * ONE_BTC);
        assert_eq!(stats.total_debt, 80_000 * ONE_ZKUSD);
        assert_eq!(stats.vaults_at_risk, 0);
    }

    #[test]
    fn test_vault_limit() {
        assert!(check_vault_limit(0).is_ok());
        assert!(check_vault_limit(99).is_ok());
        assert!(check_vault_limit(100).is_err());
    }

    #[test]
    fn test_generate_vault_id() {
        let id1 = generate_vault_id(&test_owner(), 1000, ONE_BTC);
        let id2 = generate_vault_id(&test_owner(), 1001, ONE_BTC);
        let id3 = generate_vault_id(&test_owner(), 1000, 2 * ONE_BTC);

        // Different block heights or collateral should produce different IDs
        assert_ne!(id1, id2);
        assert_ne!(id1, id3);
    }

    // =========================================================================
    // Fee Split Tests
    // =========================================================================

    #[test]
    fn test_fee_split_no_stakers() {
        // 10% insurance rate, no stakers
        let split = FeeSplit::new(1000, 1000, false);

        assert_eq!(split.total, 1000);
        assert_eq!(split.insurance_reserve, 100); // 10%
        assert_eq!(split.stakers, 0);             // no stakers
        assert_eq!(split.protocol, 900);          // rest goes to protocol
    }

    #[test]
    fn test_fee_split_with_stakers() {
        // 10% insurance rate, has stakers
        let split = FeeSplit::new(1000, 1000, true);

        assert_eq!(split.total, 1000);
        assert_eq!(split.insurance_reserve, 100); // 10%
        assert_eq!(split.stakers, 450);           // 50% of remaining (900)
        assert_eq!(split.protocol, 450);          // other 50%
    }

    #[test]
    fn test_fee_split_higher_insurance_rate() {
        // 20% insurance rate
        let split = FeeSplit::new(1000, 2000, true);

        assert_eq!(split.total, 1000);
        assert_eq!(split.insurance_reserve, 200); // 20%
        assert_eq!(split.stakers, 400);           // 50% of remaining (800)
        assert_eq!(split.protocol, 400);          // other 50%
    }

    #[test]
    fn test_create_vault_with_fee_split() {
        let request = CreateVaultRequest {
            owner: test_owner(),
            collateral: ONE_BTC,
            debt: 30_000 * ONE_ZKUSD,
            btc_price: TEST_BTC_PRICE,
            block_height: 1000,
            interest_rate_bps: 500,
        };

        let fee_config = FeeConfig {
            insurance_rate_bps: 1000, // 10%
            has_stakers: true,
        };

        let result = create_vault_with_fee_config(request, MCR_BPS, fee_config).unwrap();

        // Mint fee = 30,000 zkUSD * 0.5% = 150 zkUSD
        let expected_fee = 30_000 * ONE_ZKUSD * 50 / 10000;
        assert_eq!(result.mint_fee, expected_fee);

        // Fee split should be calculated
        assert_eq!(result.fee_split.total, expected_fee);
        assert_eq!(result.fee_split.insurance_reserve, expected_fee / 10); // 10%
        assert!(result.fee_split.stakers > 0); // has stakers
        assert!(result.fee_split.protocol > 0);
    }

    #[test]
    fn test_adjust_vault_with_fee_split() {
        let vault_id = generate_vault_id(&test_owner(), 1000, 2 * ONE_BTC);
        let vault = Vault::new(vault_id, test_owner(), 2 * ONE_BTC, 30_000 * ONE_ZKUSD, 1000);

        let request = AdjustVaultRequest {
            vault_id,
            collateral_change: 0,
            debt_change: (10_000 * ONE_ZKUSD) as i64, // Borrow 10k more
            btc_price: TEST_BTC_PRICE,
            block_height: 1001,
        };

        let fee_config = FeeConfig {
            insurance_rate_bps: 2000, // 20%
            has_stakers: true,
        };

        let result = adjust_vault_with_fee_config(&vault, &request, MCR_BPS, fee_config).unwrap();

        // Fee = 10,000 zkUSD * 0.5% = 50 zkUSD
        let expected_fee = 10_000 * ONE_ZKUSD * 50 / 10000;
        assert_eq!(result.fees, expected_fee);

        // Fee split
        assert_eq!(result.fee_split.total, expected_fee);
        assert_eq!(result.fee_split.insurance_reserve, expected_fee * 2000 / 10000); // 20%
    }

    // =========================================================================
    // Redemption by Interest Rate Tests (Liquity V2 Style)
    // =========================================================================

    fn create_redemption_candidate(id: u8, debt: u64, collateral: u64, rate_bps: u64) -> RedemptionCandidate {
        RedemptionCandidate {
            vault_id: [id; 32],
            debt,
            collateral,
            interest_rate_bps: rate_bps,
            icr_bps: 15000, // 150%
        }
    }

    #[test]
    fn test_redemption_ordering_by_rate() {
        let mut candidates = vec![
            create_redemption_candidate(1, 1000 * ONE_ZKUSD, ONE_BTC, 300),  // 3% rate
            create_redemption_candidate(2, 1000 * ONE_ZKUSD, ONE_BTC, 100),  // 1% rate
            create_redemption_candidate(3, 1000 * ONE_ZKUSD, ONE_BTC, 500),  // 5% rate
            create_redemption_candidate(4, 1000 * ONE_ZKUSD, ONE_BTC, 200),  // 2% rate
        ];

        get_redemption_candidates_by_rate(&mut candidates);

        // Should be sorted ascending by rate (lowest first = redeemed first)
        assert_eq!(candidates[0].interest_rate_bps, 100); // 1%
        assert_eq!(candidates[1].interest_rate_bps, 200); // 2%
        assert_eq!(candidates[2].interest_rate_bps, 300); // 3%
        assert_eq!(candidates[3].interest_rate_bps, 500); // 5%
    }

    #[test]
    fn test_process_redemption_single_vault() {
        let candidates = vec![
            create_redemption_candidate(1, 10_000 * ONE_ZKUSD, ONE_BTC, 100),
        ];

        let request = RedemptionRequest {
            zkusd_amount: 5000 * ONE_ZKUSD,
            btc_price: TEST_BTC_PRICE,
            base_rate_bps: 50,
            block_height: 1000,
        };

        let result = process_redemption(&candidates, &request, VM_MIN_DEBT).unwrap();

        assert_eq!(result.allocations.len(), 1);
        assert_eq!(result.vaults_affected, 1);
        assert_eq!(result.vaults_closed, 0);
        assert!(result.redemption_fee > 0);
    }

    #[test]
    fn test_process_redemption_multiple_vaults() {
        let candidates = vec![
            create_redemption_candidate(1, 3000 * ONE_ZKUSD, ONE_BTC / 2, 100), // Low rate, redeemed first
            create_redemption_candidate(2, 3000 * ONE_ZKUSD, ONE_BTC / 2, 200),
            create_redemption_candidate(3, 3000 * ONE_ZKUSD, ONE_BTC / 2, 300), // High rate, protected
        ];

        let request = RedemptionRequest {
            zkusd_amount: 5000 * ONE_ZKUSD,
            btc_price: TEST_BTC_PRICE,
            base_rate_bps: 50,
            block_height: 1000,
        };

        let result = process_redemption(&candidates, &request, VM_MIN_DEBT).unwrap();

        // Should redeem from vault 1 and 2, not touch vault 3
        assert_eq!(result.allocations.len(), 2);
        assert_eq!(result.allocations[0].vault_id, [1u8; 32]); // Low rate first
        assert_eq!(result.allocations[1].vault_id, [2u8; 32]);
    }

    #[test]
    fn test_calculate_safe_interest_rate() {
        let candidates = vec![
            create_redemption_candidate(1, 1000 * ONE_ZKUSD, ONE_BTC, 100), // 1%
            create_redemption_candidate(2, 2000 * ONE_ZKUSD, ONE_BTC, 200), // 2%
            create_redemption_candidate(3, 3000 * ONE_ZKUSD, ONE_BTC, 300), // 3%
            create_redemption_candidate(4, 4000 * ONE_ZKUSD, ONE_BTC, 400), // 4%
        ];
        // Total debt = 10,000

        // At 80% safety, need rate where 20% (2000 debt) is below
        // Vault 1 has 1000, vault 2 has 2000 -> cumulative 3000 at rate 200
        let safe_rate = calculate_safe_interest_rate(&candidates, 10_000 * ONE_ZKUSD, 80);

        // At 20% redeemable = 2000 zkUSD, first vault covers 1000,
        // need 2000 cumulative, so rate should be 200 (vault 2)
        assert_eq!(safe_rate, 200);
    }

    #[test]
    fn test_redemption_closes_small_vault() {
        // Test 1: Vault survives redemption (remaining debt >= min)
        let candidates = vec![
            create_redemption_candidate(1, 14 * ONE_ZKUSD, ONE_BTC / 100, 100),
        ];

        let request = RedemptionRequest {
            zkusd_amount: 10 * ONE_ZKUSD,
            btc_price: TEST_BTC_PRICE,
            base_rate_bps: 50,
            block_height: 1000,
        };

        // min_debt = 10, available = 14 - 10 = 4, redeem 4, remaining = 10
        let result = process_redemption(&candidates, &request, VM_MIN_DEBT).unwrap();
        assert_eq!(result.vaults_closed, 0);
        assert!(!result.allocations[0].vault_closed);

        // Test 2: Full redemption closes vault (min_debt = 0)
        let candidates2 = vec![
            create_redemption_candidate(2, 15 * ONE_ZKUSD, ONE_BTC / 100, 100),
        ];

        let request2 = RedemptionRequest {
            zkusd_amount: 20 * ONE_ZKUSD,
            btc_price: TEST_BTC_PRICE,
            base_rate_bps: 50,
            block_height: 1000,
        };

        // min_debt = 0, available = 15, redeem 15, remaining = 0 -> closed
        let result2 = process_redemption(&candidates2, &request2, 0).unwrap();
        assert_eq!(result2.vaults_closed, 1);
        assert!(result2.allocations[0].vault_closed);
        assert_eq!(result2.allocations[0].remaining_debt, 0);
    }
}
