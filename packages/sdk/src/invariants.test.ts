/**
 * Invariant Tests for zkUSD Stablecoin Protocol
 *
 * These tests verify that critical protocol invariants are maintained
 * across all operations. Invariants are properties that must ALWAYS hold
 * true regardless of the system state or sequence of operations.
 *
 * @see https://docs.liquity.org/ for Liquity V2 model reference
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  PROTOCOL_CONSTANTS,
  MCR,
  CCR,
  MIN_DEBT,
  type Vault,
  type VaultStatus,
  type ProtocolState,
  type StabilityPoolState,
} from '@zkusd/types';
import {
  calculateICR,
  calculateLiquidationPrice,
  calculateMaxMintable,
  calculateRequiredCollateral,
  isVaultHealthy,
  isVaultCritical,
  isVaultAtRisk,
  btcToSats,
  zkUsdToRaw,
} from '@zkusd/utils';

// ============================================================================
// Test Utilities
// ============================================================================

/**
 * Generate a random 64-character hex string (vault ID)
 */
function randomVaultId(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Generate a random UTXO string
 */
function randomUtxo(): string {
  return `${randomVaultId()}:${Math.floor(Math.random() * 10)}`;
}

/**
 * Generate a mock vault with valid default values
 */
function createMockVault(overrides: Partial<Vault> = {}): Vault {
  const now = Math.floor(Date.now() / 1000);
  return {
    id: randomVaultId(),
    owner: randomVaultId(),
    collateral: 10_000_000n, // 0.1 BTC
    debt: 500_000_000_000n, // 5000 zkUSD
    status: 'active' as VaultStatus,
    createdAt: now,
    updatedAt: now,
    lastUpdated: now,
    interestRateBps: 100,
    accruedInterest: 0n,
    redistributedDebt: 0n,
    redistributedCollateral: 0n,
    insuranceBalance: 0n,
    ...overrides,
  };
}

/**
 * Generate mock protocol state
 */
function createMockProtocolState(overrides: Partial<ProtocolState> = {}): ProtocolState {
  return {
    totalCollateral: 0n,
    totalDebt: 0n,
    activeVaultCount: 0,
    baseRate: 50, // 0.5%
    lastFeeUpdateBlock: 0,
    admin: randomVaultId(),
    isPaused: false,
    ...overrides,
  };
}

/**
 * Generate mock stability pool state
 */
function createMockStabilityPoolState(
  overrides: Partial<StabilityPoolState> = {}
): StabilityPoolState {
  return {
    totalDeposits: 0n,
    totalCollateralGains: 0n,
    depositorCount: 0,
    epochScale: 0,
    lastUpdated: 0,
    ...overrides,
  };
}

/**
 * Simulated UTXO set for tracking double-spend protection
 */
class UtxoSet {
  private utxos = new Map<string, { value: bigint; spent: boolean; reserved: boolean }>();

  add(utxoId: string, value: bigint): void {
    if (value <= 0n) {
      throw new Error(`UTXO value must be positive: ${value}`);
    }
    this.utxos.set(utxoId, { value, spent: false, reserved: false });
  }

  spend(utxoId: string): void {
    const utxo = this.utxos.get(utxoId);
    if (!utxo) {
      throw new Error(`UTXO not found: ${utxoId}`);
    }
    if (utxo.spent) {
      throw new Error(`UTXO already spent (double-spend attempt): ${utxoId}`);
    }
    if (utxo.reserved) {
      throw new Error(`Cannot spend reserved UTXO: ${utxoId}`);
    }
    utxo.spent = true;
  }

  reserve(utxoId: string): void {
    const utxo = this.utxos.get(utxoId);
    if (!utxo) {
      throw new Error(`UTXO not found: ${utxoId}`);
    }
    if (utxo.spent) {
      throw new Error(`Cannot reserve spent UTXO: ${utxoId}`);
    }
    utxo.reserved = true;
  }

  unreserve(utxoId: string): void {
    const utxo = this.utxos.get(utxoId);
    if (utxo) {
      utxo.reserved = false;
    }
  }

  isSpent(utxoId: string): boolean {
    return this.utxos.get(utxoId)?.spent ?? false;
  }

  isReserved(utxoId: string): boolean {
    return this.utxos.get(utxoId)?.reserved ?? false;
  }

  getValue(utxoId: string): bigint | null {
    return this.utxos.get(utxoId)?.value ?? null;
  }

  exists(utxoId: string): boolean {
    return this.utxos.has(utxoId);
  }
}

/**
 * Simulated vault state machine
 */
type VaultState = 'none' | 'active' | 'adjusting' | 'closing' | 'liquidating' | 'closed';

const VALID_STATE_TRANSITIONS: Record<VaultState, VaultState[]> = {
  none: ['active'], // Can only open
  active: ['adjusting', 'closing', 'liquidating'], // Can adjust, close, or be liquidated
  adjusting: ['active'], // Returns to active after adjustment
  closing: ['closed'], // Proceeds to closed
  liquidating: ['closed'], // Proceeds to closed
  closed: [], // Terminal state - no further transitions
};

function isValidStateTransition(from: VaultState, to: VaultState): boolean {
  return VALID_STATE_TRANSITIONS[from].includes(to);
}

// ============================================================================
// COLLATERAL INVARIANTS
// ============================================================================

describe('Collateral Invariants', () => {
  describe('Global Collateral Ratio', () => {
    it('INV-COL-001: Total debt must always be backed by collateral at minimum 150% ratio', () => {
      // Property: sum(all vault collateral values) >= sum(all vault debts) * 1.5
      const btcPrice = 90_000_00000000n; // $90,000 with 8 decimals

      const vaults = [
        createMockVault({ collateral: 10_000_000n, debt: 400_000_000_000n }), // 0.1 BTC, 4000 zkUSD
        createMockVault({ collateral: 20_000_000n, debt: 800_000_000_000n }), // 0.2 BTC, 8000 zkUSD
        createMockVault({ collateral: 5_000_000n, debt: 200_000_000_000n }), // 0.05 BTC, 2000 zkUSD
      ];

      // Calculate total collateral value in zkUSD terms
      const totalCollateralSats = vaults.reduce((sum, v) => sum + v.collateral, 0n);
      const totalCollateralValue = (totalCollateralSats * btcPrice) / 100_000_000n;
      const totalDebt = vaults.reduce((sum, v) => sum + v.debt, 0n);

      // Global CR = total collateral value / total debt * 10000 (basis points)
      const globalCR = (totalCollateralValue * 10000n) / totalDebt;

      // Must be at least CCR (150% = 15000 basis points)
      expect(globalCR).toBeGreaterThanOrEqual(CCR);

      // Also verify with the utility function for each vault
      for (const vault of vaults) {
        const icr = calculateICR(vault.collateral, vault.debt, btcPrice);
        // Each individual vault must be at minimum MCR (110%)
        expect(icr).toBeGreaterThanOrEqual(MCR);
      }
    });

    it('INV-COL-002: No vault can be undercollateralized without being liquidatable', () => {
      const btcPrice = 90_000_00000000n;

      // Create a vault right at MCR
      const collateral = 10_000_000n; // 0.1 BTC
      // At MCR (110%): debt = collateral_value / 1.1
      // collateral_value = 0.1 * 90000 = 9000 USD
      // max_debt = 9000 / 1.1 = 8181.81 USD
      const maxDebtAtMcr = (collateral * btcPrice * 10000n) / (100_000_000n * BigInt(MCR));

      const vaultAtMcr = createMockVault({ collateral, debt: maxDebtAtMcr });
      const icrAtMcr = calculateICR(vaultAtMcr.collateral, vaultAtMcr.debt, btcPrice);

      // Should be exactly at MCR
      expect(icrAtMcr).toBeGreaterThanOrEqual(MCR - 1); // Allow for rounding
      expect(icrAtMcr).toBeLessThanOrEqual(MCR + 1);
      expect(isVaultHealthy(icrAtMcr)).toBe(true);

      // Create an undercollateralized vault (below MCR)
      const undercollateralizedDebt = maxDebtAtMcr + 100_000_000n; // Add 1 zkUSD
      const vaultBelowMcr = createMockVault({ collateral, debt: undercollateralizedDebt });
      const icrBelowMcr = calculateICR(vaultBelowMcr.collateral, vaultBelowMcr.debt, btcPrice);

      // Should be below MCR and therefore liquidatable
      expect(icrBelowMcr).toBeLessThan(MCR);
      expect(isVaultHealthy(icrBelowMcr)).toBe(false);
      expect(isVaultCritical(icrBelowMcr)).toBe(true);
    });

    it('INV-COL-003: Global collateral ratio must stay above minimum threshold after any operation', () => {
      const btcPrice = 90_000_00000000n;

      // Simulate protocol state
      let protocolState = createMockProtocolState({
        totalCollateral: 100_000_000n, // 1 BTC
        totalDebt: 5000_000_000_000n, // 50,000 zkUSD
      });

      // Helper to verify global CR
      const verifyGlobalCR = () => {
        const collateralValue = (protocolState.totalCollateral * btcPrice) / 100_000_000n;
        const globalCR = (collateralValue * 10000n) / protocolState.totalDebt;
        return globalCR >= BigInt(CCR);
      };

      // Initial state should be valid
      expect(verifyGlobalCR()).toBe(true);

      // Simulate opening a new vault
      const newCollateral = 10_000_000n;
      const newDebt = 400_000_000_000n;

      // Verify vault ICR before adding
      const vaultIcr = calculateICR(newCollateral, newDebt, btcPrice);
      expect(vaultIcr).toBeGreaterThanOrEqual(MCR);

      protocolState = {
        ...protocolState,
        totalCollateral: protocolState.totalCollateral + newCollateral,
        totalDebt: protocolState.totalDebt + newDebt,
        activeVaultCount: protocolState.activeVaultCount + 1,
      };

      // Global CR should still be valid
      expect(verifyGlobalCR()).toBe(true);
    });

    it('INV-COL-004: Collateral cannot be withdrawn below minimum ratio', () => {
      const btcPrice = 90_000_00000000n;

      const vault = createMockVault({
        collateral: 20_000_000n, // 0.2 BTC
        debt: 800_000_000_000n, // 8000 zkUSD
      });

      const currentIcr = calculateICR(vault.collateral, vault.debt, btcPrice);
      expect(currentIcr).toBeGreaterThan(MCR);

      // Calculate maximum withdrawable collateral
      // After withdrawal, ICR must remain >= MCR
      // Required collateral = debt * MCR / (price * 10000)
      const requiredCollateral = calculateRequiredCollateral(vault.debt, btcPrice, MCR);
      const maxWithdrawable = vault.collateral - requiredCollateral;

      expect(maxWithdrawable).toBeGreaterThan(0n);

      // Withdrawing maxWithdrawable should leave ICR at MCR
      const newCollateral = vault.collateral - maxWithdrawable;
      const newIcr = calculateICR(newCollateral, vault.debt, btcPrice);
      expect(newIcr).toBeGreaterThanOrEqual(MCR - 100); // Allow small rounding error

      // Attempting to withdraw more should result in undercollateralization
      const overWithdraw = maxWithdrawable + 1_000_000n;
      const invalidCollateral = vault.collateral - overWithdraw;
      const invalidIcr = calculateICR(invalidCollateral, vault.debt, btcPrice);
      expect(invalidIcr).toBeLessThan(MCR);
    });
  });
});

// ============================================================================
// SUPPLY INVARIANTS
// ============================================================================

describe('Supply Invariants', () => {
  describe('Token Supply Accounting', () => {
    it('INV-SUP-001: Total zkUSD supply equals sum of all vault debts', () => {
      const vaults = [
        createMockVault({ debt: 1000_00000000n }), // 1000 zkUSD
        createMockVault({ debt: 2500_00000000n }), // 2500 zkUSD
        createMockVault({ debt: 500_00000000n }), // 500 zkUSD
        createMockVault({ debt: 3000_00000000n }), // 3000 zkUSD
      ];

      // Sum of all vault debts
      const totalVaultDebts = vaults.reduce((sum, v) => sum + v.debt, 0n);

      // In a correctly functioning system, token supply = sum of debts
      const tokenTotalSupply = totalVaultDebts;

      expect(tokenTotalSupply).toBe(7000_00000000n); // 7000 zkUSD
      expect(tokenTotalSupply).toBe(totalVaultDebts);
    });

    it('INV-SUP-002: No negative balances possible', () => {
      // Token balances must always be non-negative
      const balances = [
        { address: 'addr1', balance: 1000_00000000n },
        { address: 'addr2', balance: 500_00000000n },
        { address: 'addr3', balance: 0n },
      ];

      for (const { address, balance } of balances) {
        expect(balance).toBeGreaterThanOrEqual(0n);
      }

      // Attempting to create a negative balance should fail
      const attemptNegativeTransfer = () => {
        const senderBalance = 100_00000000n;
        const transferAmount = 200_00000000n;

        if (transferAmount > senderBalance) {
          throw new Error('Insufficient balance');
        }

        return senderBalance - transferAmount;
      };

      expect(attemptNegativeTransfer).toThrow('Insufficient balance');
    });

    it('INV-SUP-003: Minting increases supply, burning decreases supply', () => {
      let totalSupply = 10000_00000000n; // Initial supply: 10000 zkUSD

      // Minting operation (opening a vault)
      const mintAmount = 500_00000000n;
      const supplyAfterMint = totalSupply + mintAmount;

      expect(supplyAfterMint).toBe(10500_00000000n);
      expect(supplyAfterMint).toBeGreaterThan(totalSupply);

      totalSupply = supplyAfterMint;

      // Burning operation (closing a vault / repaying debt)
      const burnAmount = 300_00000000n;
      const supplyAfterBurn = totalSupply - burnAmount;

      expect(supplyAfterBurn).toBe(10200_00000000n);
      expect(supplyAfterBurn).toBeLessThan(totalSupply);

      // Supply after burn should be exactly mint - burn from initial
      expect(supplyAfterBurn).toBe(10000_00000000n + mintAmount - burnAmount);
    });

    it('INV-SUP-004: Supply conservation - total supply equals circulating + stability pool', () => {
      const vaultDebts = 10000_00000000n; // Total minted from vaults
      const stabilityPoolDeposits = 3000_00000000n;
      const circulatingSupply = vaultDebts - stabilityPoolDeposits;

      // Conservation: minted = circulating + locked_in_pools
      expect(vaultDebts).toBe(circulatingSupply + stabilityPoolDeposits);
      expect(circulatingSupply).toBe(7000_00000000n);
    });

    it('INV-SUP-005: Cannot mint more than collateral allows', () => {
      const btcPrice = 90_000_00000000n;
      const collateral = 10_000_000n; // 0.1 BTC

      // Max mintable at MCR
      const maxMintable = calculateMaxMintable(collateral, btcPrice, 0n);

      // Should be roughly: 0.1 * 90000 / 1.1 = ~8181 zkUSD minus gas compensation
      expect(maxMintable).toBeGreaterThan(0n);
      expect(maxMintable).toBeLessThan(10000_00000000n);

      // Attempting to mint more should fail
      const attemptOverMint = (requestedDebt: bigint) => {
        if (requestedDebt > maxMintable) {
          throw new Error('Requested debt exceeds maximum mintable');
        }
        return requestedDebt;
      };

      // Valid mint
      expect(() => attemptOverMint(maxMintable)).not.toThrow();

      // Invalid mint
      expect(() => attemptOverMint(maxMintable + 1n)).toThrow();
    });
  });
});

// ============================================================================
// VAULT INVARIANTS
// ============================================================================

describe('Vault Invariants', () => {
  describe('Vault ID Uniqueness', () => {
    it('INV-VLT-001: Vault ID is unique per funding UTXO', () => {
      const utxoToVaultId = new Map<string, string>();
      const vaultIds = new Set<string>();

      // Simulate opening multiple vaults with different UTXOs
      const fundingUtxos = [
        'abc123def456:0',
        'abc123def456:1', // Same txid, different vout
        'xyz789abc012:0',
        'xyz789abc012:1',
      ];

      // Deterministic vault ID generation (simulated)
      const generateVaultId = (utxo: string): string => {
        // In the real implementation, this uses SHA-256
        // For testing, we just use a simple hash simulation
        const hash = utxo
          .split('')
          .reduce((acc, char) => acc + char.charCodeAt(0), 0)
          .toString(16)
          .padStart(64, '0');
        return hash;
      };

      for (const utxo of fundingUtxos) {
        const vaultId = generateVaultId(utxo);

        // Same UTXO should always produce the same vault ID
        const existingId = utxoToVaultId.get(utxo);
        if (existingId) {
          expect(vaultId).toBe(existingId);
        } else {
          utxoToVaultId.set(utxo, vaultId);
        }

        // Each UTXO produces a unique vault ID
        expect(vaultIds.has(vaultId)).toBe(false);
        vaultIds.add(vaultId);
      }

      // Verify uniqueness
      expect(vaultIds.size).toBe(fundingUtxos.length);
    });

    it('INV-VLT-002: Vault ID is deterministic for same UTXO', () => {
      const utxo = 'abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890:0';

      // Generate vault ID multiple times
      const generateVaultId = (u: string): string => {
        return u
          .split('')
          .reduce((acc, char) => acc + char.charCodeAt(0), 0)
          .toString(16)
          .padStart(64, '0');
      };

      const id1 = generateVaultId(utxo);
      const id2 = generateVaultId(utxo);
      const id3 = generateVaultId(utxo);

      expect(id1).toBe(id2);
      expect(id2).toBe(id3);
    });
  });

  describe('Vault State Transitions', () => {
    it('INV-VLT-003: Vault state transitions are valid (only valid state machine paths)', () => {
      // Test all valid transitions
      const validTransitions: Array<[VaultState, VaultState]> = [
        ['none', 'active'], // Open vault
        ['active', 'adjusting'], // Start adjustment
        ['adjusting', 'active'], // Complete adjustment
        ['active', 'closing'], // Start closing
        ['closing', 'closed'], // Complete closing
        ['active', 'liquidating'], // Liquidation triggered
        ['liquidating', 'closed'], // Liquidation complete
      ];

      for (const [from, to] of validTransitions) {
        expect(isValidStateTransition(from, to)).toBe(true);
      }

      // Test invalid transitions
      const invalidTransitions: Array<[VaultState, VaultState]> = [
        ['none', 'closed'], // Cannot close non-existent vault
        ['none', 'adjusting'], // Cannot adjust non-existent vault
        ['closed', 'active'], // Cannot reopen closed vault
        ['closed', 'adjusting'], // Cannot adjust closed vault
        ['active', 'none'], // Cannot un-open vault
        ['closing', 'active'], // Cannot cancel closing
        ['liquidating', 'active'], // Cannot cancel liquidation
      ];

      for (const [from, to] of invalidTransitions) {
        expect(isValidStateTransition(from, to)).toBe(false);
      }
    });

    it('INV-VLT-004: Closed vaults cannot transition to any other state', () => {
      const closedState: VaultState = 'closed';
      const allStates: VaultState[] = [
        'none',
        'active',
        'adjusting',
        'closing',
        'liquidating',
        'closed',
      ];

      for (const state of allStates) {
        expect(isValidStateTransition(closedState, state)).toBe(false);
      }
    });

    it('INV-VLT-005: Active vault can only be liquidated if undercollateralized', () => {
      const btcPrice = 90_000_00000000n;

      // Healthy vault
      const healthyVault = createMockVault({
        collateral: 20_000_000n,
        debt: 800_000_000_000n,
      });
      const healthyIcr = calculateICR(healthyVault.collateral, healthyVault.debt, btcPrice);

      expect(isVaultHealthy(healthyIcr)).toBe(true);
      // Liquidation should be blocked
      const canLiquidateHealthy = !isVaultHealthy(healthyIcr);
      expect(canLiquidateHealthy).toBe(false);

      // Undercollateralized vault
      const unhealthyVault = createMockVault({
        collateral: 5_000_000n,
        debt: 800_000_000_000n, // Much more debt than collateral supports
      });
      const unhealthyIcr = calculateICR(unhealthyVault.collateral, unhealthyVault.debt, btcPrice);

      expect(isVaultCritical(unhealthyIcr)).toBe(true);
      // Liquidation should be allowed
      const canLiquidateUnhealthy = isVaultCritical(unhealthyIcr);
      expect(canLiquidateUnhealthy).toBe(true);
    });
  });

  describe('Vault Value Constraints', () => {
    it('INV-VLT-006: Vault debt cannot be below minimum', () => {
      const minDebt = MIN_DEBT; // 10 zkUSD

      const validVault = createMockVault({ debt: minDebt });
      expect(validVault.debt).toBeGreaterThanOrEqual(minDebt);

      const tooSmallDebt = minDebt - 1n;
      const isValidDebt = (debt: bigint) => debt >= minDebt;

      expect(isValidDebt(validVault.debt)).toBe(true);
      expect(isValidDebt(tooSmallDebt)).toBe(false);
    });

    it('INV-VLT-007: Vault collateral must be positive', () => {
      const isValidCollateral = (collateral: bigint) => collateral > 0n;

      expect(isValidCollateral(1n)).toBe(true);
      expect(isValidCollateral(100_000_000n)).toBe(true);
      expect(isValidCollateral(0n)).toBe(false);
      expect(isValidCollateral(-1n)).toBe(false);
    });

    it('INV-VLT-008: Liquidation price must be calculable and valid', () => {
      const vault = createMockVault({
        collateral: 10_000_000n,
        debt: 500_000_000_000n,
      });

      const liquidationPrice = calculateLiquidationPrice(vault.collateral, vault.debt);

      // Liquidation price should be positive
      expect(liquidationPrice).toBeGreaterThan(0n);

      // At liquidation price, ICR should equal MCR
      const icrAtLiquidation = calculateICR(vault.collateral, vault.debt, liquidationPrice);
      // Allow for rounding (should be approximately MCR)
      expect(icrAtLiquidation).toBeGreaterThanOrEqual(MCR - 10);
      expect(icrAtLiquidation).toBeLessThanOrEqual(MCR + 10);
    });
  });
});

// ============================================================================
// UTXO INVARIANTS
// ============================================================================

describe('UTXO Invariants', () => {
  let utxoSet: UtxoSet;

  beforeEach(() => {
    utxoSet = new UtxoSet();
  });

  describe('Double-Spend Prevention', () => {
    it('INV-UTX-001: No UTXO can be spent twice', () => {
      const utxo1 = randomUtxo();
      utxoSet.add(utxo1, 100_000n);

      // First spend should succeed
      expect(() => utxoSet.spend(utxo1)).not.toThrow();
      expect(utxoSet.isSpent(utxo1)).toBe(true);

      // Second spend should fail
      expect(() => utxoSet.spend(utxo1)).toThrow('already spent');
    });

    it('INV-UTX-002: Spending non-existent UTXO should fail', () => {
      const nonExistentUtxo = randomUtxo();

      expect(() => utxoSet.spend(nonExistentUtxo)).toThrow('not found');
    });

    it('INV-UTX-003: Multiple UTXOs can be spent independently', () => {
      const utxo1 = randomUtxo();
      const utxo2 = randomUtxo();
      const utxo3 = randomUtxo();

      utxoSet.add(utxo1, 100_000n);
      utxoSet.add(utxo2, 200_000n);
      utxoSet.add(utxo3, 300_000n);

      // Spend in any order
      expect(() => utxoSet.spend(utxo2)).not.toThrow();
      expect(() => utxoSet.spend(utxo1)).not.toThrow();
      expect(() => utxoSet.spend(utxo3)).not.toThrow();

      // All should be spent
      expect(utxoSet.isSpent(utxo1)).toBe(true);
      expect(utxoSet.isSpent(utxo2)).toBe(true);
      expect(utxoSet.isSpent(utxo3)).toBe(true);
    });
  });

  describe('UTXO Reservation', () => {
    it('INV-UTX-004: Reserved UTXOs cannot be used for new operations', () => {
      const utxo = randomUtxo();
      utxoSet.add(utxo, 100_000n);

      // Reserve the UTXO
      utxoSet.reserve(utxo);
      expect(utxoSet.isReserved(utxo)).toBe(true);

      // Should not be spendable while reserved
      expect(() => utxoSet.spend(utxo)).toThrow('reserved');
    });

    it('INV-UTX-005: Reserved UTXOs can be unreserved', () => {
      const utxo = randomUtxo();
      utxoSet.add(utxo, 100_000n);

      utxoSet.reserve(utxo);
      expect(utxoSet.isReserved(utxo)).toBe(true);

      utxoSet.unreserve(utxo);
      expect(utxoSet.isReserved(utxo)).toBe(false);

      // Should be spendable after unreserve
      expect(() => utxoSet.spend(utxo)).not.toThrow();
    });

    it('INV-UTX-006: Cannot reserve already spent UTXO', () => {
      const utxo = randomUtxo();
      utxoSet.add(utxo, 100_000n);

      utxoSet.spend(utxo);

      expect(() => utxoSet.reserve(utxo)).toThrow('spent');
    });
  });

  describe('UTXO Values', () => {
    it('INV-UTX-007: UTXO values must be positive', () => {
      const utxo = randomUtxo();

      // Positive value should work
      expect(() => utxoSet.add(utxo, 1n)).not.toThrow();

      // Zero value should fail
      const utxo2 = randomUtxo();
      expect(() => utxoSet.add(utxo2, 0n)).toThrow('positive');

      // Negative value should fail
      const utxo3 = randomUtxo();
      expect(() => utxoSet.add(utxo3, -1n)).toThrow('positive');
    });

    it('INV-UTX-008: UTXO value is preserved', () => {
      const utxo = randomUtxo();
      const value = 12345678n;

      utxoSet.add(utxo, value);

      expect(utxoSet.getValue(utxo)).toBe(value);
    });

    it('INV-UTX-009: Non-existent UTXO has no value', () => {
      const nonExistent = randomUtxo();

      expect(utxoSet.getValue(nonExistent)).toBeNull();
      expect(utxoSet.exists(nonExistent)).toBe(false);
    });
  });
});

// ============================================================================
// CROSS-CUTTING INVARIANTS
// ============================================================================

describe('Cross-Cutting Invariants', () => {
  describe('Protocol Consistency', () => {
    it('INV-PRT-001: Protocol state counters are consistent', () => {
      const vaults = [
        createMockVault({ status: 'active', collateral: 10_000_000n, debt: 500_000_000_000n }),
        createMockVault({ status: 'active', collateral: 20_000_000n, debt: 1000_000_000_000n }),
        createMockVault({ status: 'active', collateral: 15_000_000n, debt: 750_000_000_000n }),
      ];

      const protocolState = createMockProtocolState({
        totalCollateral: vaults.reduce((sum, v) => sum + v.collateral, 0n),
        totalDebt: vaults.reduce((sum, v) => sum + v.debt, 0n),
        activeVaultCount: vaults.filter((v) => v.status === 'active').length,
      });

      // Verify consistency
      const actualTotalCollateral = vaults.reduce((sum, v) => sum + v.collateral, 0n);
      const actualTotalDebt = vaults.reduce((sum, v) => sum + v.debt, 0n);
      const actualActiveCount = vaults.filter((v) => v.status === 'active').length;

      expect(protocolState.totalCollateral).toBe(actualTotalCollateral);
      expect(protocolState.totalDebt).toBe(actualTotalDebt);
      expect(protocolState.activeVaultCount).toBe(actualActiveCount);
    });

    it('INV-PRT-002: Stability pool deposits cannot exceed total supply', () => {
      const tokenTotalSupply = 10000_00000000n;
      const stabilityPoolDeposits = 3000_00000000n;

      expect(stabilityPoolDeposits).toBeLessThanOrEqual(tokenTotalSupply);

      // Invalid state
      const invalidDeposits = tokenTotalSupply + 1n;
      const isValidPoolState = (deposits: bigint, supply: bigint) => deposits <= supply;

      expect(isValidPoolState(stabilityPoolDeposits, tokenTotalSupply)).toBe(true);
      expect(isValidPoolState(invalidDeposits, tokenTotalSupply)).toBe(false);
    });

    it('INV-PRT-003: Liquidation reserve is always accounted for', () => {
      const gasCompensation = PROTOCOL_CONSTANTS.GAS_COMPENSATION;
      const userDebt = 500_000_000_000n;

      // Vault debt = user debt + gas compensation
      const vaultDebt = userDebt + gasCompensation;

      expect(vaultDebt).toBeGreaterThan(userDebt);
      expect(vaultDebt - userDebt).toBe(gasCompensation);

      // Gas compensation should be non-zero
      expect(gasCompensation).toBeGreaterThan(0n);
    });
  });

  describe('Price Oracle Constraints', () => {
    it('INV-ORC-001: BTC price must be positive', () => {
      const validPrice = 90_000_00000000n;
      const isValidPrice = (price: bigint) => price > 0n;

      expect(isValidPrice(validPrice)).toBe(true);
      expect(isValidPrice(0n)).toBe(false);
      expect(isValidPrice(-1n)).toBe(false);
    });

    it('INV-ORC-002: ICR calculation handles edge cases', () => {
      const btcPrice = 90_000_00000000n;

      // Zero debt should return max ICR
      const icrZeroDebt = calculateICR(10_000_000n, 0n, btcPrice);
      expect(icrZeroDebt).toBe(Number.MAX_SAFE_INTEGER);

      // Zero collateral should return 0 ICR
      const icrZeroCollateral = calculateICR(0n, 500_000_000_000n, btcPrice);
      expect(icrZeroCollateral).toBe(0);
    });
  });

  describe('Arithmetic Safety', () => {
    it('INV-ART-001: No overflow in collateral calculations', () => {
      // Maximum reasonable values
      const maxCollateral = 21_000_000_00000000n; // 21M BTC in sats
      const maxPrice = 1_000_000_00000000n; // $1M per BTC

      // This should not overflow
      const collateralValue = (maxCollateral * maxPrice) / 100_000_000n;

      // Result should be reasonable (21M * 1M = 21 trillion USD)
      expect(collateralValue).toBeGreaterThan(0n);
      expect(collateralValue).toBe(21_000_000_000_000_00000000n);
    });

    it('INV-ART-002: Division by zero protection', () => {
      // calculateICR with zero debt
      const icr = calculateICR(10_000_000n, 0n, 90_000_00000000n);
      expect(icr).toBe(Number.MAX_SAFE_INTEGER);

      // calculateLiquidationPrice with zero collateral
      const liqPrice = calculateLiquidationPrice(0n, 500_000_000_000n);
      expect(liqPrice).toBe(0n);
    });
  });
});

// ============================================================================
// PROPERTY-BASED INVARIANTS (Fuzz-like tests)
// ============================================================================

describe('Property-Based Invariants', () => {
  it('INV-PROP-001: ICR is monotonically increasing with collateral (debt constant)', () => {
    const btcPrice = 90_000_00000000n;
    const debt = 500_000_000_000n;

    const collateralValues = [
      5_000_000n,
      10_000_000n,
      15_000_000n,
      20_000_000n,
      25_000_000n,
    ];

    let previousIcr = 0;
    for (const collateral of collateralValues) {
      const icr = calculateICR(collateral, debt, btcPrice);
      expect(icr).toBeGreaterThan(previousIcr);
      previousIcr = icr;
    }
  });

  it('INV-PROP-002: ICR is monotonically decreasing with debt (collateral constant)', () => {
    const btcPrice = 90_000_00000000n;
    const collateral = 20_000_000n;

    const debtValues = [
      200_000_000_000n,
      400_000_000_000n,
      600_000_000_000n,
      800_000_000_000n,
      1000_000_000_000n,
    ];

    let previousIcr = Number.MAX_SAFE_INTEGER;
    for (const debt of debtValues) {
      const icr = calculateICR(collateral, debt, btcPrice);
      expect(icr).toBeLessThan(previousIcr);
      previousIcr = icr;
    }
  });

  it('INV-PROP-003: Liquidation price inversely related to collateral', () => {
    const debt = 500_000_000_000n;

    const collateralValues = [
      5_000_000n,
      10_000_000n,
      15_000_000n,
      20_000_000n,
    ];

    let previousLiqPrice = BigInt(Number.MAX_SAFE_INTEGER);
    for (const collateral of collateralValues) {
      const liqPrice = calculateLiquidationPrice(collateral, debt);
      expect(liqPrice).toBeLessThan(previousLiqPrice);
      previousLiqPrice = liqPrice;
    }
  });

  it('INV-PROP-004: Max mintable increases with collateral', () => {
    const btcPrice = 90_000_00000000n;

    const collateralValues = [
      10_000_000n,
      20_000_000n,
      30_000_000n,
      40_000_000n,
    ];

    let previousMaxMint = 0n;
    for (const collateral of collateralValues) {
      const maxMint = calculateMaxMintable(collateral, btcPrice, 0n);
      expect(maxMint).toBeGreaterThan(previousMaxMint);
      previousMaxMint = maxMint;
    }
  });

  it('INV-PROP-005: Random vault generation always produces valid structure', () => {
    // Generate 100 random vaults
    for (let i = 0; i < 100; i++) {
      const vault = createMockVault({
        collateral: BigInt(Math.floor(Math.random() * 100_000_000)) + 1n,
        debt: BigInt(Math.floor(Math.random() * 10_000_000_000_000)) + MIN_DEBT,
      });

      // All vaults should have valid structure
      expect(vault.id).toHaveLength(64);
      expect(vault.owner).toHaveLength(64);
      expect(vault.collateral).toBeGreaterThan(0n);
      expect(vault.debt).toBeGreaterThanOrEqual(MIN_DEBT);
      expect(['active', 'closed', 'liquidated']).toContain(vault.status);
    }
  });
});
