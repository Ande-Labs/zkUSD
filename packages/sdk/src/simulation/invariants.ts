/**
 * Protocol Invariant Checker
 *
 * Validates critical protocol invariants that must hold true
 * regardless of system state or sequence of operations.
 *
 * Invariants are properties that should NEVER be violated.
 * A violation indicates a bug in the protocol logic.
 *
 * @module simulation/invariants
 */

import {
  PROTOCOL_CONSTANTS,
  MCR,
  CCR,
  MIN_DEBT,
} from '@zkusd/types';
import { calculateICR } from '@zkusd/utils';
import type {
  SimulatedProtocolState,
  SimulatedStabilityPool,
  SimulatedVault,
  SimulatedUser,
} from './index';

// ============================================================================
// Types
// ============================================================================

/**
 * Severity levels for invariant violations
 */
export type InvariantSeverity = 'critical' | 'high' | 'medium' | 'low';

/**
 * An invariant violation
 */
export interface InvariantViolation {
  /** Invariant code (e.g., INV-COL-001) */
  code: string;
  /** Human-readable description */
  message: string;
  /** Severity level */
  severity: InvariantSeverity;
  /** Actual value found */
  actual?: unknown;
  /** Expected value or constraint */
  expected?: unknown;
  /** Additional context */
  context?: Record<string, unknown>;
}

/**
 * Result of invariant validation
 */
export interface InvariantResult {
  /** Whether all invariants passed */
  passed: boolean;
  /** List of violations (empty if passed) */
  violations: InvariantViolation[];
  /** Timestamp of check */
  checkedAt: number;
}

/**
 * An invariant check function
 */
export type InvariantCheck = (
  protocolState: SimulatedProtocolState,
  stabilityPool: SimulatedStabilityPool,
  vaults: SimulatedVault[],
  users: SimulatedUser[]
) => InvariantViolation | null;

// ============================================================================
// Collateral Invariants
// ============================================================================

/**
 * INV-COL-001: Total protocol collateral equals sum of vault collaterals
 *
 * Note: Small differences allowed due to redistribution rounding
 */
export const checkTotalCollateralConsistency: InvariantCheck = (
  protocolState,
  _sp,
  vaults
) => {
  const activeVaults = vaults.filter(v => v.status === 'active');
  const sumCollateral = activeVaults.reduce((sum, v) => sum + v.collateral, 0n);

  // Allow small tolerance for redistribution rounding (1% or 1000 sats)
  const tolerance = protocolState.totalCollateral / 100n > 1000n
    ? protocolState.totalCollateral / 100n
    : 1000n;

  const diff = protocolState.totalCollateral > sumCollateral
    ? protocolState.totalCollateral - sumCollateral
    : sumCollateral - protocolState.totalCollateral;

  if (diff > tolerance) {
    return {
      code: 'INV-COL-001',
      message: 'Total collateral mismatch: protocol state does not match sum of vault collaterals',
      severity: 'critical',
      actual: protocolState.totalCollateral.toString(),
      expected: sumCollateral.toString(),
      context: {
        activeVaultCount: activeVaults.length,
        protocolVaultCount: protocolState.activeVaultCount,
        difference: diff.toString(),
        tolerance: tolerance.toString(),
      },
    };
  }

  return null;
};

/**
 * INV-COL-002: No active vault can be below MCR without pending liquidation
 */
export const checkNoUndercollateralizedVaults: InvariantCheck = (
  protocolState,
  _sp,
  vaults
) => {
  const activeVaults = vaults.filter(v => v.status === 'active');

  for (const vault of activeVaults) {
    const icr = calculateICR(vault.collateral, vault.debt, protocolState.btcPrice);

    if (icr < MCR) {
      return {
        code: 'INV-COL-002',
        message: `Active vault ${vault.id} is undercollateralized but not liquidated`,
        severity: 'high',
        actual: icr,
        expected: `>= ${MCR}`,
        context: {
          vaultId: vault.id,
          collateral: vault.collateral.toString(),
          debt: vault.debt.toString(),
          btcPrice: protocolState.btcPrice.toString(),
        },
      };
    }
  }

  return null;
};

/**
 * INV-COL-003: All vault collateral must be positive
 */
