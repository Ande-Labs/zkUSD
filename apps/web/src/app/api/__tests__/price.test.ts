import { describe, expect, it, vi, beforeEach } from 'vitest';
import { GET } from '../price/route';

// Mock fetch globally
const mockFetch = vi.fn();
global.fetch = mockFetch;

describe('GET /api/price', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns price from CoinGecko when available', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ bitcoin: { usd: 70000 } }),
    });

    const response = await GET();
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.price).toBe(70000);
    expect(data.source).toBe('coingecko');
    expect(data.timestamp).toBeDefined();
  });

  it('falls back to Coinbase when CoinGecko fails', async () => {
    mockFetch
      .mockResolvedValueOnce({ ok: false }) // CoinGecko fails
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ data: { amount: '71234.56' } }),
      });

    const response = await GET();
    const data = await response.json();

    expect(data.price).toBe(71234.56);
    expect(data.source).toBe('coinbase');
  });

  it('falls back to Kraken when CoinGecko and Coinbase fail', async () => {
    mockFetch
      .mockResolvedValueOnce({ ok: false }) // CoinGecko
      .mockResolvedValueOnce({ ok: false }) // Coinbase
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ result: { XXBTZUSD: { c: ['72000.00'] } } }),
      });

    const response = await GET();
    const data = await response.json();

    expect(data.price).toBe(72000);
    expect(data.source).toBe('kraken');
  });

  it('falls back to Binance as last resort', async () => {
    mockFetch
      .mockResolvedValueOnce({ ok: false }) // CoinGecko
      .mockResolvedValueOnce({ ok: false }) // Coinbase
      .mockResolvedValueOnce({ ok: false }) // Kraken
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ price: '73000.00' }),
      });

    const response = await GET();
    const data = await response.json();

    expect(data.price).toBe(73000);
    expect(data.source).toBe('binance');
  });

  it('returns 503 when all sources fail', async () => {
    mockFetch.mockResolvedValue({ ok: false });

    const response = await GET();
    const data = await response.json();

    expect(response.status).toBe(503);
    expect(data.error).toContain('Unable to fetch');
  });

  it('handles CoinGecko returning invalid data', async () => {
    mockFetch
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ bitcoin: {} }), // Missing usd field
      })
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ data: { amount: '70000' } }),
      });

    const response = await GET();
    const data = await response.json();

    // Should fall back to Coinbase
    expect(data.source).toBe('coinbase');
  });

  it('handles fetch timeout/error gracefully', async () => {
    mockFetch
      .mockRejectedValueOnce(new Error('Network timeout')) // CoinGecko
      .mockRejectedValueOnce(new Error('Network error')) // Coinbase
      .mockRejectedValueOnce(new Error('Connection refused')) // Kraken
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ price: '69000' }),
      });

    const response = await GET();
    const data = await response.json();

    expect(data.price).toBe(69000);
    expect(data.source).toBe('binance');
  });

  it('rejects negative prices', async () => {
    mockFetch
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ bitcoin: { usd: -100 } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ data: { amount: '70000' } }),
      });

    const response = await GET();
    const data = await response.json();

    // Should skip invalid CoinGecko price
    expect(data.source).toBe('coinbase');
  });

  it('rejects zero prices', async () => {
    mockFetch
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ bitcoin: { usd: 0 } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ data: { amount: '70000' } }),
      });

    const response = await GET();
    const data = await response.json();

    expect(data.source).toBe('coinbase');
  });

  it('includes timestamp in response', async () => {
    const beforeTime = Date.now();

    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ bitcoin: { usd: 70000 } }),
    });

    const response = await GET();
    const data = await response.json();

    expect(data.timestamp).toBeGreaterThanOrEqual(beforeTime);
    expect(data.timestamp).toBeLessThanOrEqual(Date.now());
  });

  it('handles malformed JSON gracefully', async () => {
    mockFetch
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.reject(new Error('Invalid JSON')),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ data: { amount: '70000' } }),
      });

    const response = await GET();
    const data = await response.json();

    expect(data.source).toBe('coinbase');
  });
});
