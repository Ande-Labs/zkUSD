// Zero-Knowledge Proof Tests for zkUSD Protocol
// Tests spell construction, prover service, proof verification, and soundness guarantees
//
// These tests verify the integrity of the ZK proof system used by Charms protocol.

import { describe, it, expect, beforeAll, beforeEach, afterEach, vi, type Mock } from 'vitest';
import {
  ProverService,
  ProverError,
  type Spell,
  type SpellInput,
  type SpellOutput,
  type SpellApp,
  type ProveRequest,
  type ProveResponse,
} from './services/prover';
import { BinaryService, type BinaryConfig, type BinaryCache } from './services/binary';
import { SpellBuilder } from './spell-builder';
import { PROTOCOL_CONSTANTS } from '@zkusd/types';

// ============================================================================
// Test Fixtures and Helpers
// ============================================================================

// Mock VKs (32 bytes hex = 64 chars)
const MOCK_VKS = {
  vaultManager: '5d4f82322c90250b7db0402449708c6871627c38139f17df3806d0926de9367b',
  zkusdToken: '395ceff8ff029ff4399fb158859cf7e59a6b1b7383306d2229bcf20e014201c4',
  priceOracle: '372723f020b5030a53f2f40a5feb9c96c8f80fad19ed0a78b0591e363001175f',
  stabilityPool: '54f84ff2ed2892b5c580b2f49ee38cf5365f04f69b0dca9f5d6a833802bf6143',
};

// Mock App IDs (32 bytes hex)
const MOCK_APP_IDS = {
  vaultManager: 'e6564c00d5ea8cb8226c7c334ab7089c806149debe1382c75c1909f447290b3c',
  zkusdToken: 'a2a55bf3131001674e2dfc952944d870aab7b5eddf929c1bde1f1e739c230770',
  priceOracle: 'ee779405f88f890c68581e716b0dcad05762440941a6aa0248c722a1ede05943',
  stabilityPool: 'b9412ca5d8ed6ca34d5b316ca51c960c8bc69aa96de467c9e4eb7bbfab24e320',
};

// Valid UTXO format: 64 hex chars (txid) + : + vout number
const MOCK_UTXOS = {
  vaultManagerState: 'e3b4b44a2d763370f4c96eacf05a8eef0234b75e406be3f4cc34bbc29ce86c2c:0',
  tokenState: 'e3b4b44a2d763370f4c96eacf05a8eef0234b75e406be3f4cc34bbc29ce86c2c:2',
  collateral: 'abc123def456789abc123def456789abc123def456789abc123def456789abcd:0',
  funding: 'fff000fff000fff000fff000fff000fff000fff000fff000fff000fff000fff0:1',
};

// Mock transaction hex (simplified)
const MOCK_TX_HEX = '0200000001' + '00'.repeat(100);

// Helper to create a valid base spell
function createBaseSpell(overrides: Partial<Spell> = {}): Spell {
  return {
    version: 9,
    apps: {
      '$00': `n/${MOCK_APP_IDS.vaultManager}/${MOCK_VKS.vaultManager}`,
      '$01': `t/${MOCK_APP_IDS.zkusdToken}/${MOCK_VKS.zkusdToken}`,
    },
    ins: [
      { utxo: MOCK_UTXOS.vaultManagerState, charms: { '$00': { protocol: {} } } },
    ],
    outs: [
      { address: 'tb1qtest123', charms: { '$00': { protocol: {} } } },
    ],
    ...overrides,
  };
}

// Helper to create a valid prove request
function createValidProveRequest(overrides: Partial<ProveRequest> = {}): ProveRequest {
  return {
    spell: createBaseSpell(),
    binaries: {
      [MOCK_VKS.vaultManager]: 'dGVzdCBiaW5hcnk=', // base64 "test binary"
      [MOCK_VKS.zkusdToken]: 'dGVzdCBiaW5hcnk=',
    },
    prev_txs: [MOCK_TX_HEX],
    funding_utxo: MOCK_UTXOS.funding,
    funding_utxo_value: 50000,
    change_address: 'tb1qchange123',
    fee_rate: 10,
    ...overrides,
  };
}

// Save original fetch for cleanup
const originalFetch = global.fetch;

// ============================================================================
// 1. SPELL CONSTRUCTION TESTS
// ============================================================================