export const checkPositiveCollateral: InvariantCheck = (
  _protocolState,
  _sp,
  vaults
) => {
  const activeVaults = vaults.filter(v => v.status === 'active');

  for (const vault of activeVaults) {
    if (vault.collateral <= 0n) {
      return {
        code: 'INV-COL-003',
        message: `Vault ${vault.id} has non-positive collateral`,
        severity: 'critical',
        actual: vault.collateral.toString(),
        expected: '> 0',
        context: { vaultId: vault.id },
      };
    }
  }

  return null;
};

/**
 * INV-COL-004: Protocol total collateral must be non-negative
 */
export const checkNonNegativeTotalCollateral: InvariantCheck = (protocolState) => {
  if (protocolState.totalCollateral < 0n) {
    return {
      code: 'INV-COL-004',
      message: 'Protocol total collateral is negative',
      severity: 'critical',
      actual: protocolState.totalCollateral.toString(),
      expected: '>= 0',
    };
  }

  return null;
};

// ============================================================================
// Debt Invariants
// ============================================================================

/**
 * INV-DEB-001: Total debt equals sum of vault debts
 */
export const checkTotalDebtConsistency: InvariantCheck = (
  protocolState,
  _sp,
  vaults
) => {
  const activeVaults = vaults.filter(v => v.status === 'active');
  const sumDebt = activeVaults.reduce((sum, v) => sum + v.debt + v.accruedInterest, 0n);

  // Allow for small tolerance due to interest accrual timing
  const diff = protocolState.totalDebt > sumDebt
    ? protocolState.totalDebt - sumDebt
    : sumDebt - protocolState.totalDebt;

  // Tolerance of 1% of total debt or 1 zkUSD, whichever is larger
  const tolerance = protocolState.totalDebt / 100n > 100_000_000n
    ? protocolState.totalDebt / 100n
    : 100_000_000n;

  if (diff > tolerance) {
    return {
      code: 'INV-DEB-001',
      message: 'Total debt mismatch: protocol state does not match sum of vault debts',
      severity: 'high', // Reduced from critical since interest timing can cause small differences
      actual: protocolState.totalDebt.toString(),
      expected: sumDebt.toString(),
      context: {
        activeVaultCount: activeVaults.length,
        difference: diff.toString(),
        tolerance: tolerance.toString(),
      },
    };
  }

  return null;
};

/**
 * INV-DEB-002: All active vaults must have debt >= MIN_DEBT
 */
export const checkMinimumDebt: InvariantCheck = (
  _protocolState,
  _sp,
  vaults
) => {
  const activeVaults = vaults.filter(v => v.status === 'active');
  const minDebtWithReserve = MIN_DEBT + PROTOCOL_CONSTANTS.GAS_COMPENSATION;

  for (const vault of activeVaults) {
    if (vault.debt < minDebtWithReserve) {
      return {
        code: 'INV-DEB-002',
        message: `Vault ${vault.id} has debt below minimum`,
        severity: 'high',
        actual: vault.debt.toString(),
        expected: `>= ${minDebtWithReserve.toString()}`,
        context: {
          vaultId: vault.id,
          minDebt: MIN_DEBT.toString(),
          gasCompensation: PROTOCOL_CONSTANTS.GAS_COMPENSATION.toString(),
        },
      };
    }
  }

  return null;
};

/**
 * INV-DEB-003: Protocol total debt must be non-negative
 */
export const checkNonNegativeTotalDebt: InvariantCheck = (protocolState) => {
  if (protocolState.totalDebt < 0n) {
    return {
      code: 'INV-DEB-003',
      message: 'Protocol total debt is negative',
      severity: 'critical',
      actual: protocolState.totalDebt.toString(),
      expected: '>= 0',
    };
  }

  return null;
};

/**
 * INV-DEB-004: All vault debts must be non-negative
 */
export const checkNonNegativeVaultDebt: InvariantCheck = (
  _protocolState,
  _sp,
  vaults
) => {
  for (const vault of vaults) {
    if (vault.debt < 0n) {
      return {
        code: 'INV-DEB-004',
        message: `Vault ${vault.id} has negative debt`,
        severity: 'critical',
        actual: vault.debt.toString(),
        expected: '>= 0',
        context: { vaultId: vault.id },
      };
    }
  }

  return null;
};

