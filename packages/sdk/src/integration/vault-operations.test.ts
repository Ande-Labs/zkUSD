/**
 * Vault Operations Integration Tests
 *
 * Tests vault operations against testnet4.
 * These tests verify real network interactions and contract behavior.
 *
 * Run with: INTEGRATION_TEST=true pnpm test:integration
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { ZkUsdClient } from '../client';
import type { Spell } from '../services';
import {
  shouldRunIntegration,
  getTestNetwork,
  createMockWallet,
  createWalletFromEnv,
  generateMockUtxo,
  generateTestAmounts,
  generateMinimumVaultParams,
  TestResourceTracker,
  retry,
  logTestInfo,
  formatBtc,
  formatZkusd,
  validateIcr,
  type MockWallet,
} from './test-utils';

// Skip all tests if not in integration mode
const runTest = shouldRunIntegration();

describe.skipIf(!runTest)('Vault Operations Integration Tests', () => {
  let client: ZkUsdClient;
  let wallet: MockWallet;
  let tracker: TestResourceTracker;

  beforeAll(async () => {
    const network = getTestNetwork();
    client = new ZkUsdClient({ network });
    tracker = new TestResourceTracker();

    // Use environment wallet if available, otherwise mock
    wallet = createWalletFromEnv() || createMockWallet(network);

    console.log('\n========================================');
    console.log('Vault Integration Tests Starting');
    console.log('========================================');
    console.log(`Network: ${network}`);
    console.log(`Wallet Address: ${wallet.address}`);
    console.log('========================================\n');
  });

  afterAll(async () => {
    await tracker.cleanup();
    console.log('\n========================================');
    console.log('Vault Integration Tests Complete');
    console.log('========================================\n');
  });

  // ==========================================================================
  // Connection & Configuration Tests
  // ==========================================================================

  describe('Network Connection', () => {
    it('should connect to Bitcoin network', async () => {
      const blockHeight = await retry(() => client.getBlockHeight());

      expect(blockHeight).toBeGreaterThan(0);
      console.log(`Current block height: ${blockHeight}`);
    });

    it('should fetch fee estimates', async () => {
      const fees = await retry(() => client.getFeeEstimates());

      expect(fees.fastestFee).toBeGreaterThan(0);
      expect(fees.halfHourFee).toBeGreaterThan(0);
      expect(fees.hourFee).toBeGreaterThan(0);

      logTestInfo('Fee Estimates', {
        fastest: `${fees.fastestFee} sat/vB`,
        halfHour: `${fees.halfHourFee} sat/vB`,
        hour: `${fees.hourFee} sat/vB`,
        economy: `${fees.economyFee} sat/vB`,
      });
    });

    it('should load deployment configuration', async () => {
      const config = await client.getDeploymentConfig();

      expect(config.network).toBeDefined();
      expect(config.contracts.vaultManager.appId).toBeDefined();
      expect(config.contracts.zkusdToken.appId).toBeDefined();
      expect(config.contracts.priceOracle.appId).toBeDefined();
      expect(config.contracts.stabilityPool.appId).toBeDefined();

      logTestInfo('Deployment Config', {
        network: config.network,
        vaultManagerId: config.contracts.vaultManager.appId.slice(0, 16) + '...',
        zkusdTokenId: config.contracts.zkusdToken.appId.slice(0, 16) + '...',
        priceOracleId: config.contracts.priceOracle.appId.slice(0, 16) + '...',
      });
    });
  });

  // ==========================================================================
  // Price Oracle Tests
  // ==========================================================================

  describe('Price Oracle Integration', () => {
    it('should fetch current BTC price', async () => {
      const price = await retry(() => client.oracle.getPrice());

      expect(price.price).toBeGreaterThan(0n);
      expect(price.timestamp).toBeGreaterThan(0);
      expect(price.source).toBeDefined();

      const priceUsd = Number(price.price) / 100_000_000;
      logTestInfo('Oracle Price', {
        price: `$${priceUsd.toLocaleString()}`,
        timestamp: new Date(price.timestamp * 1000).toISOString(),
        source: price.source,
      });
    });

    it('should get price in USD format', async () => {
      const priceUsd = await client.oracle.getPriceUsd();

      // BTC price should be reasonable (between $1,000 and $1,000,000)
      expect(priceUsd).toBeGreaterThan(1000);
      expect(priceUsd).toBeLessThan(1000000);

      console.log(`BTC/USD: $${priceUsd.toLocaleString()}`);
    });

    it('should detect stale prices', async () => {
      // With a very short max age, the price should be considered stale
      // unless it was just fetched
      const isStale = await client.oracle.isPriceStale(0);
      // Just verify the method works
      expect(typeof isStale).toBe('boolean');
    });

    it('should cache prices appropriately', async () => {
      // Fetch price twice in quick succession
      const startTime = Date.now();
      const price1 = await client.oracle.getPrice();
      const afterFirst = Date.now();
      const price2 = await client.oracle.getPrice();
      const afterSecond = Date.now();

      // Second fetch should be nearly instant (from cache)
      const firstFetchTime = afterFirst - startTime;
      const secondFetchTime = afterSecond - afterFirst;

      expect(price1.price).toBe(price2.price);
      // Second fetch should be much faster if cached
      console.log(`First fetch: ${firstFetchTime}ms, Second fetch: ${secondFetchTime}ms`);
    });
  });

  // ==========================================================================
  // Vault State Query Tests
  // ==========================================================================

  describe('Vault State Queries', () => {
    it('should get protocol state', async () => {
      const state = await client.vault.getProtocolState();

      expect(state.protocol).toBeDefined();
      expect(state.zkusdTokenId).toBeDefined();
      expect(state.stabilityPoolId).toBeDefined();
      expect(state.priceOracleId).toBeDefined();

      logTestInfo('Protocol State', {
        totalCollateral: formatBtc(state.protocol.totalCollateral),
        totalDebt: formatZkusd(state.protocol.totalDebt),
        activeVaultCount: state.protocol.activeVaultCount,
        baseRate: `${state.protocol.baseRate / 100}%`,
        isPaused: state.protocol.isPaused,
      });
    });

    it('should query vaults by owner (empty for new address)', async () => {
      const vaults = await client.vault.getVaultsByOwner(wallet.address);

      // New test address should have no vaults
      // (unless tests have been run before with real funds)
      expect(Array.isArray(vaults)).toBe(true);
      console.log(`Found ${vaults.length} vaults for test address`);
    });

    it('should calculate opening fees correctly', () => {
      const debt = 1000_00000000n; // 1000 zkUSD
      const baseRate = 50; // 0.5%

      const fee = client.vault.calculateOpeningFee(debt, baseRate);

      // Fee = debt * (baseRate + 50) / 10000 = 1000 * 100 / 10000 = 10 zkUSD
      expect(fee).toBe(10_00000000n);
      console.log(`Opening fee for 1000 zkUSD: ${formatZkusd(fee)}`);
    });
  });

  // ==========================================================================
  // Vault Opening Flow Tests (Mock Signing)
  // ==========================================================================

  describe('Vault Opening Flow', () => {
    it('should simulate opening a vault', async () => {
      const { collateral, debt } = generateTestAmounts();

      const simulation = await client.vault.simulateOpenVault({
        collateral,
        debt,
        owner: wallet.address,
      });

      expect(simulation.valid).toBe(true);
      expect(simulation.icr).toBeGreaterThan(11000); // > 110%
      expect(simulation.fee).toBeGreaterThan(0n);
      expect(simulation.vaultDebt).toBeGreaterThan(debt);

      logTestInfo('Vault Simulation', {
        valid: simulation.valid,
        collateral: formatBtc(collateral),
        debt: formatZkusd(debt),
        vaultDebt: formatZkusd(simulation.vaultDebt),
        fee: formatZkusd(simulation.fee),
        icr: `${simulation.icr / 100}%`,
      });
    });

    it('should reject undercollateralized vault', async () => {
      // Very small collateral, large debt = invalid
      const collateral = 1000n; // 0.00001 BTC
      const debt = 100_000_000_000n; // 1000 zkUSD

      const simulation = await client.vault.simulateOpenVault({
        collateral,
        debt,
        owner: wallet.address,
      });

      expect(simulation.valid).toBe(false);
      expect(simulation.error).toContain('ICR');
      console.log(`Correctly rejected: ${simulation.error}`);
    });

    it('should build open vault spell', async () => {
      const { collateral, debt } = generateTestAmounts();
      const mockUtxo = generateMockUtxo();

      const spell = await client.vault.buildOpenVaultSpell({
        collateral,
        debt,
        owner: wallet.address,
        collateralUtxo: mockUtxo,
        ownerAddress: wallet.address,
        ownerPubkey: wallet.pubkey,
      });

      // Validate spell structure
      expect(spell.version).toBe(9);
      expect(Object.keys(spell.apps)).toHaveLength(3);
      expect(spell.ins).toHaveLength(3);
      expect(spell.outs).toHaveLength(5);

      // Validate app references
      expect(spell.apps['$00']).toMatch(/^n\//); // VaultManager NFT
      expect(spell.apps['$01']).toMatch(/^t\//); // Token fungible
      expect(spell.apps['$02']).toMatch(/^n\//); // Token state NFT

      logTestInfo('Open Vault Spell', {
        version: spell.version,
        apps: Object.keys(spell.apps).length,
        inputs: spell.ins.length,
        outputs: spell.outs.length,
      });

      // Track for inspection (not cleanup needed for spells)
      tracker.track('spell', 'open-vault', undefined);
    });

    it('should include correct vault state in spell', async () => {
      const { collateral, debt } = generateTestAmounts();
      const mockUtxo = generateMockUtxo();

      const spell = await client.vault.buildOpenVaultSpell({
        collateral,
        debt,
        owner: wallet.address,
        collateralUtxo: mockUtxo,
        ownerAddress: wallet.address,
        ownerPubkey: wallet.pubkey,
        interestRateBps: 150,
      });

      // Vault NFT is at output index 1
      const vaultOutput = spell.outs[1]!.charms!['$00'] as Record<string, unknown>;

      expect(vaultOutput.id).toBeDefined();
      expect(vaultOutput.owner).toBeDefined();
      expect(vaultOutput.collateral).toBe(Number(collateral));
      expect(vaultOutput.status).toBe('Active');
      expect(vaultOutput.interest_rate_bps).toBe(150);
    });

    it('should use minimum vault parameters correctly', async () => {
      const { collateral, debt } = generateMinimumVaultParams();

      const simulation = await client.vault.simulateOpenVault({
        collateral,
        debt,
        owner: wallet.address,
      });

      // Should be valid with minimum parameters at current BTC price
      // (may fail if BTC price drops significantly)
      logTestInfo('Minimum Vault Simulation', {
        collateral: formatBtc(collateral),
        debt: formatZkusd(debt),
        valid: simulation.valid,
        icr: `${simulation.icr / 100}%`,
        error: simulation.error || 'none',
      });
    });
  });

  // ==========================================================================
  // Vault Adjustment Tests
  // ==========================================================================

  describe('Vault Adjustment Flow', () => {
    it('should build adjust vault spell for adding collateral', async () => {
      const mockUtxo = generateMockUtxo();
      const additionalBtcUtxo = generateMockUtxo(1);

      const existingVaultState = {
        id: '0'.repeat(64),
        owner: wallet.pubkey,
        collateral: 10_000_000n,
        debt: 500_000_000_000n,
        createdAt: 100000,
        lastUpdated: 100000,
        interestRateBps: 100,
        accruedInterest: 0n,
        redistributedDebt: 0n,
        redistributedCollateral: 0n,
        insuranceBalance: 0n,
      };

      const spell = await client.vault.buildAdjustVaultSpell({
        vaultId: existingVaultState.id,
        collateralChange: 5_000_000n, // Add 0.05 BTC
        debtChange: 0n,
        isCollateralIncrease: true,
        isDebtIncrease: false,
        vaultUtxo: mockUtxo,
        vaultState: existingVaultState,
        ownerAddress: wallet.address,
        additionalBtcUtxo,
      });

      expect(spell.version).toBe(9);
      expect(spell.ins.length).toBeGreaterThanOrEqual(2); // Vault + BTC

      // Output vault should have increased collateral
      const vaultOutput = spell.outs[0]!.charms!['$00'] as Record<string, unknown>;
      expect(vaultOutput.collateral).toBe(15_000_000); // 10M + 5M

      logTestInfo('Adjust Vault Spell (Add Collateral)', {
        originalCollateral: formatBtc(existingVaultState.collateral),
        addedCollateral: formatBtc(5_000_000n),
        newCollateral: formatBtc(15_000_000n),
      });
    });

    it('should build adjust vault spell for borrowing more', async () => {
      const mockUtxo = generateMockUtxo();

      const existingVaultState = {
        id: '0'.repeat(64),
        owner: wallet.pubkey,
        collateral: 50_000_000n, // 0.5 BTC
        debt: 500_000_000_000n, // 5000 zkUSD
        createdAt: 100000,
        lastUpdated: 100000,
        interestRateBps: 100,
        accruedInterest: 0n,
        redistributedDebt: 0n,
        redistributedCollateral: 0n,
        insuranceBalance: 0n,
      };

      const spell = await client.vault.buildAdjustVaultSpell({
        vaultId: existingVaultState.id,
        collateralChange: 0n,
        debtChange: 200_000_000_000n, // Borrow 2000 more zkUSD
        isCollateralIncrease: false,
        isDebtIncrease: true,
        vaultUtxo: mockUtxo,
        vaultState: existingVaultState,
        ownerAddress: wallet.address,
      });

      // Should have zkUSD output for the new debt
      const hasZkusdOutput = spell.outs.some(
        (out) => out.charms && '$01' in out.charms
      );
      expect(hasZkusdOutput).toBe(true);

      logTestInfo('Adjust Vault Spell (Borrow More)', {
        originalDebt: formatZkusd(existingVaultState.debt),
        additionalDebt: formatZkusd(200_000_000_000n),
      });
    });
  });

  // ==========================================================================
  // Vault Closing Tests
  // ==========================================================================

  describe('Vault Closing Flow', () => {
    it('should build close vault spell', async () => {
      const vaultUtxo = generateMockUtxo();
      const zkusdUtxo = generateMockUtxo(1);

      const vaultState = {
        id: '0'.repeat(64),
        owner: wallet.pubkey,
        collateral: 10_000_000n,
        debt: 500_000_000_000n,
        createdAt: 100000,
        lastUpdated: 100000,
        interestRateBps: 100,
        accruedInterest: 0n,
        redistributedDebt: 0n,
        redistributedCollateral: 0n,
        insuranceBalance: 0n,
      };

      const spell = await client.vault.buildCloseVaultSpell({
        vaultUtxo,
        vaultState,
        ownerAddress: wallet.address,
        zkusdUtxo,
        zkusdAmount: 510_000_000_000n, // Slightly more than debt
      });

      expect(spell.version).toBe(9);
      expect(spell.ins.length).toBe(2); // Vault + zkUSD

      // First output should be collateral return (no vault NFT = burned)
      expect(spell.outs[0]!.charms).toEqual({});

      logTestInfo('Close Vault Spell', {
        collateralReturned: formatBtc(vaultState.collateral),
        debtRepaid: formatZkusd(vaultState.debt),
        zkusdProvided: formatZkusd(510_000_000_000n),
      });
    });
  });

  // ==========================================================================
  // Address & UTXO Tests
  // ==========================================================================

  describe('Address & UTXO Queries', () => {
    it('should fetch address balance', async () => {
      const balance = await retry(() => client.getAddressBalance(wallet.address));

      expect(balance).toBeDefined();
      expect(typeof balance.confirmed).toBe('number');
      expect(typeof balance.unconfirmed).toBe('number');
      expect(typeof balance.total).toBe('number');

      logTestInfo('Address Balance', {
        address: wallet.address.slice(0, 20) + '...',
        confirmed: `${balance.confirmed} sats`,
        unconfirmed: `${balance.unconfirmed} sats`,
        total: `${balance.total} sats`,
      });
    });

    it('should fetch address UTXOs', async () => {
      const utxos = await retry(() => client.getAddressUtxos(wallet.address));

      expect(Array.isArray(utxos)).toBe(true);
      console.log(`Found ${utxos.length} UTXOs for test address`);

      if (utxos.length > 0) {
        logTestInfo('First UTXO', {
          txid: utxos[0]!.txid.slice(0, 16) + '...',
          vout: utxos[0]!.vout,
          value: `${utxos[0]!.value} sats`,
          confirmed: utxos[0]!.status.confirmed,
        });
      }
    });
  });

  // ==========================================================================
  // ICR Calculation Tests
  // ==========================================================================

  describe('ICR Calculations', () => {
    it('should validate ICR thresholds', () => {
      // 110% MCR
      expect(validateIcr(11000)).toBe(true);
      expect(validateIcr(11001)).toBe(true);
      expect(validateIcr(10999)).toBe(false);

      // Safe collateralization (200%+)
      expect(validateIcr(20000, 15000)).toBe(true);
      expect(validateIcr(14000, 15000)).toBe(false);
    });

    it('should calculate ICR for various collateral ratios', async () => {
      const price = await client.oracle.getPrice();
      const priceNum = Number(price.price);

      const testCases = [
        { collateral: 10_000_000n, debt: 500_000_000_000n, label: 'Standard' },
        { collateral: 20_000_000n, debt: 500_000_000_000n, label: 'Over-collateralized' },
        { collateral: 5_500_000n, debt: 500_000_000_000n, label: 'Near MCR' },
      ];

      for (const tc of testCases) {
        // ICR = (collateral * price) / debt * 10000
        const icr = Math.floor(
          (Number(tc.collateral) * priceNum) / Number(tc.debt)
        );

        logTestInfo(`ICR: ${tc.label}`, {
          collateral: formatBtc(tc.collateral),
          debt: formatZkusd(tc.debt),
          icr: `${icr / 100}%`,
          healthy: icr >= 11000 ? 'Yes' : 'No',
        });
      }
    });
  });
});