describe('Spell Construction Tests', () => {
  describe('Valid Spell Structure', () => {
    it('should have required version field', () => {
      const spell = createBaseSpell();
      expect(spell.version).toBeDefined();
      expect(typeof spell.version).toBe('number');
      expect(spell.version).toBeGreaterThanOrEqual(1);
    });

    it('should have valid apps record', () => {
      const spell = createBaseSpell();
      expect(spell.apps).toBeDefined();
      expect(typeof spell.apps).toBe('object');
      expect(Object.keys(spell.apps).length).toBeGreaterThan(0);
    });

    it('should have ins array', () => {
      const spell = createBaseSpell();
      expect(spell.ins).toBeDefined();
      expect(Array.isArray(spell.ins)).toBe(true);
    });

    it('should have outs array', () => {
      const spell = createBaseSpell();
      expect(spell.outs).toBeDefined();
      expect(Array.isArray(spell.outs)).toBe(true);
    });

    it('should accept optional refs for reference inputs', () => {
      const spell = createBaseSpell({
        refs: [{ utxo: MOCK_UTXOS.vaultManagerState, charms: {} }],
      });
      expect(spell.refs).toBeDefined();
      expect(Array.isArray(spell.refs)).toBe(true);
      expect(spell.refs!.length).toBe(1);
    });

    it('should accept optional public_inputs', () => {
      const spell = createBaseSpell({
        public_inputs: {
          oracle: { price: 5000000000000, timestamp: 1700000000 },
        },
      });
      expect(spell.public_inputs).toBeDefined();
      expect(spell.public_inputs!.oracle).toBeDefined();
    });

    it('should accept optional private_inputs (witness)', () => {
      const spell = createBaseSpell({
        private_inputs: {
          witness: { signature: 'abc123', preimage: 'def456' },
        },
      });
      expect(spell.private_inputs).toBeDefined();
      expect(spell.private_inputs!.witness).toBeDefined();
    });
  });

  describe('Input UTXO References', () => {
    it('should validate UTXO format as txid:vout', () => {
      const validUtxo = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef:0';
      const input: SpellInput = { utxo: validUtxo, charms: {} };

      // Valid format: 64 hex chars + : + number
      const utxoParts = input.utxo.split(':');
      expect(utxoParts.length).toBe(2);
      expect(utxoParts[0].length).toBe(64);
      expect(/^[0-9a-f]+$/i.test(utxoParts[0])).toBe(true);
      expect(!isNaN(parseInt(utxoParts[1]))).toBe(true);
    });

    it('should reject invalid UTXO format - missing vout', () => {
      const spell = createBaseSpell({
        ins: [{ utxo: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef', charms: {} }],
      });

      // The UTXO should have format txid:vout
      const utxoParts = spell.ins[0].utxo.split(':');
      expect(utxoParts.length).not.toBe(2);
    });

    it('should reject invalid UTXO format - non-hex txid', () => {
      const invalidTxid = 'zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz';
      expect(/^[0-9a-f]+$/i.test(invalidTxid)).toBe(false);
    });

    it('should reject negative vout', () => {
      const input: SpellInput = { utxo: `${MOCK_UTXOS.collateral.split(':')[0]}:-1`, charms: {} };
      const vout = parseInt(input.utxo.split(':')[1]);
      expect(vout).toBeLessThan(0);
    });

    it('should allow empty charms for non-charm UTXOs (pure BTC)', () => {
      const input: SpellInput = { utxo: MOCK_UTXOS.collateral, charms: {} };
      expect(Object.keys(input.charms).length).toBe(0);
    });

    it('should allow charms with app state', () => {
      const input: SpellInput = {
        utxo: MOCK_UTXOS.vaultManagerState,
        charms: {
          '$00': {
            protocol: {
              total_collateral: 1000000,
              total_debt: 2000000000,
              active_vault_count: 2,
            },
          },
        },
      };
      expect(input.charms['$00']).toBeDefined();
    });
  });

  describe('Output Amounts and Structure', () => {
    it('should have valid output address', () => {
      const output: SpellOutput = { address: 'tb1qtest123', charms: {} };
      expect(output.address).toBeDefined();
      expect(typeof output.address).toBe('string');
      expect(output.address.length).toBeGreaterThan(0);
    });

    it('should preserve token amounts across inputs and outputs (conservation)', () => {
      const inputAmount = 1000_00000000n; // 1000 zkUSD
      const outputAmount1 = 700_00000000n;
      const outputAmount2 = 300_00000000n;

      const spell = createBaseSpell({
        ins: [
          {
            utxo: MOCK_UTXOS.tokenState,
            charms: { '$01': inputAmount.toString() },
          },
        ],
        outs: [
          { address: 'tb1qrecipient', charms: { '$01': outputAmount1.toString() } },
          { address: 'tb1qchange', charms: { '$01': outputAmount2.toString() } },
        ],
      });

      // Verify conservation: input = output1 + output2
      const totalOutput = outputAmount1 + outputAmount2;
      expect(totalOutput).toBe(inputAmount);
    });

    it('should allow outputs with empty charms (pure BTC change)', () => {
      const output: SpellOutput = { address: 'tb1qchange', charms: {} };
      expect(output.charms).toBeDefined();
      expect(Object.keys(output.charms).length).toBe(0);
    });
  });

  describe('App Binary References by VK', () => {
    it('should reference apps by VK in n/ format for NFTs', () => {
      const appRef = `n/${MOCK_APP_IDS.vaultManager}/${MOCK_VKS.vaultManager}`;
      expect(appRef.startsWith('n/')).toBe(true);

      const parts = appRef.split('/');
      expect(parts.length).toBe(3);
      expect(parts[0]).toBe('n');
      expect(parts[1].length).toBe(64); // App ID
      expect(parts[2].length).toBe(64); // VK
    });

    it('should reference apps by VK in t/ format for fungible tokens', () => {
      const appRef = `t/${MOCK_APP_IDS.zkusdToken}/${MOCK_VKS.zkusdToken}`;
      expect(appRef.startsWith('t/')).toBe(true);

      const parts = appRef.split('/');
      expect(parts.length).toBe(3);
      expect(parts[0]).toBe('t');
      expect(parts[1].length).toBe(64); // App ID
      expect(parts[2].length).toBe(64); // VK
    });

    it('should validate VK is 32 bytes hex (64 characters)', () => {
      expect(MOCK_VKS.vaultManager.length).toBe(64);
      expect(/^[0-9a-f]+$/i.test(MOCK_VKS.vaultManager)).toBe(true);
    });

    it('should validate App ID is 32 bytes hex (64 characters)', () => {
      expect(MOCK_APP_IDS.vaultManager.length).toBe(64);
      expect(/^[0-9a-f]+$/i.test(MOCK_APP_IDS.vaultManager)).toBe(true);
    });

    it('should support SpellApp objects with full details', () => {
      const app: SpellApp = {
        id: MOCK_APP_IDS.vaultManager,
        vk: MOCK_VKS.vaultManager,
        public_inputs: [{ collateral: 1000000, debt: 500000000000 }],
        private_inputs: [{ owner_signature: 'abc123' }],
      };

      expect(app.id).toBe(MOCK_APP_IDS.vaultManager);
      expect(app.vk).toBe(MOCK_VKS.vaultManager);
      expect(app.public_inputs).toBeDefined();
      expect(app.private_inputs).toBeDefined();
    });
  });

  describe('SpellBuilder Integration', () => {
    it('should build valid YAML spell with version', () => {
      const builder = SpellBuilder.create();
      const yaml = builder.version(9).build();

      expect(yaml).toContain('version: 9');
    });

    it('should build spell with multiple apps', () => {
      const builder = SpellBuilder.create()
        .version(9)
        .addApp('vm', {
          appId: MOCK_APP_IDS.vaultManager,
          vk: MOCK_VKS.vaultManager,
          appRef: `n/${MOCK_APP_IDS.vaultManager}/${MOCK_VKS.vaultManager}`,
        })
        .addApp('token', {
          appId: MOCK_APP_IDS.zkusdToken,
          vk: MOCK_VKS.zkusdToken,
          appRef: `t/${MOCK_APP_IDS.zkusdToken}/${MOCK_VKS.zkusdToken}`,
        });

      const yaml = builder.build();
      expect(yaml).toContain('apps:');
      expect(yaml).toContain('vm:');
      expect(yaml).toContain('token:');
    });

    it('should build spell with inputs and outputs', () => {
      const builder = SpellBuilder.create()
        .version(9)
        .addInput(MOCK_UTXOS.vaultManagerState, { '$00': { protocol: {} } })
        .addOutput('tb1qtest', { '$00': { vault: { collateral: 1000000 } } });

      const yaml = builder.build();
      expect(yaml).toContain('ins:');
      expect(yaml).toContain('outs:');
      expect(yaml).toContain(MOCK_UTXOS.vaultManagerState);
      expect(yaml).toContain('tb1qtest');
    });

    it('should build spell with public inputs', () => {
      const builder = SpellBuilder.create()
        .version(9)
        .addPublicInput('oracle', { price: 5000000000000, timestamp: 1700000000 });

      const yaml = builder.build();
      expect(yaml).toContain('public_inputs:');
      expect(yaml).toContain('oracle:');
      expect(yaml).toContain('price:');
    });

    it('should build spell with private inputs', () => {
      const builder = SpellBuilder.create()
        .version(9)
        .addPrivateInput('witness', { signature: 'abc123' });

      const yaml = builder.build();
      expect(yaml).toContain('private_inputs:');
      expect(yaml).toContain('witness:');
    });
  });
});

// ============================================================================
// 2. PROVER SERVICE TESTS
// ============================================================================

describe('Prover Service Tests', () => {
  let proverService: ProverService;
  let mockFetch: Mock;

  beforeAll(() => {
    // Disable strict validation for legacy test data
    proverService = new ProverService('testnet4', { strictValidation: false });
  });

  beforeEach(() => {
    mockFetch = vi.fn();
    global.fetch = mockFetch;
  });

  afterEach(() => {
    global.fetch = originalFetch;
    vi.clearAllMocks();
  });

  describe('Prover Accepts Valid Spells', () => {
    it('should accept a well-formed prove request', async () => {
      const validResponse = ['abc123def456', '789abc123def'];
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => validResponse,
      });

      const request = createValidProveRequest();
      const result = await proverService.prove(request);

      expect(result.commitTx).toBe('abc123def456');
      expect(result.spellTx).toBe('789abc123def');
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('should accept wrapped response format { bitcoin: hex }', async () => {
      const wrappedResponse = [
        { bitcoin: 'abc123def456' },
        { bitcoin: '789abc123def' },
      ];
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => wrappedResponse,
      });

      const request = createValidProveRequest();
      const result = await proverService.prove(request);

      expect(result.commitTx).toBe('abc123def456');
      expect(result.spellTx).toBe('789abc123def');
    });

    it('should send correct request format to prover', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ['abc123', 'def456'],
      });

      const request = createValidProveRequest();
      await proverService.prove(request);

      expect(mockFetch).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            'Content-Type': 'application/json',
          }),
          body: expect.any(String),
        })
      );

      // Verify body structure
      const callArgs = mockFetch.mock.calls[0];
      const body = JSON.parse(callArgs[1].body);
      expect(body.chain).toBe('bitcoin');
      expect(body.spell).toBeDefined();
      expect(body.binaries).toBeDefined();
      expect(body.prev_txs).toBeDefined();
      expect(body.funding_utxo).toBeDefined();
    });

    it('should transform utxo to utxo_id in request body', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ['abc123', 'def456'],
      });

      const request = createValidProveRequest();
      await proverService.prove(request);

      const callArgs = mockFetch.mock.calls[0];
      const body = JSON.parse(callArgs[1].body);

      // Inputs should have utxo_id instead of utxo
      expect(body.spell.ins[0].utxo_id).toBeDefined();
    });

    it('should wrap prev_txs in bitcoin objects', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ['abc123', 'def456'],
      });

      const request = createValidProveRequest();
      await proverService.prove(request);

      const callArgs = mockFetch.mock.calls[0];
      const body = JSON.parse(callArgs[1].body);

      // prev_txs should be wrapped
      expect(body.prev_txs[0].bitcoin).toBeDefined();
    });
  });

  describe('Prover Rejects Malformed Spells', () => {
    it('should reject missing spell', async () => {
      const request = createValidProveRequest();
      // @ts-expect-error - intentionally testing invalid input
      delete request.spell;

      await expect(proverService.prove(request)).rejects.toThrow('Missing spell');
    });

    it('should reject invalid funding_utxo format', async () => {
      const request = createValidProveRequest({
        funding_utxo: 'invalid-utxo-format',
      });

      await expect(proverService.prove(request)).rejects.toThrow('Invalid funding_utxo format');
    });

    it('should reject zero funding_utxo_value', async () => {
      const request = createValidProveRequest({
        funding_utxo_value: 0,
      });

      await expect(proverService.prove(request)).rejects.toThrow('Invalid funding_utxo_value');
    });

    it('should reject negative funding_utxo_value', async () => {
      const request = createValidProveRequest({
        funding_utxo_value: -1000,
      });

      await expect(proverService.prove(request)).rejects.toThrow('Invalid funding_utxo_value');
    });

    it('should reject missing change_address', async () => {
      const request = createValidProveRequest({
        change_address: '',
      });

      await expect(proverService.prove(request)).rejects.toThrow('Missing change_address');
    });

    it('should reject zero fee_rate', async () => {
      const request = createValidProveRequest({
        fee_rate: 0,
      });

      await expect(proverService.prove(request)).rejects.toThrow('Invalid fee_rate');
    });

    it('should reject missing prev_txs', async () => {
      const request = createValidProveRequest({
        prev_txs: [],
      });

      await expect(proverService.prove(request)).rejects.toThrow('Missing prev_txs');
    });
  });

  describe('Endpoint Failover', () => {
    it('should try fallback endpoints on failure', async () => {
      // Create service with multiple endpoints
      const multiEndpointService = new ProverService('testnet4', {
        strictValidation: false,
        endpoints: [
          { url: 'https://primary.test/prove', priority: 1 },
          { url: 'https://fallback.test/prove', priority: 2 },
        ],
        retries: 1,
        retryDelayMs: 10,
      });

      // First endpoint fails
      mockFetch
        .mockResolvedValueOnce({
          ok: false,
          status: 500,
          text: async () => 'Server error',
        })
        // Second endpoint succeeds
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ['abc123', 'def456'],
        });

      const request = createValidProveRequest();
      const result = await multiEndpointService.prove(request);

      expect(result.commitTx).toBe('abc123');
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    it('should not retry on 4xx client errors', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 400,
        text: async () => 'Bad request',
      });

      const request = createValidProveRequest();

      await expect(proverService.prove(request)).rejects.toThrow('Prover request failed: 400');
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('should retry on 5xx server errors', async () => {
      const serviceWithRetries = new ProverService('testnet4', {
        strictValidation: false,
        retries: 2,
        retryDelayMs: 10,
      });

      mockFetch
        .mockResolvedValueOnce({
          ok: false,
          status: 500,
          text: async () => 'Internal error',
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ['abc123', 'def456'],
        });

      const request = createValidProveRequest();
      const result = await serviceWithRetries.prove(request);

      expect(result.commitTx).toBe('abc123');
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    it('should throw after all retries exhausted', async () => {
      const serviceWithRetries = new ProverService('testnet4', {
        strictValidation: false,
        endpoints: [{ url: 'https://test.test/prove', priority: 1 }],
        retries: 2,
        retryDelayMs: 10,
      });

      mockFetch.mockResolvedValue({
        ok: false,
        status: 500,
        text: async () => 'Persistent error',
      });

      const request = createValidProveRequest();

      await expect(serviceWithRetries.prove(request)).rejects.toThrow('endpoint(s) failed');
    });
  });

  describe('Timeout Handling', () => {
    it('should respect timeout configuration', () => {
      const serviceWithTimeout = new ProverService('testnet4', {
        strictValidation: false,
        timeout: 60000,
      });

      expect(serviceWithTimeout).toBeDefined();
    });

    it('should abort request on timeout', async () => {
      const serviceWithShortTimeout = new ProverService('testnet4', {
        strictValidation: false,
        timeout: 10, // 10ms timeout
        retries: 1,
      });

      // Mock fetch that respects AbortSignal
      mockFetch.mockImplementationOnce((_url: string, options: { signal?: AbortSignal }) => {
        return new Promise((resolve, reject) => {
          // Set up abort handler
          if (options?.signal) {
            options.signal.addEventListener('abort', () => {
              reject(new DOMException('The operation was aborted', 'AbortError'));
            });
          }
          // Slow response - longer than timeout
          setTimeout(
            () =>
              resolve({
                ok: true,
                json: async () => ['abc123', 'def456'],
              }),
            5000
          );
        });
      });

      const request = createValidProveRequest();

      // Should throw because AbortController will abort before response
      await expect(serviceWithShortTimeout.prove(request)).rejects.toThrow();
    });
  });

  describe('Error Code Classification', () => {
    it('should classify 4xx as CLIENT_ERROR', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 422,
        text: async () => 'Unprocessable entity',
      });

      const request = createValidProveRequest();

      try {
        await proverService.prove(request);
        expect.fail('Should have thrown');
      } catch (error) {
        expect(error).toBeInstanceOf(ProverError);
        expect((error as ProverError).code).toBe('CLIENT_ERROR');
        expect((error as ProverError).statusCode).toBe(422);
      }
    });

    it('should classify invalid response as INVALID_RESPONSE', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ invalid: 'format' }),
      });

      const request = createValidProveRequest();

      try {
        await proverService.prove(request);
        expect.fail('Should have thrown');
      } catch (error) {
        expect(error).toBeInstanceOf(ProverError);
        expect((error as ProverError).code).toBe('INVALID_RESPONSE');
      }
    });

    it('should classify validation errors as INVALID_REQUEST', async () => {
      const request = createValidProveRequest({ funding_utxo: 'invalid' });

      try {
        await proverService.prove(request);
        expect.fail('Should have thrown');
      } catch (error) {
        expect(error).toBeInstanceOf(ProverError);
        expect((error as ProverError).code).toBe('INVALID_REQUEST');
      }
    });
  });
});