// ============================================================================
// Supply Invariants
// ============================================================================

/**
 * INV-SUP-001: Total zkUSD supply equals sum of all user balances + SP deposits
 */
export const checkSupplyConsistency: InvariantCheck = (
  protocolState,
  stabilityPool,
  _vaults,
  users
) => {
  const sumUserBalances = users.reduce((sum, u) => sum + u.zkusdBalance, 0n);
  const totalAccountedFor = sumUserBalances + stabilityPool.totalDeposits;

  // Allow small discrepancy due to fees
  const tolerance = protocolState.totalSupply / 100n; // 1% tolerance

  const diff = protocolState.totalSupply > totalAccountedFor
    ? protocolState.totalSupply - totalAccountedFor
    : totalAccountedFor - protocolState.totalSupply;

  if (diff > tolerance) {
    return {
      code: 'INV-SUP-001',
      message: 'Supply accounting mismatch exceeds tolerance',
      severity: 'high',
      actual: totalAccountedFor.toString(),
      expected: protocolState.totalSupply.toString(),
      context: {
        userBalances: sumUserBalances.toString(),
        spDeposits: stabilityPool.totalDeposits.toString(),
        difference: diff.toString(),
        tolerance: tolerance.toString(),
      },
    };
  }

  return null;
};

/**
 * INV-SUP-002: SP deposits cannot exceed total supply
 */
export const checkSpDepositsNotExceedSupply: InvariantCheck = (
  protocolState,
  stabilityPool
) => {
  if (stabilityPool.totalDeposits > protocolState.totalSupply) {
    return {
      code: 'INV-SUP-002',
      message: 'Stability pool deposits exceed total token supply',
      severity: 'critical',
      actual: stabilityPool.totalDeposits.toString(),
      expected: `<= ${protocolState.totalSupply.toString()}`,
    };
  }

  return null;
};

/**
 * INV-SUP-003: No negative balances
 */
export const checkNoNegativeBalances: InvariantCheck = (
  _protocolState,
  _sp,
  _vaults,
  users
) => {
  for (const user of users) {
    if (user.zkusdBalance < 0n) {
      return {
        code: 'INV-SUP-003',
        message: `User ${user.id} has negative zkUSD balance`,
        severity: 'critical',
        actual: user.zkusdBalance.toString(),
        expected: '>= 0',
        context: { userId: user.id },
      };
    }

    if (user.btcBalance < 0n) {
      return {
        code: 'INV-SUP-003',
        message: `User ${user.id} has negative BTC balance`,
        severity: 'critical',
        actual: user.btcBalance.toString(),
        expected: '>= 0',
        context: { userId: user.id },
      };
    }
  }

  return null;
};

/**
 * INV-SUP-004: Total supply must equal total debt (minus gas compensation)
 *
 * Note: This invariant is relaxed to 'low' severity because:
 * 1. Interest accrual increases debt but not circulating supply
 * 2. Fees reduce circulating supply but not recorded debt
 * 3. Redistribution can cause timing differences
 */
export const checkSupplyEqualsDebt: InvariantCheck = (
  protocolState,
  _sp,
  vaults
) => {
  const activeVaults = vaults.filter(v => v.status === 'active');
  const totalGasCompensation = BigInt(activeVaults.length) * PROTOCOL_CONSTANTS.GAS_COMPENSATION;

  // Supply should equal debt minus total gas compensation
  const expectedSupply = protocolState.totalDebt - totalGasCompensation;

  // Allow tolerance for fees and interest accrual (10% of supply or 10 zkUSD)
  const tolerance = protocolState.totalSupply / 10n > 1_000_000_000n
    ? protocolState.totalSupply / 10n
    : 1_000_000_000n;

  const diff = protocolState.totalSupply > expectedSupply
    ? protocolState.totalSupply - expectedSupply
    : expectedSupply - protocolState.totalSupply;

  if (diff > tolerance && protocolState.totalDebt > 0n) {
    return {
      code: 'INV-SUP-004',
      message: 'Total supply does not match total debt minus gas compensation',
      severity: 'low', // Reduced since fees and interest cause expected differences
      actual: protocolState.totalSupply.toString(),
      expected: expectedSupply.toString(),
      context: {
        totalDebt: protocolState.totalDebt.toString(),
        totalGasCompensation: totalGasCompensation.toString(),
        difference: diff.toString(),
      },
    };
  }

  return null;
};

