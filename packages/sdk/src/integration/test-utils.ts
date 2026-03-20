/**
 * Integration Test Utilities
 *
 * Helper functions for running integration tests against testnet4.
 * Provides mock wallet utilities, test data generators, and cleanup functions.
 */

import type { Network, Vault, VaultStatus } from '@zkusd/types';

// ============================================================================
// Environment Checks
// ============================================================================

/**
 * Check if integration tests should run
 * Set INTEGRATION_TEST=true to enable
 */
export function shouldRunIntegration(): boolean {
  return process.env.INTEGRATION_TEST === 'true';
}

/**
 * Get test network from environment
 * Defaults to testnet4
 */
export function getTestNetwork(): Network {
  const network = process.env.TEST_NETWORK || 'testnet4';
  if (network !== 'testnet4' && network !== 'mainnet') {
    throw new Error(`Invalid TEST_NETWORK: ${network}. Use testnet4 or mainnet.`);
  }
  return network as Network;
}

/**
 * Skip test helper for non-integration mode
 */
export function skipIfNotIntegration(testFn: () => Promise<void>): () => Promise<void> {
  return async () => {
    if (!shouldRunIntegration()) {
      console.log('Skipping integration test (set INTEGRATION_TEST=true to run)');
      return;
    }
    await testFn();
  };
}

// ============================================================================
// Mock Wallet Utilities
// ============================================================================

export interface MockWallet {
  address: string;
  pubkey: string;
  network: Network;
}

/**
 * Create a mock wallet for testing
 * Uses deterministic test addresses (NOT for real funds)
 */
export function createMockWallet(network: Network = 'testnet4'): MockWallet {
  // Deterministic test pubkey (32 bytes hex)
  const testPubkey = '0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798';

  // Test addresses (these are derived from the test pubkey)
  const addresses: Record<Network, string> = {
    testnet4: 'tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx',
    mainnet: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4',
    signet: 'tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx',
    regtest: 'bcrt1qw508d6qejxtdg4y5r3zarvary0c5xw7kygt080',
  };

  return {
    address: addresses[network],
    pubkey: testPubkey,
    network,
  };
}

/**
 * Create a mock wallet with custom address from environment
 */
export function createWalletFromEnv(): MockWallet | null {
  const address = process.env.TEST_WALLET_ADDRESS;
  const pubkey = process.env.TEST_WALLET_PUBKEY;

  if (!address || !pubkey) {
    return null;
  }

  return {
    address,
    pubkey,
    network: getTestNetwork(),
  };
}

/**
 * Mock transaction signing function
 * Returns the input unchanged (no actual signing)
 */
export async function mockSignTransaction(txHex: string): Promise<string> {
  console.log('[MockWallet] Simulating transaction signing...');
  // In integration tests, we don't actually sign
  // This is just for testing the flow
  return txHex;
}

// ============================================================================
// Test Data Generators
// ============================================================================

/**
 * Generate a random hex string of specified length
 */
export function randomHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Generate a mock UTXO ID
 */
export function generateMockUtxo(vout: number = 0): string {
  const txid = randomHex(32);
  return `${txid}:${vout}`;
}

/**
 * Generate mock vault data
 */
export function generateMockVault(overrides: Partial<Vault> = {}): Vault {
  const id = overrides.id || randomHex(32);
  const now = Math.floor(Date.now() / 1000);

  return {
    id,
    owner: overrides.owner || randomHex(32),
    collateral: overrides.collateral ?? 10_000_000n, // 0.1 BTC
    debt: overrides.debt ?? 500_000_000_000n, // 5000 zkUSD
    status: overrides.status ?? 'active',
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now,
    lastUpdated: overrides.lastUpdated ?? now,
    interestRateBps: overrides.interestRateBps ?? 100,
    accruedInterest: overrides.accruedInterest ?? 0n,
    redistributedDebt: overrides.redistributedDebt ?? 0n,
    redistributedCollateral: overrides.redistributedCollateral ?? 0n,
    insuranceBalance: overrides.insuranceBalance ?? 0n,
  };
}

/**
 * Generate test collateral and debt amounts
 */
export function generateTestAmounts(): {
  collateral: bigint;
  debt: bigint;
  expectedIcr: number;
} {
  // 0.1 BTC collateral
  const collateral = 10_000_000n;
  // 5000 zkUSD debt (assuming ~$90,000 BTC price)
  // ICR = (collateral * price) / debt = (0.1 * 90000) / 5000 = 1.8 = 180%
  const debt = 500_000_000_000n;
  const expectedIcr = 18000; // 180% in basis points

  return { collateral, debt, expectedIcr };
}

/**
 * Generate minimum valid vault parameters
 */
