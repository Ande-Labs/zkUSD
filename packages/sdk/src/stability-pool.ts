// Stability Pool Service - Manage stability pool deposits in zkUSD protocol

import type {
  StabilityPoolState,
  StabilityPoolDeposit,
  DepositParams,
  WithdrawParams,
} from '@zkusd/types';
import type { ZkUsdClient } from './client';
import type { Spell, SpellInput, SpellOutput } from './services';

/** Charms spell version (v9 for Charms v0.11.1) */
const SPELL_VERSION = 9;

// Operation codes for Stability Pool
const SP_OP_DEPOSIT = 1;    // 0x01
const SP_OP_WITHDRAW = 2;   // 0x02
const SP_OP_CLAIM = 3;      // 0x03

/**
 * SHA-256 constants (first 32 bits of fractional parts of cube roots of first 64 primes)
 */
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
]);

/**
 * Right rotate a 32-bit integer
 */
function rotr(n: number, bits: number): number {
  return ((n >>> bits) | (n << (32 - bits))) >>> 0;
}

/**
 * Synchronous SHA-256 implementation for address hashing.
 * Produces the same output as Web Crypto's SHA-256.
 */
function sha256Bytes(input: string): string {
  // Convert string to UTF-8 bytes
  const utf8 = new TextEncoder().encode(input);
  const msgLen = utf8.length;

  // Pre-processing: Pad message to multiple of 512 bits (64 bytes)
  const paddedLen = Math.ceil((msgLen + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(utf8);
  padded[msgLen] = 0x80;

  // Append message length in bits as 64-bit big-endian
  const bitLen = BigInt(msgLen) * 8n;
  const view = new DataView(padded.buffer);
  view.setBigUint64(paddedLen - 8, bitLen, false);

  // Initialize hash values
  let h0 = 0x6a09e667 >>> 0;
  let h1 = 0xbb67ae85 >>> 0;
  let h2 = 0x3c6ef372 >>> 0;
  let h3 = 0xa54ff53a >>> 0;
  let h4 = 0x510e527f >>> 0;
  let h5 = 0x9b05688c >>> 0;
  let h6 = 0x1f83d9ab >>> 0;
  let h7 = 0x5be0cd19 >>> 0;

  // Process each 512-bit (64-byte) chunk
  for (let chunkStart = 0; chunkStart < paddedLen; chunkStart += 64) {
    const w = new Uint32Array(64);

    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(chunkStart + i * 4, false);
    }

    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map(v => v.toString(16).padStart(8, '0'))
    .join('');
}

/**
 * Convert a hex string or address to a byte array.
 * Required because Charms/Rust expects [u8; 32] arrays, not hex strings.
 *
 * Uses SHA-256 for bech32 addresses to ensure unique, collision-resistant byte arrays.
 *
 * @param input - Hex string (with or without 0x prefix) or address
 * @param expectedLength - Expected byte length (default 32)
 * @returns Array of numbers (0-255)
 */
function toBytes(input: string, expectedLength = 32): number[] {
  // Remove 0x prefix if present
  let cleanHex = input.startsWith('0x') ? input.slice(2) : input;

  // If it looks like a bech32 address, hash it using SHA-256
  // This ensures collision-resistant 32-byte output
  if (input.startsWith('tb1') || input.startsWith('bc1')) {
    cleanHex = sha256Bytes(`address:${input}`);
  }

  // Pad or truncate to expected length
  const paddedHex = cleanHex.padStart(expectedLength * 2, '0').slice(0, expectedLength * 2);

  const bytes: number[] = [];
  for (let i = 0; i < paddedHex.length; i += 2) {
    bytes.push(parseInt(paddedHex.slice(i, i + 2), 16));
  }

  return bytes;
}

/**
 * Service for managing stability pool operations
 */
export class StabilityPoolService {
  constructor(private client: ZkUsdClient) {}

  /**
   * Get current stability pool state
   *
   * Note: Full implementation requires scanning the Stability Pool UTXO
   * for charm state. Currently returns default/initial values.
   */
  async getPoolState(): Promise<StabilityPoolState> {
    const config = await this.client.getDeploymentConfig();

    // TODO: Query actual stability pool UTXO state
    // For now, return initial deployment values
    return {
      totalDeposits: 0n,
      totalCollateralGains: 0n,
      depositorCount: 0,
      epochScale: 0,
      lastUpdated: 0,
    };
  }

  /**
   * Get deposit for a specific address
   *
   * Note: Requires scanning UTXOs with stability pool charm state
   */
  async getDeposit(address: string): Promise<StabilityPoolDeposit | null> {
    // TODO: Scan for user's stability pool deposit UTXO
    // For now, return null (no deposit found)
    console.log(`[StabilityPool] Looking for deposit from ${address}`);

    return null;
  }

  /**
   * Get all deposits in the stability pool
   *
   * Note: Requires a Charms indexer for efficient querying
   */
  async getAllDeposits(): Promise<StabilityPoolDeposit[]> {
    // TODO: Implement with Charms indexer
    console.log('[StabilityPool] getAllDeposits - requires indexer');
    return [];
  }

  /**
   * Calculate expected gains for a depositor
   */
  calculateExpectedGains(
    deposit: bigint,
    poolTotalDeposits: bigint,
    liquidationCollateral: bigint
  ): bigint {
    if (poolTotalDeposits === 0n) return 0n;
    return (deposit * liquidationCollateral) / poolTotalDeposits;
  }

  /**
   * Build spell for depositing to stability pool
   */
  async buildDepositSpell(params: DepositParams & {
    zkusdUtxo: string;
    zkusdAmount: bigint;
    depositorAddress: string;
    existingDeposit?: StabilityPoolDeposit;
  }): Promise<Spell> {
    const config = await this.client.getDeploymentConfig();
    const currentBlock = await this.client.getBlockHeight();

    const spAppRef = config.contracts.stabilityPool.appRef;
    const tokenAppRef = config.contracts.zkusdToken.appRef.replace('n/', 't/');

    // Convert depositor address to bytes (Rust expects [u8; 32])
    const depositorBytes = toBytes(params.depositorAddress, 32);

    const inputs: SpellInput[] = [
      // Input: zkUSD tokens to deposit
      {
        utxo: params.zkusdUtxo,
        charms: {
          '$01': Number(params.zkusdAmount),
        },
      },
    ];

    // If user has existing deposit, include it as input
    if (params.existingDeposit) {
      // Would include existing deposit UTXO
    }

    const newDepositAmount = params.existingDeposit
      ? params.existingDeposit.deposit + params.amount
      : params.amount;

    const outputs: SpellOutput[] = [
      // Output 1: Stability Pool deposit receipt
      {
        address: params.depositorAddress,
        charms: {
          '$00': {
            depositor: depositorBytes,  // FIXED: Byte array instead of string
            deposit: Number(newDepositAmount),
            collateral_gain: params.existingDeposit
              ? Number(params.existingDeposit.collateralGain)
              : 0,
            snapshot_epoch: 0,
            snapshot_scale: 0,
            deposit_time: currentBlock,
          },
        },
      },
      // Output 2: Change (excess zkUSD if any)
      {
        address: params.depositorAddress,
        charms: {},
      },
    ];

    const spell: Spell = {
      version: SPELL_VERSION,
      apps: {
        '$00': spAppRef,
        '$01': tokenAppRef,
      },
      // Private inputs with witness data
      private_inputs: {
        '$00': {
          op: SP_OP_DEPOSIT,
          depositor: depositorBytes,
          amount: Number(params.amount),
        },
      },
      ins: inputs,
      outs: outputs,
    };

    return spell;
  }

  /**
   * Build spell for withdrawing from stability pool
   */
  async buildWithdrawSpell(params: WithdrawParams & {
    depositUtxo: string;
    deposit: StabilityPoolDeposit;
    depositorAddress: string;
  }): Promise<Spell> {
    const config = await this.client.getDeploymentConfig();
    const currentBlock = await this.client.getBlockHeight();

    const spAppRef = config.contracts.stabilityPool.appRef;
    const tokenAppRef = config.contracts.zkusdToken.appRef.replace('n/', 't/');

    // Convert depositor address to bytes (Rust expects [u8; 32])
    const depositorBytes = toBytes(params.deposit.depositor, 32);

    // Calculate withdrawal amount (0 means withdraw all)
    const withdrawAmount = params.amount === 0n
      ? params.deposit.deposit
      : params.amount;

    const remainingDeposit = params.deposit.deposit - withdrawAmount;

    const inputs: SpellInput[] = [
      // Input: Existing deposit
      {
        utxo: params.depositUtxo,
        charms: {
          '$00': {
            depositor: depositorBytes,  // FIXED: Byte array instead of string
            deposit: Number(params.deposit.deposit),
            collateral_gain: Number(params.deposit.collateralGain),
            snapshot_epoch: params.deposit.snapshotEpoch,
            snapshot_scale: params.deposit.snapshotScale,
            deposit_time: params.deposit.depositTime,
          },
        },
      },
    ];

    const outputs: SpellOutput[] = [];

    // If partial withdrawal, create new deposit UTXO
    if (remainingDeposit > 0n) {
      outputs.push({
        address: params.depositorAddress,
        charms: {
          '$00': {
            depositor: depositorBytes,  // FIXED: Byte array instead of string
            deposit: Number(remainingDeposit),
            collateral_gain: 0, // Gains claimed on withdrawal
            snapshot_epoch: 0,
            snapshot_scale: 0,
            deposit_time: currentBlock,
          },
        },
      });
    }

    // Output: Withdrawn zkUSD tokens
    outputs.push({
      address: params.depositorAddress,
      charms: {
        '$01': Number(withdrawAmount),
      },
    });

    // Output: Collateral gains (BTC) if any
    if (params.deposit.collateralGain > 0n) {
      outputs.push({
        address: params.depositorAddress,
        charms: {},
        // Note: Actual BTC value would be set by the spell execution
      });
    }

    // Output: Change
    outputs.push({
      address: params.depositorAddress,
      charms: {},
    });

    const spell: Spell = {
      version: SPELL_VERSION,
      apps: {
        '$00': spAppRef,
        '$01': tokenAppRef,
      },
      // Private inputs with witness data
      private_inputs: {
        '$00': {
          op: SP_OP_WITHDRAW,
          depositor: depositorBytes,
          amount: Number(withdrawAmount),
        },
      },
      ins: inputs,
      outs: outputs,
    };

    return spell;
  }

  /**
   * Build spell for claiming collateral gains without withdrawing deposit
   */
  async buildClaimGainsSpell(params: {
    depositUtxo: string;
    deposit: StabilityPoolDeposit;
    depositorAddress: string;
  }): Promise<Spell> {
    const config = await this.client.getDeploymentConfig();
    const currentBlock = await this.client.getBlockHeight();

    const spAppRef = config.contracts.stabilityPool.appRef;

    // Convert depositor address to bytes (Rust expects [u8; 32])
    const depositorBytes = toBytes(params.deposit.depositor, 32);

    const inputs: SpellInput[] = [
      {
        utxo: params.depositUtxo,
        charms: {
          '$00': {
            depositor: depositorBytes,  // FIXED: Byte array instead of string
            deposit: Number(params.deposit.deposit),
            collateral_gain: Number(params.deposit.collateralGain),
            snapshot_epoch: params.deposit.snapshotEpoch,
            snapshot_scale: params.deposit.snapshotScale,
            deposit_time: params.deposit.depositTime,
          },
        },
      },
    ];

    const outputs: SpellOutput[] = [
      // Output 1: Updated deposit (gains zeroed)
      {
        address: params.depositorAddress,
        charms: {
          '$00': {
            depositor: depositorBytes,  // FIXED: Byte array instead of string
            deposit: Number(params.deposit.deposit),
            collateral_gain: 0,
            snapshot_epoch: 0,
            snapshot_scale: 0,
            deposit_time: currentBlock,
          },
        },
      },
      // Output 2: Collateral gains (BTC)
      {
        address: params.depositorAddress,
        charms: {},
      },
    ];

    const spell: Spell = {
      version: SPELL_VERSION,
      apps: {
        '$00': spAppRef,
      },
      // Private inputs with witness data
      private_inputs: {
        '$00': {
          op: SP_OP_CLAIM,
          depositor: depositorBytes,
          amount: Number(params.deposit.collateralGain),
        },
      },
      ins: inputs,
      outs: outputs,
    };

    return spell;
  }

  /**
   * Simulate a deposit
   */
  async simulateDeposit(params: DepositParams): Promise<{
    valid: boolean;
    newPoolShare: number;
    error?: string;
  }> {
    if (params.amount <= 0n) {
      return { valid: false, newPoolShare: 0, error: 'Deposit amount must be positive' };
    }

    const poolState = await this.getPoolState();
    const newTotal = poolState.totalDeposits + params.amount;
    const poolShare = Number(params.amount) / Number(newTotal) * 100;

    return { valid: true, newPoolShare: poolShare };
  }
}