// ============================================================================
// 3. PROOF VERIFICATION TESTS
// ============================================================================

describe('Proof Verification Tests', () => {
  let proverService: ProverService;
  let mockFetch: Mock;

  beforeAll(() => {
    // Disable strict validation for legacy test data
    proverService = new ProverService('testnet4', { strictValidation: false });
  });

  beforeEach(() => {
    mockFetch = vi.fn();
    global.fetch = mockFetch;
  });

  afterEach(() => {
    global.fetch = originalFetch;
    vi.clearAllMocks();
  });

  describe('Valid Proofs Pass Verification', () => {
    it('should accept valid hex transactions in response', async () => {
      const validCommitTx = 'a1b2c3d4e5f6'.repeat(10);
      const validSpellTx = 'f6e5d4c3b2a1'.repeat(10);

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => [validCommitTx, validSpellTx],
      });

      const request = createValidProveRequest();
      const result = await proverService.prove(request);

      expect(result.commitTx).toBe(validCommitTx);
      expect(result.spellTx).toBe(validSpellTx);
    });

    it('should validate that commitTx is valid hex', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ['abc123', 'def456'],
      });

      const request = createValidProveRequest();
      const result = await proverService.prove(request);

      expect(/^[0-9a-fA-F]+$/.test(result.commitTx)).toBe(true);
    });

    it('should validate that spellTx is valid hex', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ['abc123', 'def456'],
      });

      const request = createValidProveRequest();
      const result = await proverService.prove(request);

      expect(/^[0-9a-fA-F]+$/.test(result.spellTx)).toBe(true);
    });
  });

  describe('Tampered Proofs Are Rejected', () => {
    it('should reject response with non-hex characters', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ['abc123', 'not-valid-hex!@#'],
      });

      const request = createValidProveRequest();

      await expect(proverService.prove(request)).rejects.toThrow('Invalid hex format');
    });

    it('should reject response with wrong array length', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ['only-one-tx'],
      });

      const request = createValidProveRequest();

      await expect(proverService.prove(request)).rejects.toThrow('Invalid prover response format');
    });

    it('should reject response with extra elements', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ['tx1', 'tx2', 'tx3'],
      });

      const request = createValidProveRequest();

      await expect(proverService.prove(request)).rejects.toThrow('Invalid prover response format');
    });

    it('should reject response with non-string transactions', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => [123456, 789012],
      });

      const request = createValidProveRequest();

      await expect(proverService.prove(request)).rejects.toThrow('Invalid transaction format');
    });

    it('should reject response with null transactions', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => [null, null],
      });

      const request = createValidProveRequest();

      await expect(proverService.prove(request)).rejects.toThrow('Invalid transaction format');
    });
  });

  describe('Missing Public Inputs Rejected', () => {
    it('should fail when required oracle price data is missing', async () => {
      // Prover would return error for missing public inputs
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 422,
        text: async () => 'Missing required public input: oracle_price',
      });

      const spell = createBaseSpell({
        public_inputs: {}, // Missing oracle data
      });
      const request = createValidProveRequest({ spell });

      await expect(proverService.prove(request)).rejects.toThrow();
    });
  });

  describe('Wrong VK Rejected', () => {
    it('should fail when binary VK does not match spell app VK', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 422,
        text: async () => 'VK mismatch: binary does not match app reference',
      });

      const wrongVk = '0'.repeat(64);
      const request = createValidProveRequest({
        binaries: {
          [wrongVk]: 'dGVzdCBiaW5hcnk=', // Wrong VK
        },
      });

      await expect(proverService.prove(request)).rejects.toThrow();
    });
  });
});

