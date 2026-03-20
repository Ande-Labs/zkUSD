import { describe, expect, it } from 'vitest';
import {
  cn,
  formatBTC,
  formatZkUSD,
  formatUSD,
  formatPercent,
  truncateAddress,
  truncateTxId,
  btcToSats,
  satsToBtc,
  calculateICR,
  getHealthStatus,
  delay,
} from '../utils';

describe('cn (classnames)', () => {
  it('merges classes', () => {
    expect(cn('foo', 'bar')).toBe('foo bar');
  });

  it('handles conditional classes', () => {
    expect(cn('foo', false && 'bar', 'baz')).toBe('foo baz');
  });

  it('merges Tailwind classes correctly', () => {
    expect(cn('p-4', 'p-2')).toBe('p-2');
    expect(cn('text-red-500', 'text-blue-500')).toBe('text-blue-500');
  });

  it('handles undefined and null', () => {
    expect(cn('foo', undefined, null, 'bar')).toBe('foo bar');
  });
});

describe('formatBTC', () => {
  it('formats satoshis to BTC', () => {
    expect(formatBTC(100_000_000n)).toBe('1');
    expect(formatBTC(50_000_000n)).toBe('0.5');
  });

  it('handles number input', () => {
    expect(formatBTC(100_000_000)).toBe('1');
  });

  it('formats with specified decimals', () => {
    expect(formatBTC(12_345_678n, 4)).toBe('0.1235');
  });

  it('handles zero', () => {
    expect(formatBTC(0n)).toBe('0');
  });

  it('handles small amounts', () => {
    expect(formatBTC(1n)).toBe('0.00000001');
  });
});

describe('formatZkUSD', () => {
  it('formats raw zkUSD to display value', () => {
    expect(formatZkUSD(1_000_000_000n)).toBe('10.00');
    expect(formatZkUSD(500_000_000n)).toBe('5.00');
  });

  it('handles number input', () => {
    expect(formatZkUSD(1_000_000_000)).toBe('10.00');
  });

  it('formats with specified decimals', () => {
    expect(formatZkUSD(123_456_789n, 4)).toBe('1.2346');
  });

  it('handles zero', () => {
    expect(formatZkUSD(0n)).toBe('0.00');
  });
});

describe('formatUSD', () => {
  it('formats USD value', () => {
    expect(formatUSD(1234.56)).toBe('$1,234.56');
  });

  it('handles large numbers', () => {
    expect(formatUSD(70000)).toBe('$70,000.00');
  });

  it('formats with specified decimals', () => {
    expect(formatUSD(1234.5678, 4)).toBe('$1,234.5678');
  });

  it('handles zero', () => {
    expect(formatUSD(0)).toBe('$0.00');
  });
});

describe('formatPercent', () => {
  it('converts basis points to percentage', () => {
    expect(formatPercent(10000)).toBe('100.00%');
    expect(formatPercent(5000)).toBe('50.00%');
    expect(formatPercent(150)).toBe('1.50%');
  });

  it('handles zero', () => {
    expect(formatPercent(0)).toBe('0.00%');
  });
});

describe('truncateAddress', () => {
  it('truncates long address', () => {
    const address = 'tb1qabcdefghijklmnopqrstuvwxyz123456';
    expect(truncateAddress(address)).toBe('tb1qab...123456');
  });

  it('uses custom char count', () => {
    const address = 'tb1qabcdefghijklmnopqrstuvwxyz123456';
    expect(truncateAddress(address, 4)).toBe('tb1q...3456');
  });

  it('returns short address unchanged', () => {
    const address = 'tb1qtest';
    expect(truncateAddress(address)).toBe('tb1qtest');
  });
});

describe('truncateTxId', () => {
  it('truncates long txid', () => {
    const txid = 'abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890';
    expect(truncateTxId(txid)).toBe('abcdef12...34567890');
  });

  it('uses custom char count', () => {
    const txid = 'abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890';
    expect(truncateTxId(txid, 4)).toBe('abcd...7890');
  });
});

describe('btcToSats', () => {
  it('converts BTC to satoshis', () => {
    expect(btcToSats(1)).toBe(100_000_000n);
    expect(btcToSats(0.5)).toBe(50_000_000n);
    expect(btcToSats(0.00000001)).toBe(1n);
  });

  it('handles zero', () => {
    expect(btcToSats(0)).toBe(0n);
  });

  it('rounds fractional satoshis', () => {
    // Note: 0.000000015 * 100_000_000 = 1.4999... due to floating point
    // So it rounds down to 1, not up to 2
    expect(btcToSats(0.000000015)).toBe(1n);
    // Use a value that rounds correctly
    expect(btcToSats(0.000000016)).toBe(2n);
  });
});

describe('satsToBtc', () => {
  it('converts satoshis to BTC', () => {
    expect(satsToBtc(100_000_000n)).toBe(1);
    expect(satsToBtc(50_000_000n)).toBe(0.5);
    expect(satsToBtc(1n)).toBe(0.00000001);
  });

  it('handles zero', () => {
    expect(satsToBtc(0n)).toBe(0);
  });
});

describe('calculateICR', () => {
  it('calculates ICR in basis points', () => {
    // 0.01 BTC at $70,000 = $700 collateral
    // 500 zkUSD debt
    // ICR = 700/500 = 1.4 = 140% = 14000 bps
    const icr = calculateICR(1_000_000n, 50_000_000_000n, 70000);
    expect(icr).toBe(14000);
  });

  it('returns Infinity when debt is 0', () => {
    const icr = calculateICR(1_000_000n, 0n, 70000);
    expect(icr).toBe(Number.POSITIVE_INFINITY);
  });

  it('handles zero collateral', () => {
    const icr = calculateICR(0n, 1_000_000_000n, 70000);
    expect(icr).toBe(0);
  });

  it('calculates correctly with various values', () => {
    // 500,000 sats (0.005 BTC) at $70,000 = $350
    // 10 zkUSD (1_000_000_000 raw) = $10
    // ICR = 350/10 = 35 = 3500% = 350000 bps
    const icr = calculateICR(500_000n, 1_000_000_000n, 70000);
    expect(icr).toBe(350000);
  });
});

describe('getHealthStatus', () => {
  it('returns safe when ICR >= 150%', () => {
    expect(getHealthStatus(15000)).toBe('safe');
    expect(getHealthStatus(20000)).toBe('safe');
    expect(getHealthStatus(50000)).toBe('safe');
  });

  it('returns warning when ICR between 110% and 150%', () => {
    expect(getHealthStatus(11000)).toBe('warning');
    expect(getHealthStatus(12000)).toBe('warning');
    expect(getHealthStatus(14999)).toBe('warning');
  });

  it('returns danger when ICR < 110%', () => {
    expect(getHealthStatus(10999)).toBe('danger');
    expect(getHealthStatus(10000)).toBe('danger');
    expect(getHealthStatus(5000)).toBe('danger');
    expect(getHealthStatus(0)).toBe('danger');
  });
});

describe('delay', () => {
  it('resolves after specified time', async () => {
    const start = Date.now();
    await delay(50);
    const elapsed = Date.now() - start;
    expect(elapsed).toBeGreaterThanOrEqual(45); // Allow small margin
    expect(elapsed).toBeLessThan(100);
  });

  it('resolves with undefined', async () => {
    const result = await delay(1);
    expect(result).toBeUndefined();
  });
});
