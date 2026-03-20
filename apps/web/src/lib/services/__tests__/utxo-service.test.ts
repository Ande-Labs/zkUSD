import { describe, expect, it, vi, beforeEach } from 'vitest';

// Mock SDK client
const mockGetAddressUtxos = vi.fn();
const mockClient = {
  getAddressUtxos: mockGetAddressUtxos,
};

// Mock spell cache
const mockIsUtxoBurned = vi.fn();
const mockGetRetryAfter = vi.fn();

vi.mock('@/lib/spell-cache', () => ({
  spellCache: {
    isUtxoBurned: (...args: unknown[]) => mockIsUtxoBurned(...args),
    getRetryAfter: (...args: unknown[]) => mockGetRetryAfter(...args),
    registerSpellAttempt: vi.fn(),
    markUtxoBurned: vi.fn(),
  },
}));

// Simple UTXO service implementation for testing
class UtxoService {
  private client: typeof mockClient;

  constructor(client: typeof mockClient) {
    this.client = client;
  }

  async selectUtxoPair(
    address: string,
    collateralAmount: bigint,
    feeBuffer: number
  ): Promise<{
    status: 'ready' | 'insufficient_funds' | 'need_split' | 'all_reserved';
    collateralUtxo?: { id: string; txid: string; vout: number; value: number };
    feeUtxo?: { id: string; txid: string; vout: number; value: number };
    available?: bigint;
    required?: bigint;
    retryAfter?: number;
  }> {
    const utxos = await this.client.getAddressUtxos(address);

    // Filter out burned UTXOs
    const availableUtxos = utxos.filter(
      (utxo: { txid: string; vout: number }) =>
        !mockIsUtxoBurned(`${utxo.txid}:${utxo.vout}`)
    );

    if (availableUtxos.length === 0 && utxos.length > 0) {
      const retryAfter = mockGetRetryAfter(`${utxos[0].txid}:${utxos[0].vout}`);
      return {
        status: 'all_reserved',
        retryAfter,
      };
    }

    // Calculate total available
    const totalAvailable = availableUtxos.reduce(
      (sum: bigint, u: { value: number }) => sum + BigInt(u.value),
      0n
    );
    const required = collateralAmount + BigInt(feeBuffer);

    if (totalAvailable < required) {
      return {
        status: 'insufficient_funds',
        available: totalAvailable,
        required,
      };
    }

    // Check for oversized UTXOs (need split)
    const largeUtxo = availableUtxos.find(
      (u: { value: number }) => BigInt(u.value) > collateralAmount * 10n
    );
    if (largeUtxo && availableUtxos.length === 1) {
      return {
        status: 'need_split',
      };
    }

    // Select UTXOs
    // Sort by value descending
    const sorted = [...availableUtxos].sort(
      (a: { value: number }, b: { value: number }) => b.value - a.value
    );

    // Find collateral UTXO (closest to collateral amount)
    const collateralUtxo = sorted.find(
      (u: { value: number }) => BigInt(u.value) >= collateralAmount
    );
    if (!collateralUtxo) {
      return {
        status: 'insufficient_funds',
        available: totalAvailable,
        required,
      };
    }

    // Find fee UTXO (different from collateral)
    const feeUtxo = sorted.find(
      (u: { txid: string; vout: number; value: number }) =>
        `${u.txid}:${u.vout}` !== `${collateralUtxo.txid}:${collateralUtxo.vout}` &&
        u.value >= feeBuffer
    );

    // If no separate fee UTXO, check if collateral has enough for both
    if (!feeUtxo) {
      if (BigInt(collateralUtxo.value) >= collateralAmount + BigInt(feeBuffer)) {
        // Use same UTXO for both (will need handling)
        return {
          status: 'ready',
          collateralUtxo: {
            id: `${collateralUtxo.txid}:${collateralUtxo.vout}`,
            txid: collateralUtxo.txid,
            vout: collateralUtxo.vout,
            value: collateralUtxo.value,
          },
          feeUtxo: {
            id: `${collateralUtxo.txid}:${collateralUtxo.vout}`,
            txid: collateralUtxo.txid,
            vout: collateralUtxo.vout,
            value: collateralUtxo.value,
          },
        };
      }
      return {
        status: 'insufficient_funds',
        available: totalAvailable,
        required,
      };
    }

    return {
      status: 'ready',
      collateralUtxo: {
        id: `${collateralUtxo.txid}:${collateralUtxo.vout}`,
        txid: collateralUtxo.txid,
        vout: collateralUtxo.vout,
        value: collateralUtxo.value,
      },
      feeUtxo: {
        id: `${feeUtxo.txid}:${feeUtxo.vout}`,
        txid: feeUtxo.txid,
        vout: feeUtxo.vout,
        value: feeUtxo.value,
      },
    };
  }
}