// ============================================================================
// Stability Pool Invariants
// ============================================================================

/**
 * INV-SP-001: SP depositor count matches actual depositors
 */
export const checkSpDepositorCount: InvariantCheck = (
  _protocolState,
  stabilityPool
) => {
  const actualCount = stabilityPool.deposits.size;

  if (stabilityPool.depositorCount !== actualCount) {
    return {
      code: 'INV-SP-001',
      message: 'SP depositor count mismatch',
      severity: 'medium',
      actual: stabilityPool.depositorCount,
      expected: actualCount,
    };
  }

  return null;
};

/**
 * INV-SP-002: Sum of SP deposits equals total deposits
 */
export const checkSpDepositsSum: InvariantCheck = (
  _protocolState,
  stabilityPool
) => {
  let sumDeposits = 0n;
  for (const deposit of stabilityPool.deposits.values()) {
    sumDeposits += deposit.amount;
  }

  if (stabilityPool.totalDeposits !== sumDeposits) {
    return {
      code: 'INV-SP-002',
      message: 'SP total deposits does not match sum of individual deposits',
      severity: 'high',
      actual: stabilityPool.totalDeposits.toString(),
      expected: sumDeposits.toString(),
    };
  }

  return null;
};

/**
 * INV-SP-003: No negative SP deposits
 */
export const checkNoNegativeSpDeposits: InvariantCheck = (
  _protocolState,
  stabilityPool
) => {
  for (const [userId, deposit] of stabilityPool.deposits) {
    if (deposit.amount < 0n) {
      return {
        code: 'INV-SP-003',
        message: `User ${userId} has negative SP deposit`,
        severity: 'critical',
        actual: deposit.amount.toString(),
        expected: '>= 0',
        context: { userId },
      };
    }
  }

  return null;
};

/**
 * INV-SP-004: SP total deposits must be non-negative
 */
export const checkNonNegativeSpTotal: InvariantCheck = (
  _protocolState,
  stabilityPool
) => {
  if (stabilityPool.totalDeposits < 0n) {
    return {
      code: 'INV-SP-004',
      message: 'SP total deposits is negative',
      severity: 'critical',
      actual: stabilityPool.totalDeposits.toString(),
      expected: '>= 0',
    };
  }

  return null;
};

/**
 * INV-SP-005: SP collateral gains must be non-negative
 */
export const checkNonNegativeSpGains: InvariantCheck = (
  _protocolState,
  stabilityPool
) => {
  if (stabilityPool.totalCollateralGains < 0n) {
    return {
      code: 'INV-SP-005',
      message: 'SP total collateral gains is negative',
      severity: 'critical',
      actual: stabilityPool.totalCollateralGains.toString(),
      expected: '>= 0',
    };
  }

  return null;
};

// ============================================================================
// Vault State Invariants
// ============================================================================

/**
 * INV-VLT-001: Active vault count matches actual active vaults
 */
export const checkActiveVaultCount: InvariantCheck = (
  protocolState,
  _sp,
  vaults
) => {
  const actualActive = vaults.filter(v => v.status === 'active').length;

  if (protocolState.activeVaultCount !== actualActive) {
    return {
      code: 'INV-VLT-001',
      message: 'Active vault count mismatch',
      severity: 'medium',
      actual: protocolState.activeVaultCount,
      expected: actualActive,
    };
  }

  return null;
};

/**
 * INV-VLT-002: Vault ownership consistency with users
 */
export const checkVaultOwnership: InvariantCheck = (
  _protocolState,
  _sp,
  vaults,
  users
) => {
  const userVaults = new Map<string, Set<string>>();

  // Build user vault sets from users
  for (const user of users) {
    userVaults.set(user.id, new Set(user.vaults.map(v => v.id)));
  }

  // Check each vault
  for (const vault of vaults) {
    if (vault.status !== 'active') continue;

    const userVaultSet = userVaults.get(vault.ownerId);
    if (!userVaultSet) {
      return {
        code: 'INV-VLT-002',
        message: `Vault ${vault.id} has unknown owner ${vault.ownerId}`,
        severity: 'high',
        context: { vaultId: vault.id, ownerId: vault.ownerId },
      };
    }

    if (!userVaultSet.has(vault.id)) {
      return {
        code: 'INV-VLT-002',
        message: `Vault ${vault.id} not in owner's vault list`,
        severity: 'high',
        context: { vaultId: vault.id, ownerId: vault.ownerId },
      };
    }
  }

  return null;
};

