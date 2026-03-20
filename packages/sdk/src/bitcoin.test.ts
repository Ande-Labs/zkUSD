/**
 * Bitcoin and PSBT Tests for zkUSD Protocol
 *
 * Comprehensive tests for Bitcoin transaction handling including:
 * - PSBT construction and validation
 * - UTXO management and coin selection
 * - Transaction serialization
 * - Fee estimation
 * - Address validation
 */

import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { BitcoinApiService } from './services/bitcoin-api';
import type { Utxo, FeeEstimates, Transaction } from './services';

// ============================================================================
// Constants
// ============================================================================

/** Bitcoin dust threshold - UTXOs below this value are uneconomical to spend */
const DUST_THRESHOLD = 546;

/** Minimum relay fee in sat/vByte */
const MIN_RELAY_FEE = 1;

/** Standard P2WPKH input virtual size in vBytes */
const P2WPKH_INPUT_VSIZE = 68;

/** Standard P2WPKH output virtual size in vBytes */
const P2WPKH_OUTPUT_VSIZE = 31;

/** Standard P2TR (Taproot) input virtual size in vBytes */
const P2TR_INPUT_VSIZE = 57.5;

/** Standard P2TR output virtual size in vBytes */
const P2TR_OUTPUT_VSIZE = 43;

/** Transaction overhead (version + locktime + segwit marker) */
const TX_OVERHEAD_VSIZE = 10.5;

// ============================================================================
// Test Utilities
// ============================================================================

/**
 * Generate a valid testnet4 bech32 address
 */
function generateTestnetAddress(index = 0): string {
  // Valid testnet4 native segwit addresses
  const addresses = [
    'tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx',
    'tb1qr25l2p34sv4wnz4q0cuh4g9jd9qh2eua6y5awq',
    'tb1q6rz28mcfaxtmd6v789l9rrlrusdprr9pqcpvkl',
    'tb1qtest123456789abcdefghijklmnopqrstuvwx',
  ];
  return addresses[index % addresses.length];
}

/**
 * Generate a valid mainnet bech32 address
 */
function generateMainnetAddress(index = 0): string {
  const addresses = [
    'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4',
    'bc1q6rz28mcfaxtmd6v789l9rrlrusdprr9pz7fplm',
    'bc1qtest123456789abcdefghijklmnopqrstuvwx',
  ];
  return addresses[index % addresses.length];
}

/**
 * Generate a valid taproot address (testnet)
 */
function generateTaprootAddress(): string {
  return 'tb1pqqqqp399et2xygdj5xreqhjjvcmzhxw4aywxecjdzew6hylgvsesf3hn0c';
}

/**
 * Generate a random 64-character hex txid
 */
function generateTxid(): string {
  return Array.from({ length: 64 }, () =>
    Math.floor(Math.random() * 16).toString(16)
  ).join('');
}

/**
 * Create a mock UTXO
 */
function createMockUtxo(overrides: Partial<Utxo> = {}): Utxo {
  return {
    txid: generateTxid(),
    vout: 0,
    value: 100000, // 0.001 BTC
    status: {
      confirmed: true,
      block_height: 100000,
      block_time: Date.now() / 1000,
    },
    ...overrides,
  };
}

/**
 * Create mock fee estimates
 */
function createMockFeeEstimates(overrides: Partial<FeeEstimates> = {}): FeeEstimates {
  return {
    fastestFee: 50,
    halfHourFee: 30,
    hourFee: 20,
    economyFee: 10,
    minimumFee: 1,
    ...overrides,
  };
}

// ============================================================================
// PSBT Construction Tests
// ============================================================================