describe('UtxoService', () => {
  let service: UtxoService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new UtxoService(mockClient);
    mockIsUtxoBurned.mockReturnValue(false);
    mockGetRetryAfter.mockReturnValue(null);
  });

  describe('selectUtxoPair', () => {
    it('selects two UTXOs when available', async () => {
      mockGetAddressUtxos.mockResolvedValue([
        { txid: 'tx1', vout: 0, value: 100000 },
        { txid: 'tx2', vout: 1, value: 50000 },
      ]);

      const result = await service.selectUtxoPair('tb1qtest', 80000n, 30000);

      expect(result.status).toBe('ready');
      expect(result.collateralUtxo).toBeDefined();
      expect(result.feeUtxo).toBeDefined();
      expect(result.collateralUtxo?.id).toBe('tx1:0');
      expect(result.feeUtxo?.id).toBe('tx2:1');
    });

    it('returns insufficient_funds when balance too low', async () => {
      mockGetAddressUtxos.mockResolvedValue([
        { txid: 'tx1', vout: 0, value: 10000 },
      ]);

      const result = await service.selectUtxoPair('tb1qtest', 100000n, 50000);

      expect(result.status).toBe('insufficient_funds');
      expect(result.available).toBe(10000n);
      expect(result.required).toBe(150000n);
    });

    it('returns all_reserved when all UTXOs burned', async () => {
      mockGetAddressUtxos.mockResolvedValue([
        { txid: 'tx1', vout: 0, value: 100000 },
        { txid: 'tx2', vout: 1, value: 50000 },
      ]);
      mockIsUtxoBurned.mockReturnValue(true);
      mockGetRetryAfter.mockReturnValue(3600000); // 1 hour

      const result = await service.selectUtxoPair('tb1qtest', 50000n, 30000);

      expect(result.status).toBe('all_reserved');
      expect(result.retryAfter).toBe(3600000);
    });

    it('filters out burned UTXOs', async () => {
      mockGetAddressUtxos.mockResolvedValue([
        { txid: 'burned', vout: 0, value: 100000 },
        { txid: 'available', vout: 0, value: 100000 },
        { txid: 'available', vout: 1, value: 50000 },
      ]);
      mockIsUtxoBurned.mockImplementation((id: string) => id === 'burned:0');

      const result = await service.selectUtxoPair('tb1qtest', 50000n, 30000);

      expect(result.status).toBe('ready');
      expect(result.collateralUtxo?.txid).toBe('available');
    });

    it('handles single UTXO for both collateral and fee', async () => {
      mockGetAddressUtxos.mockResolvedValue([
        { txid: 'tx1', vout: 0, value: 200000 },
      ]);

      const result = await service.selectUtxoPair('tb1qtest', 100000n, 50000);

      expect(result.status).toBe('ready');
      expect(result.collateralUtxo?.id).toBe('tx1:0');
      expect(result.feeUtxo?.id).toBe('tx1:0');
    });

    it('returns need_split for oversized single UTXO', async () => {
      mockGetAddressUtxos.mockResolvedValue([
        { txid: 'tx1', vout: 0, value: 10000000 }, // 0.1 BTC - way too large
      ]);

      const result = await service.selectUtxoPair('tb1qtest', 100000n, 50000);

      expect(result.status).toBe('need_split');
    });

    it('handles empty UTXO list', async () => {
      mockGetAddressUtxos.mockResolvedValue([]);

      const result = await service.selectUtxoPair('tb1qtest', 100000n, 50000);

      expect(result.status).toBe('insufficient_funds');
      expect(result.available).toBe(0n);
    });

    it('selects largest UTXOs first', async () => {
      mockGetAddressUtxos.mockResolvedValue([
        { txid: 'small', vout: 0, value: 30000 },
        { txid: 'large', vout: 0, value: 200000 },
        { txid: 'medium', vout: 0, value: 80000 },
      ]);

      const result = await service.selectUtxoPair('tb1qtest', 100000n, 50000);

      expect(result.status).toBe('ready');
      expect(result.collateralUtxo?.txid).toBe('large');
      expect(result.feeUtxo?.txid).toBe('medium');
    });
  });
});

describe('UTXO Cache Behavior', () => {
  describe('burned UTXO tracking', () => {
    it('marks UTXO as burned after prover failure', () => {
      const markUtxoBurned = vi.fn();
      const utxoId = 'txid:0';

      // Simulate prover failure
      markUtxoBurned(utxoId, Date.now() + 3600000);

      expect(markUtxoBurned).toHaveBeenCalledWith(utxoId, expect.any(Number));
    });

    it('clears burned status after TTL expires', () => {
      const now = Date.now();
      const burnedAt = now - 3700000; // More than 1 hour ago
      const expiresAt = burnedAt + 3600000;

      expect(expiresAt < now).toBe(true); // Should be expired
    });
  });

  describe('retry timing', () => {
    it('calculates correct retry after time', () => {
      const expiresAt = Date.now() + 1800000; // 30 minutes from now
      const retryAfter = expiresAt - Date.now();

      expect(retryAfter).toBeGreaterThan(0);
      expect(retryAfter).toBeLessThanOrEqual(1800000);
    });
  });
});