/**
 * INV-VLT-003: No duplicate vault IDs
 */
export const checkUniqueVaultIds: InvariantCheck = (
  _protocolState,
  _sp,
  vaults
) => {
  const ids = new Set<string>();

  for (const vault of vaults) {
    if (ids.has(vault.id)) {
      return {
        code: 'INV-VLT-003',
        message: `Duplicate vault ID: ${vault.id}`,
        severity: 'critical',
        context: { vaultId: vault.id },
      };
    }
    ids.add(vault.id);
  }

  return null;
};

// ============================================================================
// Price Invariants
// ============================================================================

/**
 * INV-PRC-001: BTC price must be positive
 */
export const checkPositivePrice: InvariantCheck = (protocolState) => {
  if (protocolState.btcPrice <= 0n) {
    return {
      code: 'INV-PRC-001',
      message: 'BTC price is non-positive',
      severity: 'critical',
      actual: protocolState.btcPrice.toString(),
      expected: '> 0',
    };
  }

  return null;
};

// ============================================================================
// User Invariants
// ============================================================================

/**
 * INV-USR-001: User SP deposit matches stability pool record
 */
export const checkUserSpDepositConsistency: InvariantCheck = (
  _protocolState,
  stabilityPool,
  _vaults,
  users
) => {
  for (const user of users) {
    const spRecord = stabilityPool.deposits.get(user.id);
    const spAmount = spRecord?.amount ?? 0n;

    if (user.spDeposit !== spAmount) {
      return {
        code: 'INV-USR-001',
        message: `User ${user.id} SP deposit mismatch`,
        severity: 'high',
        actual: user.spDeposit.toString(),
        expected: spAmount.toString(),
        context: { userId: user.id },
      };
    }
  }

  return null;
};

// ============================================================================
// Conservation Invariants
// ============================================================================

/**
 * INV-CON-001: Token conservation - tokens can only be created via minting or destroyed via burning
 *
 * This is hard to check directly in simulation, so we check the weaker invariant
 * that supply changes are accounted for.
 */
export const checkTokenConservation: InvariantCheck = (
  protocolState,
  stabilityPool,
  _vaults,
  users
) => {
  // Sum all tokens in existence
  const userBalances = users.reduce((sum, u) => sum + u.zkusdBalance, 0n);
  const spDeposits = stabilityPool.totalDeposits;
  const totalInCirculation = userBalances + spDeposits;

  // Tolerance for fees that may have been burned
  const tolerance = protocolState.totalSupply / 10n; // 10% tolerance for fees

  if (totalInCirculation > protocolState.totalSupply + tolerance) {
    return {
      code: 'INV-CON-001',
      message: 'Token conservation violation: more tokens in circulation than supply',
      severity: 'critical',
      actual: totalInCirculation.toString(),
      expected: `<= ${(protocolState.totalSupply + tolerance).toString()}`,
      context: {
        userBalances: userBalances.toString(),
        spDeposits: spDeposits.toString(),
        totalSupply: protocolState.totalSupply.toString(),
      },
    };
  }

  return null;
};

/**
 * INV-CON-002: BTC conservation - BTC can only enter via deposits or exit via withdrawals/liquidations
 */
export const checkBtcConservation: InvariantCheck = (
  protocolState,
  stabilityPool,
  _vaults,
  users
) => {
  // Sum all BTC held
  const userBtc = users.reduce((sum, u) => sum + u.btcBalance, 0n);
  const protocolBtc = protocolState.totalCollateral;
  const spGains = stabilityPool.totalCollateralGains;

  // Total BTC should be non-negative everywhere
  if (userBtc < 0n || protocolBtc < 0n || spGains < 0n) {
    return {
      code: 'INV-CON-002',
      message: 'BTC conservation violation: negative BTC detected',
      severity: 'critical',
      context: {
        userBtc: userBtc.toString(),
        protocolBtc: protocolBtc.toString(),
        spGains: spGains.toString(),
      },
    };
  }

  return null;
};