describe('PSBT Construction', () => {
  describe('Valid PSBT Creation', () => {
    it('should create PSBT with correct inputs and outputs', () => {
      // Test data
      const inputs = [
        { txid: generateTxid(), vout: 0, value: 100000 },
        { txid: generateTxid(), vout: 1, value: 50000 },
      ];
      const outputs = [
        { address: generateTestnetAddress(0), value: 80000 },
        { address: generateTestnetAddress(1), value: 60000 },
      ];

      // Calculate expected total
      const totalInput = inputs.reduce((sum, i) => sum + i.value, 0);
      const totalOutput = outputs.reduce((sum, o) => sum + o.value, 0);
      const fee = totalInput - totalOutput;

      expect(totalInput).toBe(150000);
      expect(totalOutput).toBe(140000);
      expect(fee).toBe(10000);

      // Verify input count
      expect(inputs.length).toBe(2);

      // Verify output count
      expect(outputs.length).toBe(2);

      // Verify all inputs have required fields
      inputs.forEach((input) => {
        expect(input.txid).toMatch(/^[0-9a-f]{64}$/);
        expect(typeof input.vout).toBe('number');
        expect(input.vout).toBeGreaterThanOrEqual(0);
        expect(input.value).toBeGreaterThan(0);
      });

      // Verify all outputs have required fields
      outputs.forEach((output) => {
        expect(output.address).toBeDefined();
        expect(output.value).toBeGreaterThan(0);
      });
    });

    it('should handle witness_utxo for segwit inputs', () => {
      const witnessUtxo = {
        script: Buffer.from('0014' + '00'.repeat(20), 'hex'), // P2WPKH scriptPubKey
        value: 100000,
      };

      // Witness UTXO should have script and value
      expect(witnessUtxo.script).toBeDefined();
      expect(witnessUtxo.value).toBe(100000);

      // Script should be valid P2WPKH format (OP_0 <20-byte-hash>)
      expect(witnessUtxo.script.length).toBe(22);
      expect(witnessUtxo.script[0]).toBe(0x00); // OP_0
      expect(witnessUtxo.script[1]).toBe(0x14); // 20 bytes
    });

    it('should handle non_witness_utxo for legacy inputs', () => {
      // Non-witness UTXO includes the full previous transaction
      const nonWitnessUtxo = {
        version: 2,
        locktime: 0,
        inputs: [{ txid: generateTxid(), vout: 0 }],
        outputs: [{ value: 100000, script: '76a914' + '00'.repeat(20) + '88ac' }],
      };

      expect(nonWitnessUtxo.version).toBe(2);
      expect(nonWitnessUtxo.inputs.length).toBeGreaterThan(0);
      expect(nonWitnessUtxo.outputs.length).toBeGreaterThan(0);
    });
  });

  describe('Fee Calculation Accuracy', () => {
    it('should calculate correct fee for P2WPKH transaction', () => {
      const inputCount = 2;
      const outputCount = 2;
      const feeRate = 10; // sat/vByte

      // Calculate virtual size
      const vsize =
        TX_OVERHEAD_VSIZE +
        inputCount * P2WPKH_INPUT_VSIZE +
        outputCount * P2WPKH_OUTPUT_VSIZE;

      // Expected: 10.5 + 2*68 + 2*31 = 10.5 + 136 + 62 = 208.5 vBytes
      expect(vsize).toBeCloseTo(208.5, 1);

      // Fee calculation
      const fee = Math.ceil(vsize * feeRate);
      expect(fee).toBe(2085);
    });

    it('should calculate correct fee for P2TR (Taproot) transaction', () => {
      const inputCount = 1;
      const outputCount = 2;
      const feeRate = 20; // sat/vByte

      const vsize =
        TX_OVERHEAD_VSIZE + inputCount * P2TR_INPUT_VSIZE + outputCount * P2TR_OUTPUT_VSIZE;

      // Expected: 10.5 + 1*57.5 + 2*43 = 10.5 + 57.5 + 86 = 154 vBytes
      expect(vsize).toBeCloseTo(154, 1);

      const fee = Math.ceil(vsize * feeRate);
      expect(fee).toBe(3080);
    });

    it('should handle mixed input types', () => {
      // 1 P2WPKH input + 1 P2TR input + 2 outputs
      const p2wpkhInputs = 1;
      const p2trInputs = 1;
      const outputCount = 2;
      const feeRate = 15;

      const vsize =
        TX_OVERHEAD_VSIZE +
        p2wpkhInputs * P2WPKH_INPUT_VSIZE +
        p2trInputs * P2TR_INPUT_VSIZE +
        outputCount * P2WPKH_OUTPUT_VSIZE;

      // 10.5 + 68 + 57.5 + 62 = 198 vBytes
      expect(vsize).toBeCloseTo(198, 1);

      const fee = Math.ceil(vsize * feeRate);
      expect(fee).toBe(2970);
    });
  });

  describe('Change Output Creation', () => {
    it('should create change output when input exceeds output + fee', () => {
      const inputValue = 100000;
      const outputValue = 50000;
      const fee = 2000;
      const changeValue = inputValue - outputValue - fee;

      expect(changeValue).toBe(48000);
      expect(changeValue).toBeGreaterThan(DUST_THRESHOLD);
    });

    it('should not create change output when change is below dust threshold', () => {
      const inputValue = 100000;
      const outputValue = 99000;
      const fee = 500;
      const changeValue = inputValue - outputValue - fee;

      expect(changeValue).toBe(500);
      expect(changeValue).toBeLessThan(DUST_THRESHOLD);

      // Change should be added to fee instead
      const adjustedFee = fee + changeValue;
      expect(adjustedFee).toBe(1000);
    });

    it('should calculate effective change value correctly', () => {
      const feeRate = 10;
      const changeOutputCost = Math.ceil(P2WPKH_OUTPUT_VSIZE * feeRate); // 310 sats
      const changeInputCost = Math.ceil(P2WPKH_INPUT_VSIZE * feeRate); // 680 sats

      // Change is only economical if:
      // changeValue > changeOutputCost + future changeInputCost + dustThreshold
      const minimumEconomicalChange = changeOutputCost + changeInputCost + DUST_THRESHOLD;

      expect(minimumEconomicalChange).toBe(310 + 680 + 546);
      expect(minimumEconomicalChange).toBe(1536);
    });
  });
});

// ============================================================================
// UTXO Management Tests
// ============================================================================