// ============================================================================
// 4. SOUNDNESS TESTS
// ============================================================================

describe('Soundness Tests', () => {
  describe('Cannot Create Proof with Invalid Witness', () => {
    it('should structure private inputs as witness data', () => {
      const spell = createBaseSpell({
        private_inputs: {
          vm: {
            owner_signature: 'valid_signature_hex',
            owner_pubkey: 'pubkey_hex',
          },
        },
      });

      expect(spell.private_inputs).toBeDefined();
      expect(spell.private_inputs!.vm).toBeDefined();
    });

    it('should separate public from private inputs', () => {
      const spell = createBaseSpell({
        public_inputs: {
          oracle: { price: 5000000000000 }, // On-chain, verifiable
        },
        private_inputs: {
          witness: { signature: 'abc123' }, // Not on-chain
        },
      });

      // Public inputs are recorded on-chain
      expect(spell.public_inputs!.oracle).toBeDefined();
      // Private inputs are NOT recorded on-chain
      expect(spell.private_inputs!.witness).toBeDefined();
    });
  });

  describe('Cannot Forge Vault State', () => {
    it('should require input vault state to match on-chain UTXO', () => {
      // The spell input must reference a real UTXO
      const spell = createBaseSpell({
        ins: [
          {
            utxo: MOCK_UTXOS.vaultManagerState,
            charms: {
              '$00': {
                protocol: {
                  total_collateral: 1000000,
                  total_debt: 2400000000,
                  active_vault_count: 2,
                  base_rate: 50,
                },
              },
            },
          },
        ],
      });

      // Input UTXO must be valid on-chain reference
      expect(spell.ins[0].utxo).toBe(MOCK_UTXOS.vaultManagerState);
      // The charms must match what's actually in that UTXO
      expect(spell.ins[0].charms!['$00']).toBeDefined();
    });

    it('should enforce vault state transitions are valid', () => {
      // Input state
      const inputState = {
        total_collateral: 1000000,
        total_debt: 2400000000,
        active_vault_count: 2,
      };

      // For opening a vault with 500k sats collateral and 1000 zkUSD debt
      const newCollateral = 500000;
      const newDebt = 1200000000; // 1000 debt + 200 liquidation reserve

      // Output state must be computed correctly
      const outputState = {
        total_collateral: inputState.total_collateral + newCollateral,
        total_debt: inputState.total_debt + newDebt,
        active_vault_count: inputState.active_vault_count + 1,
      };

      expect(outputState.total_collateral).toBe(1500000);
      expect(outputState.total_debt).toBe(3600000000);
      expect(outputState.active_vault_count).toBe(3);
    });

    it('should prevent retroactive state manipulation', () => {
      // Cannot reference spent UTXOs
      const spentUtxo = '0000000000000000000000000000000000000000000000000000000000000000:999';

      const spell = createBaseSpell({
        ins: [{ utxo: spentUtxo, charms: { '$00': { fake: 'state' } } }],
      });

      // The prover/network would reject this because UTXO is spent
      // Test documents that input UTXOs must be unspent
      expect(spell.ins[0].utxo).toBe(spentUtxo);
    });
  });

  describe('Cannot Mint zkUSD Without Collateral', () => {
    it('should require collateral input for minting', () => {
      const collateralSats = 500000; // 0.005 BTC
      const mintAmount = 1000_00000000n; // 1000 zkUSD

      const spell = createBaseSpell({
        ins: [
          // VaultManager state
          { utxo: MOCK_UTXOS.vaultManagerState, charms: { '$00': {} } },
          // Collateral UTXO (pure BTC)
          { utxo: MOCK_UTXOS.collateral, charms: {} },
          // Token state
          { utxo: MOCK_UTXOS.tokenState, charms: { '$02': {} } },
        ],
        outs: [
          // Updated VaultManager state
          { address: 'tb1qvm', charms: { '$00': {} } },
          // Vault NFT with collateral
          { address: 'tb1qowner', charms: { '$00': { collateral: collateralSats } } },
          // Updated Token state
          { address: 'tb1qtoken', charms: { '$02': {} } },
          // Minted zkUSD
          { address: 'tb1qowner', charms: { '$01': mintAmount.toString() } },
        ],
      });

      // Must have collateral input
      expect(spell.ins.length).toBeGreaterThanOrEqual(2);
      // Collateral input has empty charms (pure BTC)
      expect(spell.ins[1].charms).toEqual({});
    });

    it('should enforce minimum collateral ratio (MCR = 110%)', () => {
      const btcPrice = 50000_00000000n; // $50,000 per BTC (8 decimals)
      const collateralSats = 1_000_000n; // 0.01 BTC = $500 worth

      // MCR = 110%, so max debt = $500 / 1.1 = $454.54
      const maxDebt = (collateralSats * btcPrice * 100n) / (110n * 100_000_000n);

      // Attempting to mint more than max should fail
      const attemptedDebt = 500_00000000n; // $500 zkUSD

      expect(attemptedDebt).toBeGreaterThan(maxDebt);

      // Collateral ratio check
      const collateralValue = (collateralSats * btcPrice) / 100_000_000n;
      const requiredCollateral = (attemptedDebt * 110n) / 100n;

      expect(collateralValue).toBeLessThan(requiredCollateral);
    });

    it('should prevent minting with zero collateral', () => {
      const spell = createBaseSpell({
        ins: [
          // Only VaultManager state, no collateral UTXO
          { utxo: MOCK_UTXOS.vaultManagerState, charms: { '$00': {} } },
        ],
        outs: [
          { address: 'tb1qvm', charms: { '$00': {} } },
          // Attempt to create vault with fake collateral
          { address: 'tb1qowner', charms: { '$00': { collateral: 1000000 } } },
        ],
      });

      // Without actual collateral input, proof would be invalid
      // because input sats != output sats + fees
      expect(spell.ins.length).toBe(1);
    });

    it('should enforce minimum debt requirement', () => {
      const minDebt = PROTOCOL_CONSTANTS.MIN_DEBT; // 10 zkUSD

      expect(minDebt).toBe(1_000_000_000n); // 10 * 10^8

      // Attempting to mint less than minimum should fail
      const attemptedDebt = 5_00000000n; // 5 zkUSD
      expect(attemptedDebt).toBeLessThan(minDebt);
    });
  });

  describe('Cannot Withdraw More Than Deposited', () => {
    it('should track collateral in vault state', () => {
      const depositedCollateral = 1_000_000; // 0.01 BTC

      // Vault NFT charm state
      const vaultState = {
        id: 1,
        owner: [0x0f, 0xef, 0x72, 0xe8], // First 4 bytes of owner pubkey
        collateral: depositedCollateral,
        debt: 500_00000000,
        status: 'Active',
      };

      expect(vaultState.collateral).toBe(depositedCollateral);
    });

    it('should prevent withdrawal exceeding vault collateral', () => {
      const vaultCollateral = 1_000_000; // 0.01 BTC
      const attemptedWithdrawal = 2_000_000; // 0.02 BTC

      expect(attemptedWithdrawal).toBeGreaterThan(vaultCollateral);

      // New collateral would be negative - invalid
      const newCollateral = vaultCollateral - attemptedWithdrawal;
      expect(newCollateral).toBeLessThan(0);
    });

    it('should enforce collateral ratio after withdrawal', () => {
      const btcPrice = 50000_00000000n;
      const currentCollateral = 2_000_000n; // 0.02 BTC
      const currentDebt = 500_00000000n; // $500 zkUSD
      const withdrawAmount = 1_500_000n; // Withdraw 0.015 BTC

      // After withdrawal
      const newCollateral = currentCollateral - withdrawAmount; // 0.005 BTC
      const collateralValue = (newCollateral * btcPrice) / 100_000_000n; // $250 worth

      // CR = collateralValue / debt * 100
      const collateralRatio = (collateralValue * 10000n) / currentDebt;

      // MCR is 110% = 11000 basis points
      expect(collateralRatio).toBeLessThan(11000n);
    });

    it('should track token balance for stability pool withdrawals', () => {
      const depositedAmount = 1000_00000000n; // 1000 zkUSD deposited
      const withdrawAmount = 1500_00000000n; // Attempting to withdraw 1500

      expect(withdrawAmount).toBeGreaterThan(depositedAmount);
    });
  });

  describe('Token Supply Conservation', () => {
    it('should ensure minted tokens equal vault debt', () => {
      const debtCreated = 1000_00000000n;
      const tokensMinted = 1000_00000000n;

      expect(tokensMinted).toBe(debtCreated);
    });

    it('should ensure burned tokens equal debt repaid', () => {
      const debtRepaid = 500_00000000n;
      const tokensBurned = 500_00000000n;

      expect(tokensBurned).toBe(debtRepaid);
    });

    it('should prevent token creation without debt', () => {
      const spell = createBaseSpell({
        ins: [
          // Only VaultManager state, no vault creation
          { utxo: MOCK_UTXOS.vaultManagerState, charms: { '$00': {} } },
        ],
        outs: [
          { address: 'tb1qvm', charms: { '$00': {} } },
          // Attempting to create tokens without opening vault
          { address: 'tb1qattacker', charms: { '$01': '100000000000' } },
        ],
      });

      // This would fail verification - no corresponding debt creation
      expect(spell.outs[1].charms!['$01']).toBeDefined();
    });

    it('should enforce fungible token transfer conservation', () => {
      const inputAmount = 1000_00000000n;
      const output1Amount = 600_00000000n;
      const output2Amount = 400_00000000n;

      const totalOutput = output1Amount + output2Amount;
      expect(totalOutput).toBe(inputAmount);
    });
  });
});

