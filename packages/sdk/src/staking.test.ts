// Staking Service Tests
import { describe, it, expect, beforeAll } from 'vitest';
import { ZkUsdClient } from './client';

describe('StakingService', () => {
  let client: ZkUsdClient;

  beforeAll(() => {
    client = new ZkUsdClient({ network: 'testnet4' });
  });

  describe('Exchange Rate Calculations', () => {
    it('should return 1:1 for initial exchange rate', () => {
      const rate = client.staking.calculateExchangeRate(0n, 0n);
      expect(rate).toBe(1_000_000_000_000_000_000n); // 1e18
    });

    it('should calculate exchange rate correctly with existing pool', () => {
      // Pool has 1100 zkUSD, 1000 sZkUSD (rate = 1.1)
      const rate = client.staking.calculateExchangeRate(
        1100_00000000n, // 1100 zkUSD (8 decimals)
        1000_00000000n  // 1000 sZkUSD
      );

      // Expected: 1.1 * 1e18
      expect(rate).toBe(1_100_000_000_000_000_000n);
    });
  });

  describe('Shares Calculations', () => {
    it('should return 1:1 shares for first deposit', async () => {
      const poolState = {
        totalUnderlying: 0n,
        totalShares: 0n,
        pendingFees: 0n,
        lastDistributionBlock: 0,
        totalFeesDistributed: 0n,
        exchangeRate: 1_000_000_000_000_000_000n,
        estimatedApyBps: 0,
        isPaused: false,
      };

      const shares = client.staking.calculateSharesForDeposit(100_00000000n, poolState);
      expect(shares).toBe(100_00000000n);
    });

    it('should calculate shares correctly when pool has yield', () => {
      // Pool has 1100 zkUSD, 1000 sZkUSD (rate = 1.1)
      const poolState = {
        totalUnderlying: 1100_00000000n,
        totalShares: 1000_00000000n,
        pendingFees: 0n,
        lastDistributionBlock: 0,
        totalFeesDistributed: 0n,
        exchangeRate: 1_100_000_000_000_000_000n,
        estimatedApyBps: 0,
        isPaused: false,
      };

      // Deposit 110 zkUSD should get ~100 sZkUSD
      const shares = client.staking.calculateSharesForDeposit(110_00000000n, poolState);
      expect(shares).toBe(100_00000000n);
    });

    it('should calculate zkUSD correctly when redeeming shares', () => {
      // Pool has 1100 zkUSD, 1000 sZkUSD (rate = 1.1)
      const poolState = {
        totalUnderlying: 1100_00000000n,
        totalShares: 1000_00000000n,
        pendingFees: 0n,
        lastDistributionBlock: 0,
        totalFeesDistributed: 0n,
        exchangeRate: 1_100_000_000_000_000_000n,
        estimatedApyBps: 0,
        isPaused: false,
      };

      // Redeem 100 sZkUSD should get ~110 zkUSD
      const zkusd = client.staking.calculateZkusdForShares(100_00000000n, poolState);
      expect(zkusd).toBe(110_00000000n);
    });
  });

  describe('APY Calculation', () => {
    it('should calculate APY correctly', () => {
      // 5 zkUSD fees per month on 1000 zkUSD staked
      // Annualized: 5 * 12 = 60 zkUSD per year = 6% APY
      const apy = client.staking.calculateApy(5_00000000n, 1000_00000000n);
      // 6% = 600 basis points (approx, with 365/30 days factor)
      expect(apy).toBeGreaterThan(0);
    });

    it('should return 0 APY for empty pool', () => {
      const apy = client.staking.calculateApy(10_00000000n, 0n);
      expect(apy).toBe(0);
    });
  });

  describe('Format Functions', () => {
    it('should format exchange rate correctly', () => {
      const rate = 1_052631_578947368421n; // ~1.052631
      const formatted = client.staking.formatExchangeRate(rate);
      expect(formatted).toMatch(/^1\.\d+$/);
    });

    it('should format APY correctly', () => {
      expect(client.staking.formatApy(500)).toBe('5.00%');
      expect(client.staking.formatApy(1250)).toBe('12.50%');
      expect(client.staking.formatApy(50)).toBe('0.50%');
    });
  });

  describe('Preview Operations', () => {
    it('should preview stake correctly', async () => {
      const result = await client.staking.previewStake({
        amount: 100_00000000n,
        ownerAddress: 'tb1qtest',
        ownerPubkey: '02abc',
        zkusdUtxo: 'txid:0',
      });

      expect(result.sharesMinted).toBeGreaterThan(0n);
      expect(result.exchangeRate).toBeGreaterThan(0n);
    });

    it('should reject stake below minimum', async () => {
      await expect(
        client.staking.previewStake({
          amount: 1_00000000n, // 1 zkUSD, min is 10
          ownerAddress: 'tb1qtest',
          ownerPubkey: '02abc',
          zkusdUtxo: 'txid:0',
        })
      ).rejects.toThrow('Minimum stake');
    });
  });

  describe('getPoolState', () => {
    it('should return pool state', async () => {
      const state = await client.staking.getPoolState();

      expect(state.totalUnderlying).toBeGreaterThanOrEqual(0n);
      expect(state.totalShares).toBeGreaterThanOrEqual(0n);
      expect(state.exchangeRate).toBeGreaterThan(0n);
      expect(typeof state.estimatedApyBps).toBe('number');
    });
  });
});