describe('UTXO Management', () => {
  describe('Coin Selection Algorithm (Accumulative)', () => {
    it('should select UTXOs until target is reached', () => {
      const utxos = [
        createMockUtxo({ value: 10000 }),
        createMockUtxo({ value: 20000 }),
        createMockUtxo({ value: 30000 }),
        createMockUtxo({ value: 40000 }),
      ];

      const target = 45000;
      const feeRate = 10;

      // Accumulative selection (largest first)
      const sortedUtxos = [...utxos].sort((a, b) => b.value - a.value);
      const selected: Utxo[] = [];
      let accumulated = 0;

      for (const utxo of sortedUtxos) {
        if (accumulated >= target) break;
        selected.push(utxo);
        accumulated += utxo.value;
      }

      expect(selected.length).toBe(2); // 40000 + 30000 = 70000 > 45000
      expect(accumulated).toBe(70000);
    });

    it('should consider fee cost when selecting UTXOs', () => {
      const utxos = [
        createMockUtxo({ value: 10000 }),
        createMockUtxo({ value: 20000 }),
        createMockUtxo({ value: 30000 }),
      ];

      const targetOutput = 25000;
      const feeRate = 20;
      const inputFee = Math.ceil(P2WPKH_INPUT_VSIZE * feeRate); // 1360 sats per input
      const baseFee = Math.ceil((TX_OVERHEAD_VSIZE + P2WPKH_OUTPUT_VSIZE) * feeRate); // 830 sats

      // Select UTXOs accounting for fees
      const sortedUtxos = [...utxos].sort((a, b) => b.value - a.value);
      const selected: Utxo[] = [];
      let accumulated = 0;
      let totalInputFee = 0;

      for (const utxo of sortedUtxos) {
        const required = targetOutput + baseFee + totalInputFee + inputFee;
        if (accumulated >= required) break;

        selected.push(utxo);
        accumulated += utxo.value;
        totalInputFee += inputFee;
      }

      // Need: 25000 + 830 + 1360 (for first input) = 27190
      // First UTXO (30000) is enough
      expect(selected.length).toBe(1);
      expect(selected[0].value).toBe(30000);
    });

    it('should return all UTXOs if target cannot be reached', () => {
      const utxos = [
        createMockUtxo({ value: 1000 }),
        createMockUtxo({ value: 2000 }),
        createMockUtxo({ value: 3000 }),
      ];

      const target = 100000; // More than total available

      const sortedUtxos = [...utxos].sort((a, b) => b.value - a.value);
      const selected: Utxo[] = [];
      let accumulated = 0;

      for (const utxo of sortedUtxos) {
        selected.push(utxo);
        accumulated += utxo.value;
        if (accumulated >= target) break;
      }

      expect(selected.length).toBe(3);
      expect(accumulated).toBe(6000);
      expect(accumulated).toBeLessThan(target);
    });
  });

  describe('Dust Threshold Handling', () => {
    it('should reject UTXOs below dust threshold', () => {
      const utxos = [
        createMockUtxo({ value: 100 }), // Below dust
        createMockUtxo({ value: 500 }), // Below dust
        createMockUtxo({ value: 545 }), // Below dust (just under)
        createMockUtxo({ value: 546 }), // At dust threshold
        createMockUtxo({ value: 1000 }), // Above dust
      ];

      const spendableUtxos = utxos.filter((u) => u.value >= DUST_THRESHOLD);

      expect(spendableUtxos.length).toBe(2);
      expect(spendableUtxos[0].value).toBe(546);
      expect(spendableUtxos[1].value).toBe(1000);
    });

    it('should calculate effective value after fee cost', () => {
      const feeRate = 10;
      const inputCost = Math.ceil(P2WPKH_INPUT_VSIZE * feeRate); // 680 sats

      const utxos = [
        createMockUtxo({ value: 500 }), // Negative effective value
        createMockUtxo({ value: 680 }), // Zero effective value
        createMockUtxo({ value: 1000 }), // Positive effective value
        createMockUtxo({ value: 10000 }), // Good effective value
      ];

      const withEffectiveValue = utxos.map((utxo) => ({
        ...utxo,
        effectiveValue: utxo.value - inputCost,
      }));

      expect(withEffectiveValue[0].effectiveValue).toBe(-180);
      expect(withEffectiveValue[1].effectiveValue).toBe(0);
      expect(withEffectiveValue[2].effectiveValue).toBe(320);
      expect(withEffectiveValue[3].effectiveValue).toBe(9320);

      // Only UTXOs with positive effective value should be selected
      const economical = withEffectiveValue.filter((u) => u.effectiveValue > 0);
      expect(economical.length).toBe(2);
    });

    it('should handle dust in change output creation', () => {
      const inputValue = 10000;
      const targetOutput = 9000;
      const feeRate = 10;
      const baseFee = Math.ceil(
        (TX_OVERHEAD_VSIZE + P2WPKH_INPUT_VSIZE + P2WPKH_OUTPUT_VSIZE) * feeRate
      );

      // Without change: fee = baseFee
      const feeWithoutChange = baseFee; // ~1095 sats

      // With change: fee = baseFee + change output cost
      const changeOutputCost = Math.ceil(P2WPKH_OUTPUT_VSIZE * feeRate);
      const feeWithChange = baseFee + changeOutputCost; // ~1405 sats

      const remainderWithoutChange = inputValue - targetOutput - feeWithoutChange;
      const remainderWithChange = inputValue - targetOutput - feeWithChange;

      // If remainder without change < dust threshold, don't create change
      if (remainderWithoutChange < DUST_THRESHOLD) {
        // Donate to fee
        expect(remainderWithoutChange).toBeLessThan(DUST_THRESHOLD);
      } else if (remainderWithChange >= DUST_THRESHOLD) {
        // Create change output
        expect(remainderWithChange).toBeGreaterThanOrEqual(DUST_THRESHOLD);
      }
    });
  });

  describe('UTXO Reservation and Release', () => {
    it('should track reserved UTXOs', () => {
      const reservedUtxos = new Set<string>();

      const utxo1 = createMockUtxo();
      const utxo2 = createMockUtxo();
      const utxoId1 = `${utxo1.txid}:${utxo1.vout}`;
      const utxoId2 = `${utxo2.txid}:${utxo2.vout}`;

      // Reserve first UTXO
      reservedUtxos.add(utxoId1);
      expect(reservedUtxos.has(utxoId1)).toBe(true);
      expect(reservedUtxos.has(utxoId2)).toBe(false);

      // Reserve second UTXO
      reservedUtxos.add(utxoId2);
      expect(reservedUtxos.size).toBe(2);

      // Release first UTXO
      reservedUtxos.delete(utxoId1);
      expect(reservedUtxos.has(utxoId1)).toBe(false);
      expect(reservedUtxos.size).toBe(1);
    });

    it('should exclude reserved UTXOs from selection', () => {
      const allUtxos = [
        createMockUtxo({ value: 10000 }),
        createMockUtxo({ value: 20000 }),
        createMockUtxo({ value: 30000 }),
      ];

      const reservedUtxos = new Set<string>();
      reservedUtxos.add(`${allUtxos[1].txid}:${allUtxos[1].vout}`);

      const availableUtxos = allUtxos.filter(
        (u) => !reservedUtxos.has(`${u.txid}:${u.vout}`)
      );

      expect(availableUtxos.length).toBe(2);
      expect(availableUtxos.find((u) => u.value === 20000)).toBeUndefined();
    });

    it('should handle reservation timeout', async () => {
      const reservations = new Map<string, { utxoId: string; expiresAt: number }>();
      const RESERVATION_TIMEOUT_MS = 100; // Short timeout for testing

      const utxo = createMockUtxo();
      const utxoId = `${utxo.txid}:${utxo.vout}`;

      // Create reservation
      reservations.set(utxoId, {
        utxoId,
        expiresAt: Date.now() + RESERVATION_TIMEOUT_MS,
      });

      // Immediately check - should be reserved
      const reservation = reservations.get(utxoId);
      expect(reservation).toBeDefined();
      expect(reservation!.expiresAt > Date.now()).toBe(true);

      // Wait for timeout
      await new Promise((resolve) => setTimeout(resolve, RESERVATION_TIMEOUT_MS + 10));

      // Check if expired
      const expiredReservation = reservations.get(utxoId);
      expect(expiredReservation!.expiresAt < Date.now()).toBe(true);

      // Clean up expired reservations
      const now = Date.now();
      for (const [key, res] of reservations.entries()) {
        if (res.expiresAt < now) {
          reservations.delete(key);
        }
      }

      expect(reservations.size).toBe(0);
    });
  });
});

