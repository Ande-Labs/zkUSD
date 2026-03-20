import { describe, expect, it, vi, beforeEach } from 'vitest';
import { GET } from '../health/route';

// Mock fetch globally
const mockFetch = vi.fn();
global.fetch = mockFetch;

describe('GET /api/health', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns healthy status when all checks pass', async () => {
    mockFetch
      .mockResolvedValueOnce({
        ok: true,
        text: () => Promise.resolve('126000'),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
      })
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ bitcoin: { usd: 70000 } }),
      });

    const response = await GET();
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.status).toBe('healthy');
    expect(data.checks).toHaveLength(3);
    expect(data.checks.every((c: { status: string }) => c.status === 'pass')).toBe(true);
  });

  it('returns degraded status when price API fails', async () => {
    mockFetch
      .mockResolvedValueOnce({
        ok: true,
        text: () => Promise.resolve('126000'),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 429,
      });

    const response = await GET();
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.status).toBe('degraded');
  });

  it('returns unhealthy status when Bitcoin API fails', async () => {
    mockFetch
      .mockRejectedValueOnce(new Error('Connection timeout'))
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
      })
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ bitcoin: { usd: 70000 } }),
      });

    const response = await GET();
    const data = await response.json();

    expect(response.status).toBe(503);
    expect(data.status).toBe('unhealthy');
  });

  it('includes timestamp in response', async () => {
    const beforeTime = Date.now();

    mockFetch.mockResolvedValue({
      ok: true,
      text: () => Promise.resolve('126000'),
      json: () => Promise.resolve({ bitcoin: { usd: 70000 } }),
    });

    const response = await GET();
    const data = await response.json();

    expect(data.timestamp).toBeGreaterThanOrEqual(beforeTime);
    expect(data.timestamp).toBeLessThanOrEqual(Date.now());
  });

  it('includes version in response', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      text: () => Promise.resolve('126000'),
      json: () => Promise.resolve({ bitcoin: { usd: 70000 } }),
    });

    const response = await GET();
    const data = await response.json();

    expect(data.version).toBeDefined();
    expect(typeof data.version).toBe('string');
  });

  it('includes response times for each check', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      text: () => Promise.resolve('126000'),
      json: () => Promise.resolve({ bitcoin: { usd: 70000 } }),
    });

    const response = await GET();
    const data = await response.json();

    for (const check of data.checks) {
      expect(check.responseTime).toBeDefined();
      expect(typeof check.responseTime).toBe('number');
      expect(check.responseTime).toBeGreaterThanOrEqual(0);
    }
  });

  it('includes block height in bitcoin API message', async () => {
    mockFetch
      .mockResolvedValueOnce({
        ok: true,
        text: () => Promise.resolve('127500'),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
      })
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ bitcoin: { usd: 70000 } }),
      });

    const response = await GET();
    const data = await response.json();

    const bitcoinCheck = data.checks.find((c: { name: string }) => c.name === 'bitcoin_api');
    expect(bitcoinCheck.message).toContain('127500');
  });

  it('includes BTC price in price API message', async () => {
    mockFetch
      .mockResolvedValueOnce({
        ok: true,
        text: () => Promise.resolve('126000'),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
      })
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ bitcoin: { usd: 71234 } }),
      });

    const response = await GET();
    const data = await response.json();

    const priceCheck = data.checks.find((c: { name: string }) => c.name === 'price_api');
    expect(priceCheck.message).toContain('71,234');
  });

  it('handles Charms prover 405 response as pass', async () => {
    mockFetch
      .mockResolvedValueOnce({
        ok: true,
        text: () => Promise.resolve('126000'),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 405, // Method not allowed (but service is up)
      })
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ bitcoin: { usd: 70000 } }),
      });

    const response = await GET();
    const data = await response.json();

    const proverCheck = data.checks.find((c: { name: string }) => c.name === 'charms_prover');
    expect(proverCheck.status).toBe('pass');
  });
});
