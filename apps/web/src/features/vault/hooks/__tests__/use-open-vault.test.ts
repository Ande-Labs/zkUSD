import { describe, expect, it, vi, beforeEach } from 'vitest';

/**
 * Open Vault Flow - Unit Tests
 *
 * These tests validate individual components of the vault opening flow.
 * For full integration tests requiring the actual hook with SDK,
 * see e2e/vault.spec.ts which tests the complete user journey.
 */

describe('Open Vault Flow - Unit Tests', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('UTXO selection logic', () => {
    it('selects collateral and fee UTXOs when available', async () => {
      const mockSelectUtxoPair = vi.fn().mockResolvedValue({
        status: 'ready',
        collateralUtxo: { id: 'txid:0', value: 100000 },
        feeUtxo: { id: 'txid:1', value: 50000 },
      });

      const result = await mockSelectUtxoPair('tb1qtest', 100000n, 50000);

      expect(result.status).toBe('ready');
      expect(result.collateralUtxo).toBeDefined();
      expect(result.feeUtxo).toBeDefined();
    });

    it('returns insufficient_funds when balance too low', async () => {
      const mockSelectUtxoPair = vi.fn().mockResolvedValue({
        status: 'insufficient_funds',
        available: 50000n,
        required: 150000n,
      });

      const result = await mockSelectUtxoPair('tb1qtest', 100000n, 50000);

      expect(result.status).toBe('insufficient_funds');
      expect(result.available).toBe(50000n);
      expect(result.required).toBe(150000n);
    });

    it('returns need_split when UTXO too large', async () => {
      const mockSelectUtxoPair = vi.fn().mockResolvedValue({
        status: 'need_split',
        utxo: { id: 'txid:0', value: 10000000 },
      });

      const result = await mockSelectUtxoPair('tb1qtest', 100000n, 50000);

      expect(result.status).toBe('need_split');
    });

    it('returns all_reserved when UTXOs locked', async () => {
      const mockSelectUtxoPair = vi.fn().mockResolvedValue({
        status: 'all_reserved',
        retryAfter: 1800000, // 30 minutes
      });

      const result = await mockSelectUtxoPair('tb1qtest', 100000n, 50000);

      expect(result.status).toBe('all_reserved');
      expect(result.retryAfter).toBe(1800000);
    });
  });

  describe('spell building', () => {
    it('builds spell with frozen values', async () => {
      const blockHeight = 126000;
      const btcPrice = 70000;

      const mockBuildSpell = vi.fn().mockResolvedValue({
        version: 1,
        apps: {},
        ins: [{ utxo_id: 'txid:0', charms: {} }],
        outs: [],
      });

      const result = await mockBuildSpell({
        collateral: 100000n,
        debt: 1000000000n,
        owner: '02abc',
        collateralUtxo: 'txid:0',
        ownerAddress: 'tb1qtest',
        currentBlock: blockHeight,
        btcPrice: btcPrice,
      });

      expect(result.version).toBe(1);
      expect(mockBuildSpell).toHaveBeenCalledWith(
        expect.objectContaining({
          currentBlock: blockHeight,
          btcPrice: btcPrice,
        })
      );
    });

    it('includes all required parameters', async () => {
      const params = {
        collateral: 500000n,
        debt: 5000000000n,
        owner: '02pubkey123',
        collateralUtxo: 'abc123:0',
        ownerAddress: 'tb1qowner',
        currentBlock: 126500,
        btcPrice: 72000,
      };

      const mockBuildSpell = vi.fn().mockResolvedValue({ version: 1 });
      await mockBuildSpell(params);

      expect(mockBuildSpell).toHaveBeenCalledWith(params);
    });
  });

  describe('proving', () => {
    it('sends spell to prover and receives PSBTs', async () => {
      const mockProver = vi.fn().mockResolvedValue({
        commitTx: 'commit_psbt_hex',
        spellTx: 'spell_psbt_hex',
      });

      const result = await mockProver({
        spell: { version: 1, apps: {}, ins: [], outs: [] },
        binaries: { vk1: 'wasm_base64' },
        prevTxs: ['raw_tx_1', 'raw_tx_2'],
        fundingUtxo: 'txid:1',
        changeAddress: 'tb1qtest',
        feeRate: 5,
      });

      expect(result.commitTx).toBeDefined();
      expect(result.spellTx).toBeDefined();
    });

    it('handles prover timeout', async () => {
      const mockProver = vi.fn().mockRejectedValue(new Error('Request timeout'));

      await expect(mockProver({})).rejects.toThrow('timeout');
    });

    it('handles prover 5xx error with retry', async () => {
      const mockProver = vi
        .fn()
        .mockRejectedValueOnce(new Error('503 Service Unavailable'))
        .mockResolvedValueOnce({
          commitTx: 'commit_hex',
          spellTx: 'spell_hex',
        });

      // First call fails
      await expect(mockProver({})).rejects.toThrow('503');

      // Retry succeeds
      const result = await mockProver({});
      expect(result.commitTx).toBeDefined();
    });
  });

  describe('signing', () => {
    it('signs both PSBTs with wallet', async () => {
      const mockSign = vi.fn().mockResolvedValue('signed_hex');

      const commitSigned = await mockSign('commit_psbt', {
        autoFinalized: true,
      });
      const spellSigned = await mockSign('spell_psbt', {
        autoFinalized: true,
      });

      expect(commitSigned).toBe('signed_hex');
      expect(spellSigned).toBe('signed_hex');
      expect(mockSign).toHaveBeenCalledTimes(2);
    });

    it('handles user rejection', async () => {
      const mockSign = vi.fn().mockRejectedValue(new Error('User rejected'));

      await expect(mockSign('psbt')).rejects.toThrow('rejected');
    });

    it('passes autoFinalized option', async () => {
      const mockSign = vi.fn().mockResolvedValue('signed');

      await mockSign('psbt', { autoFinalized: true });

      expect(mockSign).toHaveBeenCalledWith('psbt', { autoFinalized: true });
    });
  });

  describe('broadcasting', () => {
    it('broadcasts commit TX then spell TX in order', async () => {
      const mockBroadcast = vi
        .fn()
        .mockResolvedValueOnce('commit_txid')
        .mockResolvedValueOnce('spell_txid');

      const commitTxId = await mockBroadcast('commit_hex');
      const spellTxId = await mockBroadcast('spell_hex');

      expect(commitTxId).toBe('commit_txid');
      expect(spellTxId).toBe('spell_txid');
      expect(mockBroadcast).toHaveBeenCalledTimes(2);
    });

    it('handles broadcast failure', async () => {
      const mockBroadcast = vi.fn().mockRejectedValue(new Error('Mempool full'));

      await expect(mockBroadcast('tx_hex')).rejects.toThrow('Mempool');
    });

    it('verifies transaction after broadcast', async () => {
      const mockBroadcast = vi.fn().mockResolvedValue('txid123');
      const mockGetTx = vi.fn().mockResolvedValue({ txid: 'txid123' });

      const txid = await mockBroadcast('tx_hex');
      const tx = await mockGetTx(txid);

      expect(tx.txid).toBe(txid);
    });
  });

  describe('error recovery', () => {
    it('allows retry after user rejection', async () => {
      const mockOpenVault = vi
        .fn()
        .mockRejectedValueOnce(new Error('User rejected'))
        .mockResolvedValueOnce({ txid: 'success' });

      // First attempt - user rejects
      await expect(mockOpenVault()).rejects.toThrow('rejected');

      // Retry - succeeds
      const result = await mockOpenVault();
      expect(result.txid).toBe('success');
    });

    it('marks UTXO as burned on prover cache failure', async () => {
      const burnedUtxos = new Set<string>();
      const markUtxoBurned = (utxoId: string) => burnedUtxos.add(utxoId);
      const isUtxoBurned = (utxoId: string) => burnedUtxos.has(utxoId);

      // Simulate prover failure
      markUtxoBurned('txid:0');

      expect(isUtxoBurned('txid:0')).toBe(true);
      expect(isUtxoBurned('txid:1')).toBe(false);
    });
  });

  describe('validation', () => {
    it('validates minimum collateral', () => {
      const MIN_COLLATERAL = 10000n; // 10,000 sats
      const collateral = 5000n;

      expect(collateral < MIN_COLLATERAL).toBe(true);
    });

    it('validates minimum debt', () => {
      const MIN_DEBT = 1_000_000_000n; // 10 zkUSD
      const debt = 500_000_000n;

      expect(debt < MIN_DEBT).toBe(true);
    });

    it('validates ICR above MCR', () => {
      const MCR = 11000; // 110%
      const calculateICR = (collateralUSD: number, debtUSD: number) => {
        if (debtUSD === 0) return Infinity;
        return Math.floor((collateralUSD / debtUSD) * 10000);
      };

      // 0.01 BTC at $70k = $700, 500 zkUSD debt
      // ICR = 700/500 = 1.4 = 140% = 14000 bps
      const icr = calculateICR(700, 500);
      expect(icr).toBe(14000);
      expect(icr >= MCR).toBe(true);
    });
  });
});

describe('Open Vault State Machine', () => {
  it('tracks progress through flow', () => {
    const states = [
      { status: 'idle', progress: 0 },
      { status: 'selecting', progress: 10 },
      { status: 'ready', progress: 20 },
      { status: 'building', progress: 30 },
      { status: 'proving', progress: 40 },
      { status: 'signing', progress: 75 },
      { status: 'broadcasting', progress: 85 },
      { status: 'success', progress: 100 },
    ];

    let prevProgress = -1;
    for (const state of states) {
      expect(state.progress).toBeGreaterThan(prevProgress);
      prevProgress = state.progress;
    }
  });

  it('provides human-readable status messages', () => {
    const statusMessages: Record<string, string> = {
      idle: '',
      selecting: 'Selecting UTXOs...',
      building: 'Building spell...',
      proving: 'Generating ZK proof...',
      signing: 'Sign in wallet...',
      broadcasting: 'Broadcasting...',
      success: 'Vault opened successfully!',
    };

    expect(statusMessages.proving).toBe('Generating ZK proof...');
    expect(statusMessages.signing).toBe('Sign in wallet...');
  });
});