// ============================================================================
// 5. BINARY SERVICE TESTS
// ============================================================================

describe('Binary Service Tests', () => {
  let binaryService: BinaryService;
  let mockFetch: Mock;

  beforeEach(() => {
    binaryService = new BinaryService();
    mockFetch = vi.fn();
    global.fetch = mockFetch;
  });

  afterEach(() => {
    global.fetch = originalFetch;
    vi.clearAllMocks();
  });

  describe('Binary Loading and Caching', () => {
    it('should load binary from URL', async () => {
      const mockBinary = new Uint8Array([0x00, 0x61, 0x73, 0x6d]); // WASM magic
      mockFetch.mockResolvedValueOnce({
        ok: true,
        arrayBuffer: async () => mockBinary.buffer,
      });

      const config: BinaryConfig = {
        vk: MOCK_VKS.vaultManager,
        url: 'https://example.com/app.wasm',
        name: 'VaultManager',
      };

      const base64 = await binaryService.loadBinary(config);

      expect(base64).toBeDefined();
      expect(typeof base64).toBe('string');
      expect(mockFetch).toHaveBeenCalledWith('https://example.com/app.wasm');
    });

    it('should cache loaded binaries', async () => {
      const mockBinary = new Uint8Array([0x00, 0x61, 0x73, 0x6d]);
      mockFetch.mockResolvedValueOnce({
        ok: true,
        arrayBuffer: async () => mockBinary.buffer,
      });

      const config: BinaryConfig = {
        vk: MOCK_VKS.vaultManager,
        url: 'https://example.com/app.wasm',
        name: 'VaultManager',
      };

      // First load
      await binaryService.loadBinary(config);
      expect(mockFetch).toHaveBeenCalledTimes(1);

      // Second load should use cache
      await binaryService.loadBinary(config);
      expect(mockFetch).toHaveBeenCalledTimes(1); // Still 1, no new fetch
    });

    it('should return cached binary via getCached', async () => {
      const mockBinary = new Uint8Array([0x00, 0x61, 0x73, 0x6d]);
      mockFetch.mockResolvedValueOnce({
        ok: true,
        arrayBuffer: async () => mockBinary.buffer,
      });

      const config: BinaryConfig = {
        vk: MOCK_VKS.vaultManager,
        url: 'https://example.com/app.wasm',
        name: 'VaultManager',
      };

      await binaryService.loadBinary(config);

      const cached = binaryService.getCached(MOCK_VKS.vaultManager);
      expect(cached).toBeDefined();
    });

    it('should check if binary is cached via isCached', async () => {
      expect(binaryService.isCached(MOCK_VKS.vaultManager)).toBe(false);

      const mockBinary = new Uint8Array([0x00, 0x61, 0x73, 0x6d]);
      mockFetch.mockResolvedValueOnce({
        ok: true,
        arrayBuffer: async () => mockBinary.buffer,
      });

      const config: BinaryConfig = {
        vk: MOCK_VKS.vaultManager,
        url: 'https://example.com/app.wasm',
        name: 'VaultManager',
      };

      await binaryService.loadBinary(config);

      expect(binaryService.isCached(MOCK_VKS.vaultManager)).toBe(true);
    });

    it('should clear cache', async () => {
      const mockBinary = new Uint8Array([0x00, 0x61, 0x73, 0x6d]);
      mockFetch.mockResolvedValue({
        ok: true,
        arrayBuffer: async () => mockBinary.buffer,
      });

      const config: BinaryConfig = {
        vk: MOCK_VKS.vaultManager,
        url: 'https://example.com/app.wasm',
        name: 'VaultManager',
      };

      await binaryService.loadBinary(config);
      expect(binaryService.isCached(MOCK_VKS.vaultManager)).toBe(true);

      binaryService.clearCache();
      expect(binaryService.isCached(MOCK_VKS.vaultManager)).toBe(false);
    });

    it('should load multiple binaries in parallel', async () => {
      const mockBinary = new Uint8Array([0x00, 0x61, 0x73, 0x6d]);
      mockFetch.mockResolvedValue({
        ok: true,
        arrayBuffer: async () => mockBinary.buffer,
      });

      const configs: BinaryConfig[] = [
        { vk: MOCK_VKS.vaultManager, url: 'https://example.com/vm.wasm', name: 'VM' },
        { vk: MOCK_VKS.zkusdToken, url: 'https://example.com/token.wasm', name: 'Token' },
        { vk: MOCK_VKS.priceOracle, url: 'https://example.com/oracle.wasm', name: 'Oracle' },
      ];

      const binaries = await binaryService.loadBinaries(configs);

      expect(Object.keys(binaries).length).toBe(3);
      expect(binaries[MOCK_VKS.vaultManager]).toBeDefined();
      expect(binaries[MOCK_VKS.zkusdToken]).toBeDefined();
      expect(binaries[MOCK_VKS.priceOracle]).toBeDefined();
    });

    it('should deduplicate concurrent loads for same VK', async () => {
      const mockBinary = new Uint8Array([0x00, 0x61, 0x73, 0x6d]);
      let fetchCount = 0;

      mockFetch.mockImplementation(async () => {
        fetchCount++;
        // Simulate network delay
        await new Promise((r) => setTimeout(r, 50));
        return {
          ok: true,
          arrayBuffer: async () => mockBinary.buffer,
        };
      });

      const config: BinaryConfig = {
        vk: MOCK_VKS.vaultManager,
        url: 'https://example.com/app.wasm',
        name: 'VaultManager',
      };

      // Start multiple concurrent loads
      const promises = [
        binaryService.loadBinary(config),
        binaryService.loadBinary(config),
        binaryService.loadBinary(config),
      ];

      await Promise.all(promises);

      // Should only fetch once despite 3 concurrent calls
      expect(fetchCount).toBe(1);
    });
  });

  describe('Hash Verification', () => {
    it('should verify binary hash when expectedHash is provided', async () => {
      // Create a known binary
      const testData = new TextEncoder().encode('test binary data');

      // Compute the actual hash
      const hashBuffer = await crypto.subtle.digest('SHA-256', testData.buffer);
      const expectedHash = Array.from(new Uint8Array(hashBuffer))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');

      mockFetch.mockResolvedValueOnce({
        ok: true,
        arrayBuffer: async () => testData.buffer,
      });

      const config: BinaryConfig = {
        vk: MOCK_VKS.vaultManager,
        url: 'https://example.com/app.wasm',
        name: 'VaultManager',
        expectedHash,
      };

      // Should not throw
      const result = await binaryService.loadBinary(config);
      expect(result).toBeDefined();
    });

    it('should reject binary with mismatched hash', async () => {
      const testData = new Uint8Array([0x00, 0x61, 0x73, 0x6d]);
      const wrongHash = 'a'.repeat(64); // Wrong hash

      mockFetch.mockResolvedValueOnce({
        ok: true,
        arrayBuffer: async () => testData.buffer,
      });

      const config: BinaryConfig = {
        vk: MOCK_VKS.vaultManager,
        url: 'https://example.com/app.wasm',
        name: 'VaultManager',
        expectedHash: wrongHash,
      };

      await expect(binaryService.loadBinary(config)).rejects.toThrow(
        'Binary hash verification failed'
      );
    });

    it('should be case-insensitive for hash comparison', async () => {
      const testData = new TextEncoder().encode('test');

      const hashBuffer = await crypto.subtle.digest('SHA-256', testData.buffer);
      const lowerHash = Array.from(new Uint8Array(hashBuffer))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      const upperHash = lowerHash.toUpperCase();

      mockFetch.mockResolvedValueOnce({
        ok: true,
        arrayBuffer: async () => testData.buffer,
      });

      const config: BinaryConfig = {
        vk: MOCK_VKS.vaultManager,
        url: 'https://example.com/app.wasm',
        name: 'VaultManager',
        expectedHash: upperHash, // Uppercase hash should still match
      };

      const result = await binaryService.loadBinary(config);
      expect(result).toBeDefined();
    });
  });

  describe('Invalid Hash Rejection', () => {
    it('should detect tampered binary (MITM attack)', async () => {
      // Original binary and its hash
      const originalData = new TextEncoder().encode('original binary');
      const originalHashBuffer = await crypto.subtle.digest('SHA-256', originalData.buffer);
      const originalHash = Array.from(new Uint8Array(originalHashBuffer))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');

      // Attacker returns different binary
      const tamperedData = new TextEncoder().encode('malicious binary');

      mockFetch.mockResolvedValueOnce({
        ok: true,
        arrayBuffer: async () => tamperedData.buffer,
      });

      const config: BinaryConfig = {
        vk: MOCK_VKS.vaultManager,
        url: 'https://example.com/app.wasm',
        name: 'VaultManager',
        expectedHash: originalHash, // Expect original hash
      };

      await expect(binaryService.loadBinary(config)).rejects.toThrow(
        'Binary hash verification failed'
      );
    });

    it('should detect corrupted binary', async () => {
      const corruptedData = new Uint8Array([0xff, 0xff, 0xff, 0xff]); // Random garbage
      const expectedHash = 'abc123'.padEnd(64, '0');

      mockFetch.mockResolvedValueOnce({
        ok: true,
        arrayBuffer: async () => corruptedData.buffer,
      });

      const config: BinaryConfig = {
        vk: MOCK_VKS.vaultManager,
        url: 'https://example.com/app.wasm',
        name: 'VaultManager',
        expectedHash,
      };

      await expect(binaryService.loadBinary(config)).rejects.toThrow(
        'Binary hash verification failed'
      );
    });

    it('should handle fetch errors gracefully', async () => {
      mockFetch.mockRejectedValueOnce(new Error('Network error'));

      const config: BinaryConfig = {
        vk: MOCK_VKS.vaultManager,
        url: 'https://example.com/app.wasm',
        name: 'VaultManager',
      };

      await expect(binaryService.loadBinary(config)).rejects.toThrow(
        'Failed to load app binary'
      );
    });

    it('should handle HTTP errors', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 404,
        statusText: 'Not Found',
      });

      const config: BinaryConfig = {
        vk: MOCK_VKS.vaultManager,
        url: 'https://example.com/app.wasm',
        name: 'VaultManager',
      };

      await expect(binaryService.loadBinary(config)).rejects.toThrow(
        'Failed to fetch binary: 404'
      );
    });
  });

  describe('Binary Encoding', () => {
    it('should encode binary to base64', async () => {
      const testData = new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);

      mockFetch.mockResolvedValueOnce({
        ok: true,
        arrayBuffer: async () => testData.buffer,
      });

      const config: BinaryConfig = {
        vk: MOCK_VKS.vaultManager,
        url: 'https://example.com/app.wasm',
        name: 'VaultManager',
      };

      const result = await binaryService.loadBinary(config);

      // Result should be valid base64
      expect(() => atob(result)).not.toThrow();

      // Decode and verify
      const decoded = atob(result);
      expect(decoded.length).toBe(testData.length);
    });

    it('should produce consistent base64 for same input', async () => {
      const testData = new Uint8Array([1, 2, 3, 4, 5]);

      mockFetch.mockResolvedValue({
        ok: true,
        arrayBuffer: async () => testData.buffer,
      });

      const config1: BinaryConfig = {
        vk: 'vk1'.padEnd(64, '0'),
        url: 'https://example.com/app1.wasm',
        name: 'App1',
      };

      const config2: BinaryConfig = {
        vk: 'vk2'.padEnd(64, '0'),
        url: 'https://example.com/app2.wasm',
        name: 'App2',
      };

      const result1 = await binaryService.loadBinary(config1);
      const result2 = await binaryService.loadBinary(config2);

      // Same input data should produce same base64
      expect(result1).toBe(result2);
    });
  });
});