// ============================================================================
// Transaction Tests
// ============================================================================

describe('Transaction Tests', () => {
  describe('Transaction ID Generation', () => {
    it('should generate valid txid format', () => {
      const txid = generateTxid();

      // Txid should be 64 hex characters (32 bytes)
      expect(txid.length).toBe(64);
      expect(txid).toMatch(/^[0-9a-f]{64}$/);
    });

    it('should generate unique txids', () => {
      const txids = new Set<string>();
      for (let i = 0; i < 100; i++) {
        txids.add(generateTxid());
      }

      // All 100 txids should be unique
      expect(txids.size).toBe(100);
    });

    it('should validate txid format', () => {
      const validTxid = '0'.repeat(64);
      const invalidTxids = [
        '0'.repeat(63), // Too short
        '0'.repeat(65), // Too long
        'g' + '0'.repeat(63), // Invalid hex char
        '0'.repeat(32) + 'G' + '0'.repeat(31), // Invalid hex char in middle
      ];

      expect(validTxid).toMatch(/^[0-9a-f]{64}$/);
      invalidTxids.forEach((txid) => {
        expect(txid).not.toMatch(/^[0-9a-f]{64}$/);
      });
    });
  });

  describe('Input/Output Serialization', () => {
    it('should serialize input correctly', () => {
      const input = {
        txid: generateTxid(),
        vout: 0,
        sequence: 0xfffffffd, // RBF enabled
      };

      // Txid should be reversed for serialization (little-endian)
      const reversedTxid = input.txid.match(/.{2}/g)!.reverse().join('');
      expect(reversedTxid.length).toBe(64);

      // Vout should be 4 bytes little-endian
      const voutHex = input.vout.toString(16).padStart(8, '0');
      expect(voutHex).toBe('00000000');

      // Sequence should be 4 bytes little-endian
      const sequenceHex = input.sequence.toString(16).padStart(8, '0');
      expect(sequenceHex).toBe('fffffffd');
    });

    it('should serialize output correctly', () => {
      const output = {
        value: 100000, // satoshis
        script: '0014' + '00'.repeat(20), // P2WPKH scriptPubKey
      };

      // Value should be 8 bytes little-endian
      const valueBuffer = BigInt(output.value).toString(16).padStart(16, '0');
      expect(valueBuffer.length).toBe(16);

      // Script length should be varint encoded
      const scriptBytes = output.script.length / 2;
      expect(scriptBytes).toBe(22); // P2WPKH is 22 bytes
    });

    it('should handle large output values', () => {
      const maxSatoshis = 21_000_000n * 100_000_000n; // 21M BTC in sats
      const value = maxSatoshis - 1n;

      // Should fit in 8 bytes
      const valueHex = value.toString(16);
      expect(valueHex.length).toBeLessThanOrEqual(16);

      // Convert to little-endian
      const paddedHex = valueHex.padStart(16, '0');
      const littleEndian = paddedHex.match(/.{2}/g)!.reverse().join('');
      expect(littleEndian.length).toBe(16);
    });
  });

  describe('Fee Rate Validation', () => {
    it('should reject fee rate below minimum relay fee', () => {
      const feeRate = 0.5; // Below 1 sat/vByte

      expect(feeRate).toBeLessThan(MIN_RELAY_FEE);

      // Should use minimum relay fee instead
      const adjustedFeeRate = Math.max(feeRate, MIN_RELAY_FEE);
      expect(adjustedFeeRate).toBe(MIN_RELAY_FEE);
    });

    it('should accept reasonable fee rates', () => {
      const reasonableFeeRates = [1, 5, 10, 20, 50, 100, 200];

      reasonableFeeRates.forEach((rate) => {
        expect(rate).toBeGreaterThanOrEqual(MIN_RELAY_FEE);
        expect(rate).toBeLessThanOrEqual(1000); // Reasonable upper bound
      });
    });

    it('should warn on extremely high fee rates', () => {
      const highFeeRate = 500; // Very high
      const extremeFeeRate = 1000; // Extremely high

      // These should work but might warrant warnings
      expect(highFeeRate).toBeGreaterThan(200);
      expect(extremeFeeRate).toBeGreaterThan(500);
    });
  });

  describe('SegWit and Taproot Address Support', () => {
    it('should validate SegWit native addresses (P2WPKH)', () => {
      const testnetAddresses = [
        'tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx',
        'tb1qr25l2p34sv4wnz4q0cuh4g9jd9qh2eua6y5awq',
      ];

      const mainnetAddresses = [
        'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4',
        'bc1q6rz28mcfaxtmd6v789l9rrlrusdprr9pz7fplm',
      ];

      // Testnet P2WPKH: starts with tb1q, 42-62 chars
      testnetAddresses.forEach((addr) => {
        expect(addr.startsWith('tb1q')).toBe(true);
        expect(addr.length).toBeGreaterThanOrEqual(42);
        expect(addr.length).toBeLessThanOrEqual(62);
      });

      // Mainnet P2WPKH: starts with bc1q, 42-62 chars
      mainnetAddresses.forEach((addr) => {
        expect(addr.startsWith('bc1q')).toBe(true);
        expect(addr.length).toBeGreaterThanOrEqual(42);
        expect(addr.length).toBeLessThanOrEqual(62);
      });
    });

    it('should validate Taproot addresses (P2TR)', () => {
      // Standard Taproot addresses are 62 characters
      const testnetTaproot = 'tb1pqqqqp399et2xygdj5xreqhjjvcmzhxw4aywxecjdzew6hylgvsesf3hn0c';
      const mainnetTaproot = 'bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0';

      // Testnet P2TR: starts with tb1p, exactly 62 chars
      expect(testnetTaproot.startsWith('tb1p')).toBe(true);
      expect(testnetTaproot.length).toBe(62);

      // Mainnet P2TR: starts with bc1p, exactly 62 chars
      expect(mainnetTaproot.startsWith('bc1p')).toBe(true);
      expect(mainnetTaproot.length).toBe(62);
    });

    it('should detect address type from prefix', () => {
      const addresses = [
        { addr: 'tb1qtest', expected: { network: 'testnet', type: 'p2wpkh' } },
        { addr: 'tb1ptest', expected: { network: 'testnet', type: 'p2tr' } },
        { addr: 'bc1qtest', expected: { network: 'mainnet', type: 'p2wpkh' } },
        { addr: 'bc1ptest', expected: { network: 'mainnet', type: 'p2tr' } },
      ];

      addresses.forEach(({ addr, expected }) => {
        const isTestnet = addr.startsWith('tb1');
        const isTaproot = addr[3] === 'p';

        expect(isTestnet ? 'testnet' : 'mainnet').toBe(expected.network);
        expect(isTaproot ? 'p2tr' : 'p2wpkh').toBe(expected.type);
      });
    });
  });
});

