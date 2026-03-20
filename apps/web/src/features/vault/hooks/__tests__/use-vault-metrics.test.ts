import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { useVaultMetrics } from '../use-vault-metrics';

// Mock price hook
vi.mock('@/hooks/use-price', () => ({
  usePrice: () => ({
    data: { price: 70000, source: 'mock', timestamp: Date.now() },
    isLoading: false,
  }),
}));

// Mock protocol constants
vi.mock('@/lib/constants', () => ({
  PROTOCOL: {
    MCR: 11000, // 110%
    CCR: 15000, // 150%
    MIN_DEBT: 1_000_000_000n, // 10 zkUSD
    GAS_COMPENSATION: 200_000_000n,
    DECIMALS: 8,
    LIQUIDATION_BONUS_BPS: 50,
    REDEMPTION_FEE_FLOOR_BPS: 50,
  },
}));

describe('useVaultMetrics', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('ICR calculation', () => {
    it('returns 0 ICR when collateral is 0', () => {
      const { result } = renderHook(() => useVaultMetrics(0n, 1_000_000_000n));

      expect(result.current.icr).toBe(0);
      expect(result.current.icrDisplay).toBe('--');
    });

    it('returns 0 ICR when debt is 0', () => {
      const { result } = renderHook(() => useVaultMetrics(500_000n, 0n));

      expect(result.current.icr).toBe(0);
    });

    it('calculates correct ICR', () => {
      // 500,000 sats (0.005 BTC) at $70,000 = $350
      // 10 zkUSD debt + 1% fee = 10.1 zkUSD (~$10.1)
      // ICR = 350 / 10.1 * 10000 ≈ 346535 bps (~3465%)
      const { result } = renderHook(() => useVaultMetrics(500_000n, 1_000_000_000n));

      // ICR should be around 3400% range (accounting for 1% fee)
      // 346535 bps = 3465.35%
      expect(result.current.icr).toBeGreaterThan(300000);
      expect(result.current.icr).toBeLessThan(400000);
    });

    it('formats ICR display correctly', () => {
      const { result } = renderHook(() => useVaultMetrics(1_000_000n, 1_000_000_000n));

      // Should display as percentage
      expect(result.current.icrDisplay).toMatch(/^\d+\.\d%$/);
    });
  });

  describe('health status', () => {
    it('returns safe status when ICR >= 150%', () => {
      // High collateral relative to debt
      const { result } = renderHook(() => useVaultMetrics(1_000_000n, 500_000_000n));

      expect(result.current.healthStatus).toBe('safe');
    });

    it('returns warning status when ICR between 110% and 150%', () => {
      // Need to calculate collateral/debt for ICR ~130%
      // At $70k BTC, for 100 zkUSD debt (10B raw), need 130% = $130 collateral
      // $130 / $70000 = 0.00186 BTC = 186,000 sats
      // But we have 1% fee so debt becomes 101 zkUSD
      // Let's test with values that give ~130% ICR
      const { result } = renderHook(() => useVaultMetrics(200_000n, 10_000_000_000n));

      // This should give around 140% ICR (between CCR and MCR)
      expect(result.current.healthStatus).toBe('warning');
    });

    it('returns danger status when ICR < 110%', () => {
      // Very low collateral relative to debt
      const { result } = renderHook(() => useVaultMetrics(100_000n, 10_000_000_000n));

      expect(result.current.healthStatus).toBe('danger');
    });
  });

  describe('liquidation price', () => {
    it('returns 0 when collateral or debt is 0', () => {
      const { result } = renderHook(() => useVaultMetrics(0n, 1_000_000_000n));

      expect(result.current.liquidationPrice).toBe(0);
    });

    it('calculates liquidation price', () => {
      // When BTC falls to liquidation price, ICR becomes 110%
      const { result } = renderHook(() => useVaultMetrics(500_000n, 1_000_000_000n));

      expect(result.current.liquidationPrice).toBeGreaterThan(0);
      expect(result.current.liquidationPrice).toBeLessThan(70000); // Must be below current price
    });
  });

  describe('max debt', () => {
    it('returns 0 when collateral is 0', () => {
      const { result } = renderHook(() => useVaultMetrics(0n, 0n));

      expect(result.current.maxDebt).toBe(0n);
    });

    it('calculates max debt at MCR', () => {
      // 1,000,000 sats = 0.01 BTC at $70,000 = $700
      // Max debt at 110% MCR = $700 / 1.1 ≈ $636
      const { result } = renderHook(() => useVaultMetrics(1_000_000n, 0n));

      // Max debt should be around 636 zkUSD (63,600,000,000 raw units)
      expect(result.current.maxDebt).toBeGreaterThan(60_000_000_000n);
      expect(result.current.maxDebt).toBeLessThan(70_000_000_000n);
    });
  });

  describe('max withdrawable', () => {
    it('returns full collateral when debt is 0', () => {
      const collateral = 1_000_000n;
      const { result } = renderHook(() => useVaultMetrics(collateral, 0n));

      expect(result.current.maxWithdrawable).toBe(collateral);
    });

    it('returns 0 when at minimum collateralization', () => {
      // Very high debt relative to collateral
      const { result } = renderHook(() => useVaultMetrics(100_000n, 10_000_000_000n));

      expect(result.current.maxWithdrawable).toBe(0n);
    });

    it('returns positive value when over-collateralized', () => {
      // High collateral, low debt
      const { result } = renderHook(() => useVaultMetrics(2_000_000n, 1_000_000_000n));

      expect(result.current.maxWithdrawable).toBeGreaterThan(0n);
    });
  });

  describe('fee calculation', () => {
    it('returns 0 fee when debt is 0', () => {
      const { result } = renderHook(() => useVaultMetrics(1_000_000n, 0n));

      expect(result.current.fee).toBe(0n);
    });

    it('calculates 1% fee on debt', () => {
      // 10 zkUSD = 1_000_000_000 raw units
      // 1% fee = 10_000_000 raw units
      const { result } = renderHook(() => useVaultMetrics(1_000_000n, 1_000_000_000n));

      // Fee should be around 10,000,000 raw units (1%)
      expect(result.current.fee).toBeGreaterThan(0n);
      expect(result.current.fee).toBeLessThanOrEqual(result.current.totalDebt);
    });
  });

  describe('validation', () => {
    it('returns invalid when collateral is 0 and debt > 0', () => {
      const { result } = renderHook(() => useVaultMetrics(0n, 1_000_000_000n));

      expect(result.current.isValid).toBe(false);
    });

    it('returns invalid when debt is below minimum', () => {
      // Minimum debt is 10 zkUSD = 1_000_000_000 raw units
      const { result } = renderHook(() => useVaultMetrics(1_000_000n, 500_000_000n));

      expect(result.current.isValid).toBe(false);
      expect(result.current.validationError).toContain('Minimum debt');
    });

    it('returns invalid when collateral > 0 but debt is 0', () => {
      const { result } = renderHook(() => useVaultMetrics(1_000_000n, 0n));

      expect(result.current.isValid).toBe(false);
      expect(result.current.validationError).toContain('Enter debt');
    });

    it('returns invalid when ICR below MCR', () => {
      // Very low collateral relative to debt
      const { result } = renderHook(() => useVaultMetrics(100_000n, 10_000_000_000n));

      expect(result.current.isValid).toBe(false);
      expect(result.current.validationError).toContain('ICR must be');
    });

    it('returns valid when properly collateralized and above minimum debt', () => {
      // Good collateral and debt above minimum
      const { result } = renderHook(() => useVaultMetrics(1_000_000n, 1_000_000_000n));

      expect(result.current.isValid).toBe(true);
      expect(result.current.validationError).toBeNull();
    });
  });

  describe('loading state', () => {
    it('returns isLoading from price hook', () => {
      // The mock always returns isLoading: false
      const { result } = renderHook(() => useVaultMetrics(1_000_000n, 1_000_000_000n));

      expect(result.current.isLoading).toBe(false);
    });
  });
});