export function generateMinimumVaultParams(): {
  collateral: bigint;
  debt: bigint;
} {
  // Minimum debt is 10 zkUSD (1_000_000_000 in 8 decimals)
  // At 110% MCR and $90,000 BTC: collateral = 10 * 1.1 / 90000 = 0.000122 BTC = 12,222 sats
  // Add margin for safety
  return {
    collateral: 20_000n, // ~0.0002 BTC
    debt: 1_000_000_000n, // 10 zkUSD (minimum)
  };
}

// ============================================================================
// Network Helpers
// ============================================================================

/**
 * Wait for a specified duration
 */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Retry a function with exponential backoff
 */
export async function retry<T>(
  fn: () => Promise<T>,
  options: {
    maxAttempts?: number;
    initialDelayMs?: number;
    maxDelayMs?: number;
    onRetry?: (attempt: number, error: Error) => void;
  } = {}
): Promise<T> {
  const {
    maxAttempts = 3,
    initialDelayMs = 1000,
    maxDelayMs = 10000,
    onRetry,
  } = options;

  let lastError: Error;
  let delay = initialDelayMs;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error as Error;

      if (attempt < maxAttempts) {
        if (onRetry) {
          onRetry(attempt, lastError);
        }
        await sleep(delay);
        delay = Math.min(delay * 2, maxDelayMs);
      }
    }
  }

  throw lastError!;
}

// ============================================================================
// Validation Helpers
// ============================================================================

/**
 * Validate a vault's ICR is within expected range
 */
export function validateIcr(icr: number, minIcr: number = 11000): boolean {
  // ICR must be at least 110% (11000 basis points)
  return icr >= minIcr;
}

/**
 * Validate vault state consistency
 */
export function validateVaultState(vault: Vault): string[] {
  const errors: string[] = [];

  if (!vault.id || vault.id.length !== 64) {
    errors.push('Invalid vault ID (expected 64 hex chars)');
  }

  if (!vault.owner || vault.owner.length < 32) {
    errors.push('Invalid owner address');
  }

  if (vault.collateral <= 0n) {
    errors.push('Collateral must be positive');
  }

  if (vault.debt <= 0n) {
    errors.push('Debt must be positive');
  }

  if (!['active', 'closed', 'liquidated'].includes(vault.status)) {
    errors.push(`Invalid vault status: ${vault.status}`);
  }

  return errors;
}

// ============================================================================
// Cleanup Functions
// ============================================================================

/**
 * Test resource tracker for cleanup
 */
export class TestResourceTracker {
  private resources: Array<{
    type: string;
    id: string;
    cleanup?: () => Promise<void>;
  }> = [];

  track(type: string, id: string, cleanup?: () => Promise<void>): void {
    this.resources.push({ type, id, cleanup });
  }

  async cleanup(): Promise<void> {
    console.log(`[TestResourceTracker] Cleaning up ${this.resources.length} resources...`);

    for (const resource of this.resources.reverse()) {
      try {
        if (resource.cleanup) {
          await resource.cleanup();
        }
        console.log(`[TestResourceTracker] Cleaned up ${resource.type}: ${resource.id}`);
      } catch (error) {
        console.warn(
          `[TestResourceTracker] Failed to cleanup ${resource.type}: ${resource.id}`,
          error
        );
      }
    }

    this.resources = [];
  }

  getResources(): ReadonlyArray<{ type: string; id: string }> {
    return this.resources;
  }
}

// ============================================================================
// Console Logging Helpers
// ============================================================================

/**
 * Format bigint for display (with decimals)
 */
export function formatAmount(amount: bigint, decimals: number = 8): string {
  const str = amount.toString().padStart(decimals + 1, '0');
  const intPart = str.slice(0, -decimals) || '0';
  const decPart = str.slice(-decimals);
  return `${intPart}.${decPart}`;
}

/**
 * Format satoshis as BTC
 */
export function formatBtc(sats: bigint): string {
  return formatAmount(sats, 8) + ' BTC';
}

/**
 * Format zkUSD amount
 */
export function formatZkusd(amount: bigint): string {
  return formatAmount(amount, 8) + ' zkUSD';
}

/**
 * Log test info with consistent formatting
 */
export function logTestInfo(label: string, data: Record<string, unknown>): void {
  console.log(`\n[TEST] ${label}`);
  for (const [key, value] of Object.entries(data)) {
    if (typeof value === 'bigint') {
      console.log(`  ${key}: ${value.toString()}`);
    } else if (typeof value === 'object') {
      console.log(`  ${key}: ${JSON.stringify(value, null, 2)}`);
    } else {
      console.log(`  ${key}: ${value}`);
    }
  }
}