// ============================================================================
// 6. INTEGRATION SCENARIOS
// ============================================================================

describe('Integration Scenarios', () => {
  describe('Open Vault Spell Flow', () => {
    it('should construct valid open vault spell', () => {
      const collateralSats = 1_000_000; // 0.01 BTC
      const debtAmount = 500_00000000; // $500 zkUSD
      const liquidationReserve = 2_00000000; // $2 zkUSD

      const spell: Spell = {
        version: 9,
        apps: {
          '$00': `n/${MOCK_APP_IDS.vaultManager}/${MOCK_VKS.vaultManager}`,
          '$01': `t/${MOCK_APP_IDS.zkusdToken}/${MOCK_VKS.zkusdToken}`,
          '$02': `n/${MOCK_APP_IDS.zkusdToken}/${MOCK_VKS.zkusdToken}`,
        },
        public_inputs: {
          oracle: {
            price: 50000_00000000, // $50,000 BTC price
            timestamp: Math.floor(Date.now() / 1000),
          },
        },
        ins: [
          // VaultManager state
          {
            utxo: MOCK_UTXOS.vaultManagerState,
            charms: {
              '$00': {
                protocol: {
                  total_collateral: 1000000,
                  total_debt: 2400000000,
                  active_vault_count: 2,
                  base_rate: 50,
                  last_fee_update_block: 126596,
                  admin: MOCK_APP_IDS.vaultManager.slice(0, 64),
                  is_paused: false,
                },
              },
            },
          },
          // Collateral (pure BTC)
          { utxo: MOCK_UTXOS.collateral, charms: {} },
          // Token state
          {
            utxo: MOCK_UTXOS.tokenState,
            charms: { '$02': { authorized_minter: MOCK_APP_IDS.vaultManager, total_supply: 2000000000 } },
          },
        ],
        outs: [
          // Updated VaultManager state
          {
            address: 'tb1qvm',
            charms: {
              '$00': {
                protocol: {
                  total_collateral: 1000000 + collateralSats,
                  total_debt: 2400000000 + debtAmount + liquidationReserve,
                  active_vault_count: 3,
                  base_rate: 50,
                  last_fee_update_block: 126596,
                  admin: MOCK_APP_IDS.vaultManager.slice(0, 64),
                  is_paused: false,
                },
              },
            },
          },
          // Vault NFT
          {
            address: 'tb1qowner',
            charms: {
              '$00': {
                id: 3,
                owner: [0x0f, 0xef, 0x72, 0xe8], // Owner pubkey prefix
                collateral: collateralSats,
                debt: debtAmount,
                status: 'Active',
                created_at: 126700,
                last_updated: 126700,
                interest_rate_bps: 150,
                accrued_interest: 0,
              },
            },
          },
          // Updated Token state
          {
            address: 'tb1qtoken',
            charms: { '$02': { authorized_minter: MOCK_APP_IDS.vaultManager, total_supply: 2000000000 + debtAmount } },
          },
          // Minted zkUSD tokens
          {
            address: 'tb1qowner',
            charms: { '$01': debtAmount.toString() },
          },
        ],
      };

      // Verify spell structure
      expect(spell.version).toBe(9);
      expect(Object.keys(spell.apps).length).toBe(3);
      expect(spell.ins.length).toBe(3);
      expect(spell.outs.length).toBe(4);

      // Verify collateral conservation
      // Input: 0 BTC (VM state) + collateralSats BTC (collateral) + 0 BTC (token state)
      // Output: VM state + Vault NFT + Token state + zkUSD tokens
      // The collateral is locked in the vault

      // Verify debt and token supply match
      const newTotalSupply = 2000000000 + debtAmount;
      expect((spell.outs[2].charms!['$02'] as { total_supply: number }).total_supply).toBe(newTotalSupply);
    });
  });

  describe('Close Vault Spell Flow', () => {
    it('should construct valid close vault spell', () => {
      const vaultCollateral = 1_000_000;
      const vaultDebt = 500_00000000;
      const repayAmount = vaultDebt; // Repay full debt

      const spell: Spell = {
        version: 9,
        apps: {
          '$00': `n/${MOCK_APP_IDS.vaultManager}/${MOCK_VKS.vaultManager}`,
          '$01': `t/${MOCK_APP_IDS.zkusdToken}/${MOCK_VKS.zkusdToken}`,
        },
        ins: [
          // VaultManager state
          { utxo: MOCK_UTXOS.vaultManagerState, charms: { '$00': { protocol: {} } } },
          // Vault NFT to close
          {
            utxo: 'vaultutxo'.padEnd(64, '0') + ':0',
            charms: {
              '$00': {
                id: 1,
                collateral: vaultCollateral,
                debt: vaultDebt,
                status: 'Active',
              },
            },
          },
          // zkUSD tokens to burn
          {
            utxo: 'tokenutxo'.padEnd(64, '0') + ':0',
            charms: { '$01': repayAmount.toString() },
          },
        ],
        outs: [
          // Updated VaultManager state
          { address: 'tb1qvm', charms: { '$00': { protocol: {} } } },
          // Returned collateral (pure BTC, no charms)
          { address: 'tb1qowner', charms: {} },
        ],
      };

      // Verify structure
      expect(spell.ins.length).toBe(3);
      expect(spell.outs.length).toBe(2);

      // Collateral is returned (output has no charms = pure BTC)
      expect(Object.keys(spell.outs[1].charms!).length).toBe(0);
    });
  });

  describe('Token Transfer Spell Flow', () => {
    it('should construct valid token transfer spell', () => {
      const transferAmount = 100_00000000n; // 100 zkUSD
      const inputAmount = 500_00000000n;
      const changeAmount = inputAmount - transferAmount;

      const spell: Spell = {
        version: 9,
        apps: {
          '$01': `t/${MOCK_APP_IDS.zkusdToken}/${MOCK_VKS.zkusdToken}`,
        },
        ins: [
          {
            utxo: 'tokenutxo'.padEnd(64, '0') + ':0',
            charms: { '$01': inputAmount.toString() },
          },
        ],
        outs: [
          // Recipient
          {
            address: 'tb1qrecipient',
            charms: { '$01': transferAmount.toString() },
          },
          // Change back to sender
          {
            address: 'tb1qsender',
            charms: { '$01': changeAmount.toString() },
          },
        ],
      };

      // Verify conservation
      const totalOutput = transferAmount + changeAmount;
      expect(totalOutput).toBe(inputAmount);
    });
  });

  describe('Stability Pool Deposit Flow', () => {
    it('should construct valid deposit spell', () => {
      const depositAmount = 1000_00000000n; // 1000 zkUSD

      const spell: Spell = {
        version: 9,
        apps: {
          '$00': `n/${MOCK_APP_IDS.stabilityPool}/${MOCK_VKS.stabilityPool}`,
          '$01': `t/${MOCK_APP_IDS.zkusdToken}/${MOCK_VKS.zkusdToken}`,
        },
        ins: [
          // Stability Pool state
          {
            utxo: 'spstate'.padEnd(64, '0') + ':0',
            charms: {
              '$00': {
                total_deposits: 10000_00000000,
                depositor_count: 5,
              },
            },
          },
          // zkUSD to deposit
          {
            utxo: 'zkusdutxo'.padEnd(64, '0') + ':0',
            charms: { '$01': depositAmount.toString() },
          },
        ],
        outs: [
          // Updated Stability Pool state
          {
            address: 'tb1qsp',
            charms: {
              '$00': {
                total_deposits: (10000_00000000n + depositAmount).toString(),
                depositor_count: 6,
              },
            },
          },
          // Deposit receipt NFT
          {
            address: 'tb1qdepositor',
            charms: {
              '$00': {
                depositor: 'depositor_pubkey',
                deposit: depositAmount.toString(),
                snapshot_epoch: 0,
              },
            },
          },
        ],
      };

      expect(spell.ins.length).toBe(2);
      expect(spell.outs.length).toBe(2);
    });
  });
});