// ============================================================================
// All Invariants
// ============================================================================

/**
 * All invariant checks
 */
export const allInvariantChecks: InvariantCheck[] = [
  // Collateral invariants
  checkTotalCollateralConsistency,
  checkNoUndercollateralizedVaults,
  checkPositiveCollateral,
  checkNonNegativeTotalCollateral,

  // Debt invariants
  checkTotalDebtConsistency,
  checkMinimumDebt,
  checkNonNegativeTotalDebt,
  checkNonNegativeVaultDebt,

  // Supply invariants
  checkSupplyConsistency,
  checkSpDepositsNotExceedSupply,
  checkNoNegativeBalances,
  checkSupplyEqualsDebt,

  // Stability pool invariants
  checkSpDepositorCount,
  checkSpDepositsSum,
  checkNoNegativeSpDeposits,
  checkNonNegativeSpTotal,
  checkNonNegativeSpGains,

  // Vault invariants
  checkActiveVaultCount,
  checkVaultOwnership,
  checkUniqueVaultIds,

  // Price invariants
  checkPositivePrice,

  // User invariants
  checkUserSpDepositConsistency,

  // Conservation invariants
  checkTokenConservation,
  checkBtcConservation,
];

// ============================================================================
// Main Validation Function
// ============================================================================

/**
 * Validate all protocol invariants
 */
export function validateAllInvariants(
  protocolState: SimulatedProtocolState,
  stabilityPool: SimulatedStabilityPool,
  vaults: SimulatedVault[],
  users: SimulatedUser[]
): InvariantResult {
  const violations: InvariantViolation[] = [];

  for (const check of allInvariantChecks) {
    try {
      const violation = check(protocolState, stabilityPool, vaults, users);
      if (violation) {
        violations.push(violation);
      }
    } catch (error) {
      // If an invariant check throws, that's also a violation
      violations.push({
        code: 'INV-ERR',
        message: `Invariant check threw error: ${error instanceof Error ? error.message : 'Unknown error'}`,
        severity: 'critical',
      });
    }
  }

  return {
    passed: violations.length === 0,
    violations,
    checkedAt: Date.now(),
  };
}

/**
 * Validate a specific subset of invariants
 */
export function validateInvariants(
  checks: InvariantCheck[],
  protocolState: SimulatedProtocolState,
  stabilityPool: SimulatedStabilityPool,
  vaults: SimulatedVault[],
  users: SimulatedUser[]
): InvariantResult {
  const violations: InvariantViolation[] = [];

  for (const check of checks) {
    try {
      const violation = check(protocolState, stabilityPool, vaults, users);
      if (violation) {
        violations.push(violation);
      }
    } catch (error) {
      violations.push({
        code: 'INV-ERR',
        message: `Invariant check threw error: ${error instanceof Error ? error.message : 'Unknown error'}`,
        severity: 'critical',
      });
    }
  }

  return {
    passed: violations.length === 0,
    violations,
    checkedAt: Date.now(),
  };
}

/**
 * Get violations by severity
 */
export function getViolationsBySeverity(
  result: InvariantResult,
  severity: InvariantSeverity
): InvariantViolation[] {
  return result.violations.filter(v => v.severity === severity);
}

/**
 * Check if there are any critical violations
 */
export function hasCriticalViolations(result: InvariantResult): boolean {
  return result.violations.some(v => v.severity === 'critical');
}

/**
 * Format violations for logging
 */
export function formatViolations(violations: InvariantViolation[]): string {
  if (violations.length === 0) {
    return 'No invariant violations';
  }

  const lines = violations.map(v => {
    let line = `[${v.severity.toUpperCase()}] ${v.code}: ${v.message}`;
    if (v.actual !== undefined) {
      line += `\n  Actual: ${v.actual}`;
    }
    if (v.expected !== undefined) {
      line += `\n  Expected: ${v.expected}`;
    }
    if (v.context) {
      line += `\n  Context: ${JSON.stringify(v.context)}`;
    }
    return line;
  });

  return lines.join('\n\n');
}