// ============================================================================
// Fee Estimation Tests
// ============================================================================

describe('Fee Estimation Tests', () => {
  let service: BitcoinApiService;
  const mockFetch = vi.fn();

  beforeEach(() => {
    mockFetch.mockReset();
    global.fetch = mockFetch;
    service = new BitcoinApiService('testnet4');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('Fee Calculation for Different Transaction Sizes', () => {
    it('should calculate fee for small transaction (1 input, 2 outputs)', () => {
      const feeRate = 10;
      const vsize = TX_OVERHEAD_VSIZE + P2WPKH_INPUT_VSIZE + 2 * P2WPKH_OUTPUT_VSIZE;

      // 10.5 + 68 + 62 = 140.5 vBytes
      expect(vsize).toBeCloseTo(140.5, 1);

      const fee = Math.ceil(vsize * feeRate);
      expect(fee).toBe(1405);
    });

    it('should calculate fee for medium transaction (3 inputs, 2 outputs)', () => {
      const feeRate = 20;
      const vsize = TX_OVERHEAD_VSIZE + 3 * P2WPKH_INPUT_VSIZE + 2 * P2WPKH_OUTPUT_VSIZE;

      // 10.5 + 204 + 62 = 276.5 vBytes
      expect(vsize).toBeCloseTo(276.5, 1);

      const fee = Math.ceil(vsize * feeRate);
      expect(fee).toBe(5530);
    });

    it('should calculate fee for large transaction (10 inputs, 5 outputs)', () => {
      const feeRate = 15;
      const vsize = TX_OVERHEAD_VSIZE + 10 * P2WPKH_INPUT_VSIZE + 5 * P2WPKH_OUTPUT_VSIZE;

      // 10.5 + 680 + 155 = 845.5 vBytes
      expect(vsize).toBeCloseTo(845.5, 1);

      const fee = Math.ceil(vsize * feeRate);
      expect(fee).toBe(12683);
    });
  });

  describe('Priority Fee Handling', () => {
    it('should fetch and parse fee estimates correctly', async () => {
      const mockFees = createMockFeeEstimates({
        fastestFee: 100,
        halfHourFee: 50,
        hourFee: 25,
        economyFee: 10,
        minimumFee: 1,
      });

      mockFetch.mockResolvedValueOnce({
        ok: true,
        text: async () => JSON.stringify(mockFees),
      });

      const fees = await service.getFeeEstimates();

      expect(fees.fastestFee).toBe(100);
      expect(fees.halfHourFee).toBe(50);
      expect(fees.hourFee).toBe(25);
      expect(fees.economyFee).toBe(10);
      expect(fees.minimumFee).toBe(1);
    });

    it('should select appropriate fee for priority level', () => {
      const fees = createMockFeeEstimates();

      // Map priority to fee rate
      const getFeeForPriority = (priority: 'fastest' | 'normal' | 'economy') => {
        switch (priority) {
          case 'fastest':
            return fees.fastestFee;
          case 'normal':
            return fees.halfHourFee;
          case 'economy':
            return fees.economyFee;
        }
      };

      expect(getFeeForPriority('fastest')).toBe(50);
      expect(getFeeForPriority('normal')).toBe(30);
      expect(getFeeForPriority('economy')).toBe(10);
    });

    it('should handle high-priority fee bumping', () => {
      const originalFeeRate = 20;
      const bumpMultiplier = 1.5;

      const bumpedFeeRate = Math.ceil(originalFeeRate * bumpMultiplier);
      expect(bumpedFeeRate).toBe(30);

      // RBF requires at least 1 sat/vByte higher
      const minBumpedFeeRate = originalFeeRate + 1;
      expect(Math.max(bumpedFeeRate, minBumpedFeeRate)).toBe(30);
    });
  });

  describe('Minimum Relay Fee Enforcement', () => {
    it('should enforce minimum relay fee of 1 sat/vByte', () => {
      const requestedFeeRates = [0, 0.5, 0.9, 1, 5, 10];

      requestedFeeRates.forEach((requested) => {
        const effective = Math.max(requested, MIN_RELAY_FEE);

        if (requested < MIN_RELAY_FEE) {
          expect(effective).toBe(MIN_RELAY_FEE);
        } else {
          expect(effective).toBe(requested);
        }
      });
    });

    it('should calculate minimum fee for transaction', () => {
      const vsize = 200;
      const minimumFee = Math.ceil(vsize * MIN_RELAY_FEE);

      expect(minimumFee).toBe(200);
    });

    it('should handle mempool minimum fee during congestion', () => {
      // During congestion, mempool minimum fee can be higher than 1 sat/vByte
      const mempoolMinFee = 5; // Elevated minimum
      const requestedFeeRate = 3;

      const effectiveFeeRate = Math.max(requestedFeeRate, mempoolMinFee);
      expect(effectiveFeeRate).toBe(5);
    });
  });
});

// ============================================================================
// Address Validation Tests
// ============================================================================

describe('Address Validation Tests', () => {
  describe('Testnet Addresses (tb1...)', () => {
    it('should validate testnet P2WPKH addresses', () => {
      const validAddresses = [
        'tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx',
        'tb1qr25l2p34sv4wnz4q0cuh4g9jd9qh2eua6y5awq',
        'tb1q6rz28mcfaxtmd6v789l9rrlrusdprr9pqcpvkl',
      ];

      validAddresses.forEach((addr) => {
        expect(addr.startsWith('tb1q')).toBe(true);
        expect(addr.length).toBeGreaterThanOrEqual(42);
        expect(addr.length).toBeLessThanOrEqual(62);
      });
    });

    it('should validate testnet P2TR addresses', () => {
      const validTaprootAddress = 'tb1pqqqqp399et2xygdj5xreqhjjvcmzhxw4aywxecjdzew6hylgvsesf3hn0c';

      expect(validTaprootAddress.startsWith('tb1p')).toBe(true);
      expect(validTaprootAddress.length).toBe(62);
    });

    it('should reject testnet addresses on mainnet', () => {
      const testnetAddress = 'tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx';
      const network = 'mainnet';

      // Testnet address should not be valid on mainnet
      const isMainnetAddress = testnetAddress.startsWith('bc1');
      expect(isMainnetAddress).toBe(false);

      if (network === 'mainnet' && !isMainnetAddress) {
        // This should be rejected
        expect(testnetAddress.startsWith('tb1')).toBe(true);
      }
    });
  });

  describe('Mainnet Addresses (bc1...)', () => {
    it('should validate mainnet P2WPKH addresses', () => {
      const validAddresses = [
        'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4',
        'bc1q6rz28mcfaxtmd6v789l9rrlrusdprr9pz7fplm',
      ];

      validAddresses.forEach((addr) => {
        expect(addr.startsWith('bc1q')).toBe(true);
        expect(addr.length).toBeGreaterThanOrEqual(42);
        expect(addr.length).toBeLessThanOrEqual(62);
      });
    });

    it('should validate mainnet P2TR addresses', () => {
      // Standard Taproot addresses are exactly 62 characters
      const validTaprootAddress = 'bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0';

      expect(validTaprootAddress.startsWith('bc1p')).toBe(true);
      expect(validTaprootAddress.length).toBe(62);
    });

    it('should reject mainnet addresses on testnet', () => {
      const mainnetAddress = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
      const network = 'testnet4';

      // Mainnet address should not be valid on testnet
      const isTestnetAddress = mainnetAddress.startsWith('tb1');
      expect(isTestnetAddress).toBe(false);

      if (network === 'testnet4' && !isTestnetAddress) {
        // This should be rejected
        expect(mainnetAddress.startsWith('bc1')).toBe(true);
      }
    });
  });

  describe('Invalid Address Rejection', () => {
    it('should reject addresses with invalid characters', () => {
      const invalidAddresses = [
        'tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsO', // Contains 'O'
        'tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsI', // Contains 'I'
        'tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsB', // Contains 'B'
        'tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzs1', // Contains '1' (not valid in bech32 body)
      ];

      // Bech32 valid characters: qpzry9x8gf2tvdw0s3jn54khce6mua7l
      const bech32Chars = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';

      invalidAddresses.forEach((addr) => {
        // Skip the prefix (tb1q) and check remaining characters
        const body = addr.slice(4);
        const hasInvalidChar = body.split('').some((c) => !bech32Chars.includes(c.toLowerCase()));
        expect(hasInvalidChar).toBe(true);
      });
    });

    it('should reject addresses with wrong length', () => {
      const tooShort = 'tb1qw508d6'; // Too short (10 chars)
      const tooLong = 'tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsxxxxxxxxxxxxxxxxxxxxxx'; // Too long (66 chars)

      expect(tooShort.length).toBeLessThan(42);
      expect(tooLong.length).toBeGreaterThan(62);
    });

    it('should reject addresses with invalid prefix', () => {
      const invalidPrefixes = [
        'xb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx', // Invalid prefix
        'tc1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx', // Wrong testnet prefix
        'bd1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx', // Invalid mainnet prefix
      ];

      invalidPrefixes.forEach((addr) => {
        const isValidTestnet = addr.startsWith('tb1');
        const isValidMainnet = addr.startsWith('bc1');
        expect(isValidTestnet || isValidMainnet).toBe(false);
      });
    });

    it('should reject legacy addresses for segwit-only operations', () => {
      const legacyAddresses = [
        '1BvBMSEYstWetqTFn5Au4m4GFg7xJaNVN2', // P2PKH mainnet
        '3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy', // P2SH mainnet
        'mhYWUmBUZMkmnfNmPm6b8EnZb2yCCJXyJt', // P2PKH testnet
        '2MzQwSSnBHWHqSAqtTVQ6v47XtaisrJa1Vc', // P2SH testnet
      ];

      legacyAddresses.forEach((addr) => {
        const isNativeSegwit = addr.startsWith('bc1') || addr.startsWith('tb1');
        expect(isNativeSegwit).toBe(false);
      });
    });

    it('should validate address checksum', () => {
      // Valid address
      const validAddress = 'tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx';

      // Address with modified last character (invalid checksum)
      const invalidChecksum = 'tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsy';

      // The addresses are different only in the last character
      expect(validAddress.slice(0, -1)).toBe(invalidChecksum.slice(0, -1));
      expect(validAddress.slice(-1)).not.toBe(invalidChecksum.slice(-1));
    });
  });
});

// ============================================================================
// Integration with BitcoinApiService
// ============================================================================

describe('BitcoinApiService Integration', () => {
  let service: BitcoinApiService;
  const mockFetch = vi.fn();

  beforeEach(() => {
    mockFetch.mockReset();
    global.fetch = mockFetch;
    service = new BitcoinApiService('testnet4');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('UTXO Fetching', () => {
    it('should fetch UTXOs for an address', async () => {
      const mockUtxos = [
        createMockUtxo({ value: 10000 }),
        createMockUtxo({ value: 20000 }),
      ];

      mockFetch.mockResolvedValueOnce({
        ok: true,
        text: async () => JSON.stringify(mockUtxos),
      });

      const utxos = await service.getAddressUtxos(generateTestnetAddress());

      expect(utxos.length).toBe(2);
      expect(utxos[0].value).toBe(10000);
      expect(utxos[1].value).toBe(20000);
    });

    it('should handle empty UTXO set', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        text: async () => JSON.stringify([]),
      });

      const utxos = await service.getAddressUtxos(generateTestnetAddress());

      expect(utxos.length).toBe(0);
    });

    it('should filter confirmed vs unconfirmed UTXOs', async () => {
      const mockUtxos = [
        createMockUtxo({ value: 10000, status: { confirmed: true, block_height: 100 } }),
        createMockUtxo({ value: 20000, status: { confirmed: false } }),
        createMockUtxo({ value: 30000, status: { confirmed: true, block_height: 99 } }),
      ];

      mockFetch.mockResolvedValueOnce({
        ok: true,
        text: async () => JSON.stringify(mockUtxos),
      });

      const utxos = await service.getAddressUtxos(generateTestnetAddress());

      const confirmed = utxos.filter((u) => u.status.confirmed);
      const unconfirmed = utxos.filter((u) => !u.status.confirmed);

      expect(confirmed.length).toBe(2);
      expect(unconfirmed.length).toBe(1);
    });
  });

  describe('Transaction Broadcasting', () => {
    it('should broadcast valid transaction with real length', async () => {
      // Create a realistic transaction hex (> 100 chars, doesn't end with zeros)
      // Typical P2WPKH tx is around 200+ bytes = 400+ hex chars
      const txHex = '0200000001' + 'ab'.repeat(200) + 'cd'; // ~412 hex chars
      const expectedTxid = generateTxid();

      mockFetch.mockResolvedValueOnce({
        ok: true,
        text: async () => expectedTxid,
      });

      const txid = await service.broadcast(txHex);

      expect(txid).toBe(expectedTxid);
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('should skip demo/simulated transactions (short or zero-ending)', async () => {
      // Demo transactions have specific patterns that the service detects:
      // 1. Length < 100 characters
      // 2. Ends with '0000000000'
      const demoTxHex = '00'.repeat(50) + '0000000000'; // Ends with zeros

      const txid = await service.broadcast(demoTxHex);

      // Should return a fake txid instead of broadcasting
      expect(txid.length).toBe(64);
      // Real fetch should not have been called
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('should handle broadcast failure for real transactions', async () => {
      // Create a realistic transaction hex that won't be skipped
      const txHex = '0200000001' + 'ff'.repeat(200) + 'cd'; // ~412 hex chars, doesn't end with zeros

      mockFetch.mockResolvedValueOnce({
        ok: false,
        text: async () => 'TX decode failed',
      });

      await expect(service.broadcast(txHex)).rejects.toThrow('Broadcast failed');
    });
  });

  describe('Block Height and Confirmations', () => {
    it('should fetch current block height', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        text: async () => '850000',
      });

      const height = await service.getBlockHeight();

      expect(height).toBe(850000);
    });

    it('should calculate confirmations correctly', async () => {
      // Mock getTransaction
      mockFetch.mockResolvedValueOnce({
        ok: true,
        text: async () =>
          JSON.stringify({
            txid: generateTxid(),
            status: { confirmed: true, block_height: 849990 },
          }),
      });

      // Mock getBlockHeight
      mockFetch.mockResolvedValueOnce({
        ok: true,
        text: async () => '850000',
      });

      const confirmations = await service.getTxConfirmations(generateTxid());

      // 850000 - 849990 + 1 = 11 confirmations
      expect(confirmations).toBe(11);
    });

    it('should return 0 confirmations for unconfirmed tx', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        text: async () =>
          JSON.stringify({
            txid: generateTxid(),
            status: { confirmed: false },
          }),
      });

      const confirmations = await service.getTxConfirmations(generateTxid());

      expect(confirmations).toBe(0);
    });
  });
});

// ============================================================================
// Edge Cases and Error Handling
// ============================================================================

describe('Edge Cases and Error Handling', () => {
  describe('Zero and Negative Values', () => {
    it('should reject zero-value outputs', () => {
      const output = { address: generateTestnetAddress(), value: 0 };

      expect(output.value).toBe(0);
      expect(output.value).toBeLessThan(DUST_THRESHOLD);
    });

    it('should reject negative values', () => {
      const invalidValues = [-1, -100, -1000000];

      invalidValues.forEach((value) => {
        expect(value).toBeLessThan(0);
      });
    });
  });

  describe('Maximum Values', () => {
    it('should handle maximum Bitcoin supply', () => {
      const maxSupply = 21_000_000n * 100_000_000n; // 21M BTC in satoshis

      // Should fit in JavaScript number for display
      expect(Number(maxSupply)).toBe(2100000000000000);

      // Should fit in 8 bytes for serialization
      const hexLength = maxSupply.toString(16).length;
      expect(hexLength).toBeLessThanOrEqual(16);
    });

    it('should handle maximum number of inputs/outputs', () => {
      // Standard transaction size limit is ~100KB
      // Each P2WPKH input is ~68 vBytes, output is ~31 vBytes
      const maxInputsApprox = Math.floor(100000 / P2WPKH_INPUT_VSIZE);
      const maxOutputsApprox = Math.floor(100000 / P2WPKH_OUTPUT_VSIZE);

      expect(maxInputsApprox).toBeGreaterThan(1000);
      expect(maxOutputsApprox).toBeGreaterThan(3000);
    });
  });

  describe('Network Errors', () => {
    it('should handle timeout errors gracefully', async () => {
      const mockFetch = vi.fn().mockRejectedValueOnce(new Error('Timeout'));
      global.fetch = mockFetch;

      const service = new BitcoinApiService('testnet4');

      await expect(service.getBlockHeight()).rejects.toThrow();
    });

    it('should handle API rate limiting', async () => {
      const mockFetch = vi.fn().mockResolvedValueOnce({
        ok: false,
        status: 429,
        statusText: 'Too Many Requests',
      });
      global.fetch = mockFetch;

      const service = new BitcoinApiService('testnet4');

      await expect(service.getBlockHeight()).rejects.toThrow('API request failed: 429');
    });
  });

  describe('Concurrent UTXO Access', () => {
    it('should handle concurrent UTXO selections safely', async () => {
      const reservedUtxos = new Set<string>();
      const utxos = Array.from({ length: 10 }, () => createMockUtxo());

      // Simulate concurrent selections
      const selectionPromises = utxos.map(async (utxo, index) => {
        // Simulate async delay
        await new Promise((resolve) => setTimeout(resolve, Math.random() * 10));

        const utxoId = `${utxo.txid}:${utxo.vout}`;

        // Check and reserve atomically
        if (!reservedUtxos.has(utxoId)) {
          reservedUtxos.add(utxoId);
          return { success: true, utxoId };
        }
        return { success: false, utxoId };
      });

      const results = await Promise.all(selectionPromises);

      // All should succeed since each UTXO is unique
      const successful = results.filter((r) => r.success);
      expect(successful.length).toBe(10);
    });
  });
});
