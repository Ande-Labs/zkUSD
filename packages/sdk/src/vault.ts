/**
 * Vault Service - Manage vaults in zkUSD protocol
 *
 * Vaults are NFTs that hold BTC collateral and track zkUSD debt.
 * Based on Liquity V2's Trove model.
 *
 * @see https://docs.liquity.org/v2-faq/borrowing-and-liquidations
 */

import type {
  Vault,
  VaultPosition,
  OpenVaultParams,
  AdjustVaultParams,
  VaultManagerState
} from '@zkusd/types';
import {
  calculateICR,
  calculateLiquidationPrice,
  calculateMaxMintable,
  isVaultHealthy,
  isVaultAtRisk
} from '@zkusd/utils';
import type { ZkUsdClient } from './client';
import type { Spell, SpellInput, SpellOutput } from './services';

// ============================================================================
// Constants
// ============================================================================

/** Charms spell version (v9 for Charms v0.11.1) */
const SPELL_VERSION = 9;

/** Default interest rate in basis points (1% = 100 bps) */
const DEFAULT_INTEREST_RATE_BPS = 100;

/** Default base rate for fee calculation (0.5% = 50 bps) */
const DEFAULT_BASE_RATE_BPS = 50;

/** Fee floor added to base rate (0.5% = 50 bps) */
const FEE_FLOOR_BPS = 50;

/** Vault status: Active (Rust enum serializes as string) */
const VAULT_STATUS_ACTIVE = 'Active';

/** Basis points denominator */
const BPS_DENOMINATOR = 10_000n;

/** Minimum collateral ratio (110% = 11000 bps) */
const MCR_BPS = 11_000;

/**
 * Liquidation reserve added to all vault debts.
 * This is a fixed amount held as gas compensation for liquidators.
 * Testnet: 2 zkUSD = 200_000_000 (8 decimals)
 * Mainnet: 200 zkUSD = 20_000_000_000 (8 decimals)
 */
const LIQUIDATION_RESERVE = 200_000_000n; // 2 zkUSD for testnet

// ============================================================================
// Utilities
// ============================================================================

/**
 * Convert a hex string to a byte array.
 * Required because Charms/Rust expects [u8; 32] arrays, not hex strings.
 *
 * @param hex - Hex string (with or without 0x prefix)
 * @param expectedLength - Expected byte length (default 32)
 * @returns Array of numbers (0-255)
 */
function hexToBytes(hex: string, expectedLength = 32): number[] {
  // Remove 0x prefix if present
  const cleanHex = hex.startsWith('0x') ? hex.slice(2) : hex;

  // Pad or truncate to expected length
  const paddedHex = cleanHex.padStart(expectedLength * 2, '0').slice(0, expectedLength * 2);

  const bytes: number[] = [];
  for (let i = 0; i < paddedHex.length; i += 2) {
    bytes.push(parseInt(paddedHex.slice(i, i + 2), 16));
  }

  return bytes;
}

/**
 * Safely convert bigint to number, throwing if precision would be lost.
 * JavaScript's Number.MAX_SAFE_INTEGER is 9,007,199,254,740,991 (2^53 - 1).
 */
function safeToNumber(value: bigint, fieldName: string): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error(
      `Value overflow in ${fieldName}: ${value} exceeds safe integer range. ` +
      `Maximum safe value is ${Number.MAX_SAFE_INTEGER}`
    );
  }
  if (value < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new Error(
      `Value underflow in ${fieldName}: ${value} is below safe integer range.`
    );
  }
  return Number(value);
}

/**
 * Compute SHA-256 hash of a string.
 * Uses Web Crypto API for cryptographic security.
 *
 * @param input - String to hash
 * @returns 64-character hex string (32 bytes)
 */
async function sha256(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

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
 * Synchronous SHA-256 implementation.
 * Produces the same output as Web Crypto's SHA-256.
 *
 * @param input - String to hash
 * @returns 64-character hex string (32 bytes)
 */
function sha256Sync(input: string): string {
  // Convert string to UTF-8 bytes
  const utf8 = new TextEncoder().encode(input);
  const msgLen = utf8.length;

  // Pre-processing: Pad message to multiple of 512 bits (64 bytes)
  // message + 1 byte (0x80) + padding + 8 bytes (length)
  const paddedLen = Math.ceil((msgLen + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(utf8);
  padded[msgLen] = 0x80;

  // Append message length in bits as 64-bit big-endian
  const bitLen = BigInt(msgLen) * 8n;
  const view = new DataView(padded.buffer);
  view.setBigUint64(paddedLen - 8, bitLen, false);

  // Initialize hash values (first 32 bits of fractional parts of square roots of first 8 primes)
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
    // Create message schedule array
    const w = new Uint32Array(64);

    // Copy chunk into first 16 words (big-endian)
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(chunkStart + i * 4, false);
    }

    // Extend the first 16 words into the remaining 48 words
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    // Initialize working variables
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;

    // Main compression loop
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    // Add compressed chunk to current hash value
    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  // Produce the final hash value (big-endian)
  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map(v => v.toString(16).padStart(8, '0'))
    .join('');
}

/**
 * Generate vault ID from funding UTXO (deterministic).
 *
 * Uses SHA-256 for cryptographic security, preventing collision attacks.
 *
 * @param fundingUtxo - The UTXO used to create the vault (txid:vout)
 * @returns 64-character hex string (32 bytes)
 */
function generateVaultId(fundingUtxo: string): string {
  // Use synchronous SHA-256 for compatibility with existing sync callers
  return sha256Sync(`vault:${fundingUtxo}`);
}

/**
 * Generate vault ID asynchronously (preferred when possible).
 * Uses Web Crypto API for maximum security.
 *
 * @param fundingUtxo - The UTXO used to create the vault (txid:vout)
 * @returns 64-character hex string (32 bytes)
 */
export async function generateVaultIdAsync(fundingUtxo: string): Promise<string> {
  return sha256(`vault:${fundingUtxo}`);
}

/**
 * Service for managing vaults
 */
export class VaultService {
  constructor(private client: ZkUsdClient) {}

  /**
   * Get vault by UTXO ID
   *
   * Note: Full implementation requires parsing charm state from the UTXO.
   * This would decode the taproot commitment to extract vault data.
   */
  async getVault(utxoId: string): Promise<Vault | null> {
    // Parse UTXO ID
    const [txid, voutStr] = utxoId.split(':');
    const vout = parseInt(voutStr, 10);

    if (!txid || isNaN(vout)) {
      console.error(`[VaultService] Invalid UTXO ID: ${utxoId}`);
      return null;
    }

    // Get UTXO details
    const utxo = await this.client.getUtxo(txid, vout);
    if (!utxo || utxo.spent) {
      console.log(`[VaultService] UTXO ${utxoId} not found or spent`);
      return null;
    }

    // TODO: Parse charm state from UTXO script
    // For now, return null since we can't decode charm state without indexer
    console.log(`[VaultService] Found UTXO ${utxoId} but charm state parsing not implemented`);

    return null;
  }

  /**
   * Get vault position with calculated metrics
   */
  async getVaultPosition(utxoId: string): Promise<VaultPosition | null> {
    const vault = await this.getVault(utxoId);
    if (!vault) return null;

    const price = await this.client.oracle.getPrice();
    const icr = calculateICR(vault.collateral, vault.debt, price.price);
    const liquidationPrice = calculateLiquidationPrice(vault.collateral, vault.debt);
    const maxMintable = calculateMaxMintable(vault.collateral, price.price, vault.debt);

    return {
      vault,
      icr,
      healthFactor: icr / 11000, // normalized to 1.0 = at MCR
      liquidationPrice,
      maxWithdrawable: 0n, // TODO: Calculate
      maxMintable,
    };
  }

  /**
   * Get all vaults for an owner
   *
   * Note: Full implementation requires a Charms state indexer to scan
   * UTXOs with vault manager charm state. For MVP, this scans known
   * transactions or returns empty array.
   */
  async getVaultsByOwner(owner: string): Promise<Vault[]> {
    // TODO: Implement full vault discovery with Charms indexer
    // For now, we would need to:
    // 1. Get all UTXOs for the owner address
    // 2. Check each UTXO for taproot commitment with vault manager charm
    // 3. Parse the charm state to extract vault data

    // Current implementation: Return empty array
    // In production, this would query a Charms indexer service
    console.log(`[VaultService] Scanning for vaults owned by ${owner}`);

    // Get UTXOs for the address
    const utxos = await this.client.getAddressUtxos(owner);

    // For MVP: We don't have charm state parsing yet
    // Return empty array - vaults will appear once indexer is implemented
    const vaults: Vault[] = [];

    // Log for debugging
    console.log(`[VaultService] Found ${utxos.length} UTXOs, ${vaults.length} vaults`);

    return vaults;
  }

  /**
   * Get protocol state from VaultManager charm
   * Note: Currently returns default values. Full implementation requires
   * querying the VaultManager state UTXO with charm state scanning.
   */
  async getProtocolState(): Promise<VaultManagerState> {
    // Read protocol state from config snapshot if available,
    // otherwise fall back to defaults. Full implementation would
    // query the VaultManager state UTXO directly.
    const config = await this.client.getDeploymentConfig();
    const ps = config.protocolState;

    return {
      protocol: {
        totalCollateral: ps ? BigInt(ps.totalCollateral) : 0n,
        totalDebt: ps ? BigInt(ps.totalDebt) : 0n,
        activeVaultCount: ps?.activeVaultCount ?? 0,
        baseRate: ps?.baseRate ?? DEFAULT_BASE_RATE_BPS,
        lastFeeUpdateBlock: ps?.lastFeeUpdateBlock ?? 0,
        admin: config.addresses.admin,
        isPaused: false,
      },
      zkusdTokenId: config.contracts.zkusdToken.appId,
      stabilityPoolId: config.contracts.stabilityPool.appId,
      priceOracleId: config.contracts.priceOracle.appId,
      activePool: config.addresses.outputAddress,
      defaultPool: config.addresses.outputAddress,
    };
  }

  /**
   * Build spell for opening a new vault.
   *
   * Creates a 3-app Charms spell that:
   * 1. Consumes VaultManager state UTXO (ins[0]) and recreates with updated counters
   * 2. Takes BTC from collateralUtxo as collateral (ins[1])
   * 3. Consumes Token state UTXO (ins[2]) and recreates with updated total_supply
   * 4. Mints a Vault NFT to the owner (outs[1])
   * 5. Mints zkUSD tokens to the owner (outs[3])
   * 6. Returns BTC change to the owner (outs[4])
   *
   * Apps: $00=VaultManager(NFT), $01=Token(fungible), $02=Token(NFT state)
   * Oracle data flows through public_inputs only (NOT a spell app).
   *
   * IMPORTANT: feeUtxo is passed separately to the prover as `funding_utxo`.
   *
   * @param params - Vault parameters including collateral, debt, owner info, and btcPrice
   * @returns Spell object ready for proving
   */
  async buildOpenVaultSpell(params: OpenVaultParams & {
    collateralUtxo: string;  // UTXO with BTC for collateral (goes in spell ins)
    ownerAddress: string;
    ownerPubkey: string;
    currentBlock?: number;
    interestRateBps?: number;
    btcPrice?: number;  // Current BTC price in USD with 8 decimals
  }): Promise<Spell> {
    const config = await this.client.getDeploymentConfig();
    const currentBlock = params.currentBlock ?? await this.client.getBlockHeight();
    const interestRateBps = params.interestRateBps ?? DEFAULT_INTEREST_RATE_BPS;

    // Generate deterministic vault ID from collateral UTXO
    const vaultId = generateVaultId(params.collateralUtxo);

    // Calculate vault debt with liquidation reserve
    // CRITICAL: The contract expects debt = user_debt + LIQUIDATION_RESERVE (NOT fee!)
    // The fee is charged separately and NOT stored in the vault's debt field.
    const state = await this.getProtocolState().catch(() => null);
    const baseRate = state?.protocol.baseRate ?? DEFAULT_BASE_RATE_BPS;

    // Vault debt includes the liquidation reserve (gas compensation for liquidators)
    const vaultDebt = params.debt + LIQUIDATION_RESERVE;

    // Get app references from config
    const vmAppRef = config.contracts.vaultManager.appRef;
    const tokenAppRef = config.contracts.zkusdToken.appRef.replace('n/', 't/');

    // Get app ID bytes for cross-references (from deployment config)
    const tokenAppIdBytes = hexToBytes(config.contracts.zkusdToken.appId, 32);
    const spAppIdBytes = hexToBytes(config.contracts.stabilityPool.appId, 32);
    const oracleAppIdBytes = hexToBytes(config.contracts.priceOracle.appId, 32);
    const adminBytes = hexToBytes(config.addresses.admin, 32);
    // Active pool and default pool match admin bytes (confirmed by CLI spell YAML)
    const activePoolBytes = adminBytes;
    const defaultPoolBytes = adminBytes;

    // Build current VaultManagerState (initial state from deployment)
    // This is the state that exists in the deployed UTXO
    // Convert bigints to numbers for serialization
    const currentVmState = {
      protocol: {
        total_collateral: Number(state?.protocol.totalCollateral ?? 0n),
        total_debt: Number(state?.protocol.totalDebt ?? 0n),
        active_vault_count: state?.protocol.activeVaultCount ?? 0,
        base_rate: baseRate,
        last_fee_update_block: state?.protocol.lastFeeUpdateBlock ?? 0,
        admin: adminBytes,
        is_paused: state?.protocol.isPaused ?? false,
      },
      zkusd_token_id: tokenAppIdBytes,
      stability_pool_id: spAppIdBytes,
      price_oracle_id: oracleAppIdBytes,
      active_pool: activePoolBytes,
      default_pool: defaultPoolBytes,
    };

    // Build updated VaultManagerState (with new vault added)
    // Convert bigints to numbers for protocol state
    const currentTotalCollateral = Number(state?.protocol.totalCollateral ?? 0n);
    const currentTotalDebt = Number(state?.protocol.totalDebt ?? 0n);
    const updatedVmState = {
      protocol: {
        total_collateral: currentTotalCollateral + safeToNumber(params.collateral, 'collateral'),
        total_debt: currentTotalDebt + safeToNumber(vaultDebt, 'vaultDebt'),
        active_vault_count: (state?.protocol.activeVaultCount ?? 0) + 1,
        base_rate: baseRate,
        last_fee_update_block: currentBlock,
        admin: adminBytes,
        is_paused: false,
      },
      zkusd_token_id: tokenAppIdBytes,
      stability_pool_id: spAppIdBytes,
      price_oracle_id: oracleAppIdBytes,
      active_pool: activePoolBytes,
      default_pool: defaultPoolBytes,
    };

    // Build vault state matching Rust struct format
    // CRITICAL: Rust expects [u8; 32] byte arrays, NOT hex strings!
    const vaultState = {
      id: hexToBytes(vaultId, 32),           // VaultId = [u8; 32]
      owner: hexToBytes(params.ownerPubkey, 32), // Address = [u8; 32]
      collateral: safeToNumber(params.collateral, 'collateral'),
      debt: safeToNumber(vaultDebt, 'debt'),
      created_at: currentBlock,
      last_updated: currentBlock,
      status: VAULT_STATUS_ACTIVE,
      interest_rate_bps: interestRateBps,
      accrued_interest: 0,
      redistributed_debt: 0,
      redistributed_collateral: 0,
      insurance_balance: 0,
    };

    // Operation code for OpenVault
    const OPEN_VAULT_OP = 16; // 0x10

    // Get VaultManager state UTXO from deployment config
    const vmStateUtxo = config.contracts.vaultManager.stateUtxo;
    if (!vmStateUtxo) {
      throw new Error('VaultManager stateUtxo not configured');
    }

    // Build PriceData for public_inputs (oracle is NOT a spell app — data via public_inputs only)
    const btcPrice = params.btcPrice ?? 9000000000000; // Default to $90,000 if not provided

    // Try passing just PriceData directly (simpler format, extract_btc_price checks this first)
    const priceData = {
      price: btcPrice,
      timestamp_block: currentBlock,
      source: 'Mock',  // PriceSource enum - serde serializes unit variants as strings
      confidence: 100,
    };

    // Get token state UTXO for the token state NFT ref (required by validate_fungible_with_state)
    const tokenStateUtxo = config.contracts.zkusdToken.stateUtxo;
    if (!tokenStateUtxo) {
      throw new Error('zkUSD Token stateUtxo not configured');
    }
    // Token NFT app ref (same identity as fungible but with 'n' tag)
    const tokenNftAppRef = config.contracts.zkusdToken.appRef;  // Already 'n/...'

    // Build token state (ZkUsdTokenState) — must include admin field (confirmed by CLI spell)
    const currentTokenSupply = config.protocolState?.tokenTotalSupply ?? 0;
    const tokenState = {
      admin: adminBytes,
      authorized_minter: hexToBytes(config.contracts.vaultManager.appId, 32),
      total_supply: currentTokenSupply,
    };

    // Updated token state (total_supply incremented by minted amount)
    const updatedTokenState = {
      admin: adminBytes,
      authorized_minter: hexToBytes(config.contracts.vaultManager.appId, 32),
      total_supply: currentTokenSupply + safeToNumber(params.debt, 'debt'),
    };

    // Debug logging
    console.log('[VaultService] Building OpenVault spell (3-app, no oracle app)');
    console.log('[VaultService] Apps: $00=VM, $01=Token(t), $02=TokenNFT(n)');
    console.log('[VaultService] vmAppRef:', vmAppRef);
    console.log('[VaultService] tokenAppRef:', tokenAppRef);
    console.log('[VaultService] tokenNftAppRef:', tokenNftAppRef);
    console.log('[VaultService] ins[0] vmStateUtxo:', vmStateUtxo);
    console.log('[VaultService] ins[1] collateralUtxo:', params.collateralUtxo);
    console.log('[VaultService] ins[2] tokenStateUtxo:', tokenStateUtxo);
    console.log('[VaultService] vaultDebt:', vaultDebt.toString());
    console.log('[VaultService] btcPrice:', btcPrice);
    console.log('[VaultService] currentTokenSupply:', currentTokenSupply);
    console.log('[VaultService] newTokenSupply:', currentTokenSupply + safeToNumber(params.debt, 'debt'));

    // Build spell matching CLI spell structure (open-vault-v9.yaml)
    // 3 apps: $00=VaultManager(n), $01=Token(t), $02=TokenNFT(n)
    // State UTXOs go in ins (consumed + recreated), NOT refs
    // Oracle data goes through public_inputs only (not an app)
    const spell: Spell = {
      version: SPELL_VERSION,

      // 3 apps — oracle is NOT a spell app (data via public_inputs)
      apps: {
        '$00': vmAppRef,           // VaultManager V6 NFT
        '$01': tokenAppRef,        // zkUSD Token V8 fungible
        '$02': tokenNftAppRef,     // zkUSD Token V8 NFT state
      },

      // Public inputs: PriceData for VaultManager BTC price extraction
      public_inputs: {
        '$00': priceData,
      },

      // Private inputs: witness structs (ALL fields must be present for serde)
      // CRITICAL: vault_id MUST be provided so extract_vaults can find the output vault
      private_inputs: {
        // VaultManager witness for OpenVault operation
        '$00': {
          op: OPEN_VAULT_OP,
          vault_id: hexToBytes(vaultId, 32),
          collateral: safeToNumber(params.collateral, 'collateral'),
          debt: safeToNumber(params.debt, 'debt'),
          flash_purpose: null,
          rescuer_discount: null,
          coverage: null,
          premium: null,
          trigger_icr: null,
          insurance_id: null,
          new_owner: null,
        },
        // Token NFT witness for Mint operation (OP_MINT = 2)
        '$02': {
          op: 2,
          from: null,
          to: hexToBytes(params.ownerPubkey, 32),
          amount: safeToNumber(params.debt, 'debt'),
        },
      },

      // State UTXOs consumed in ins (NOT refs) — matching CLI spell
      ins: [
        // Input 0: VaultManager state UTXO (consumed — state updates)
        {
          utxo: vmStateUtxo,
          charms: { '$00': currentVmState },
        },
        // Input 1: BTC collateral UTXO (raw BTC, no existing charms)
        {
          utxo: params.collateralUtxo,
          charms: {},
        },
        // Input 2: Token state UTXO (consumed — total_supply updates)
        {
          utxo: tokenStateUtxo,
          charms: { '$02': tokenState },
        },
      ],

      // Output order matches CLI spell exactly
      outs: [
        // Output 0: Updated VaultManager state (incremented counters)
        {
          address: config.addresses.outputAddress,
          charms: { '$00': updatedVmState },
        },
        // Output 1: New Vault NFT
        {
          address: params.ownerAddress,
          charms: { '$00': vaultState },
        },
        // Output 2: Updated Token state NFT (supply increased)
        {
          address: config.addresses.outputAddress,
          charms: { '$02': updatedTokenState },
        },
        // Output 3: Minted zkUSD tokens (fungible)
        {
          address: params.ownerAddress,
          charms: { '$01': safeToNumber(params.debt, 'debt') },
        },
        // Output 4: Change (remaining BTC)
        {
          address: params.ownerAddress,
          charms: {},
        },
      ],
    };

    return spell;
  }

  /**
   * Build spell for adjusting a vault
   */
  async buildAdjustVaultSpell(params: AdjustVaultParams & {
    vaultUtxo: string;
    vaultState: {
      id: string;
      owner: string;
      collateral: bigint;
      debt: bigint;
      createdAt: number;
      lastUpdated: number;
      interestRateBps: number;
      accruedInterest: bigint;
      redistributedDebt: bigint;
      redistributedCollateral: bigint;
      insuranceBalance: bigint;
    };
    ownerAddress: string;
    additionalBtcUtxo?: string;
    zkusdUtxo?: string;
    zkusdAmount?: bigint;
    currentBlock?: number;
  }): Promise<Spell> {
    const config = await this.client.getDeploymentConfig();
    const currentBlock = params.currentBlock ?? await this.client.getBlockHeight();

    const vmAppRef = config.contracts.vaultManager.appRef;
    const tokenAppRef = config.contracts.zkusdToken.appRef.replace('n/', 't/');

    // Calculate new values based on change direction
    const collateralDelta = params.isCollateralIncrease
      ? params.collateralChange
      : -params.collateralChange;
    const debtDelta = params.isDebtIncrease
      ? params.debtChange
      : -params.debtChange;

    const newCollateral = params.vaultState.collateral + collateralDelta;
    const newDebt = params.vaultState.debt + debtDelta;

    // Build inputs
    // CRITICAL: Rust expects [u8; 32] byte arrays for id and owner
    const inputs: SpellInput[] = [
      {
        utxo: params.vaultUtxo,
        charms: {
          '$00': {
            id: hexToBytes(params.vaultState.id, 32),
            owner: hexToBytes(params.vaultState.owner, 32),
            collateral: safeToNumber(params.vaultState.collateral, 'vaultState.collateral'),
            debt: safeToNumber(params.vaultState.debt, 'vaultState.debt'),
            created_at: params.vaultState.createdAt,
            last_updated: params.vaultState.lastUpdated,
            status: 'Active',
            interest_rate_bps: params.vaultState.interestRateBps,
            accrued_interest: safeToNumber(params.vaultState.accruedInterest, 'accruedInterest'),
            redistributed_debt: safeToNumber(params.vaultState.redistributedDebt, 'redistributedDebt'),
            redistributed_collateral: safeToNumber(params.vaultState.redistributedCollateral, 'redistributedCollateral'),
            insurance_balance: safeToNumber(params.vaultState.insuranceBalance, 'insuranceBalance'),
          },
        },
      },
    ];

    // Add BTC input if adding collateral
    if (params.additionalBtcUtxo) {
      inputs.push({
        utxo: params.additionalBtcUtxo,
        charms: {},
      });
    }

    // Add zkUSD input if repaying debt
    if (params.zkusdUtxo && params.zkusdAmount) {
      inputs.push({
        utxo: params.zkusdUtxo,
        charms: {
          '$01': safeToNumber(params.zkusdAmount ?? 0n, 'zkusdAmount'),
        },
      });
    }

    // Build outputs
    // CRITICAL: Rust expects [u8; 32] byte arrays for id and owner
    const outputs: SpellOutput[] = [
      // Output 1: Updated Vault NFT
      {
        address: params.ownerAddress,
        charms: {
          '$00': {
            id: hexToBytes(params.vaultState.id, 32),
            owner: hexToBytes(params.vaultState.owner, 32),
            collateral: safeToNumber(newCollateral, 'newCollateral'),
            debt: safeToNumber(newDebt, 'newDebt'),
            created_at: params.vaultState.createdAt,
            last_updated: currentBlock,
            status: 'Active',
            interest_rate_bps: params.vaultState.interestRateBps,
            accrued_interest: safeToNumber(params.vaultState.accruedInterest, 'accruedInterest'),
            redistributed_debt: safeToNumber(params.vaultState.redistributedDebt, 'redistributedDebt'),
            redistributed_collateral: safeToNumber(params.vaultState.redistributedCollateral, 'redistributedCollateral'),
            insurance_balance: safeToNumber(params.vaultState.insuranceBalance, 'insuranceBalance'),
          },
        },
      },
    ];

    // Add zkUSD output if minting more debt
    if (params.isDebtIncrease && params.debtChange > 0n) {
      outputs.push({
        address: params.ownerAddress,
        charms: {
          '$01': safeToNumber(params.debtChange, 'debtChange'),
        },
      });
    }

    // Add change output
    outputs.push({
      address: params.ownerAddress,
      charms: {},
    });

    // Operation code for AdjustVault
    const ADJUST_VAULT_OP = 17; // 0x11

    const spell: Spell = {
      version: SPELL_VERSION,
      apps: {
        '$00': vmAppRef,
        '$01': tokenAppRef,
      },
      // Private inputs with witness structs
      private_inputs: {
        // VaultManager witness for AdjustVault operation
        '$00': {
          op: ADJUST_VAULT_OP,
          vault_id: hexToBytes(params.vaultState.id, 32),
          collateral: safeToNumber(params.collateralChange, 'collateralChange'),
          debt: safeToNumber(params.debtChange, 'debtChange'),
          // Advanced operation fields (not used for adjust)
          flash_purpose: null,
          rescuer_discount: null,
          coverage: null,
          premium: null,
          trigger_icr: null,
          insurance_id: null,
          new_owner: null,
        },
      },
      ins: inputs,
      outs: outputs,
    };

    return spell;
  }

  /**
   * Build spell for closing a vault
   */
  async buildCloseVaultSpell(params: {
    vaultUtxo: string;
    vaultState: {
      id: string;
      owner: string;
      collateral: bigint;
      debt: bigint;
      createdAt: number;
      lastUpdated: number;
      interestRateBps: number;
      accruedInterest: bigint;
      redistributedDebt: bigint;
      redistributedCollateral: bigint;
      insuranceBalance: bigint;
    };
    ownerAddress: string;
    zkusdUtxo: string;
    zkusdAmount: bigint;
  }): Promise<Spell> {
    const config = await this.client.getDeploymentConfig();

    const vmAppRef = config.contracts.vaultManager.appRef;
    const tokenAppRef = config.contracts.zkusdToken.appRef.replace('n/', 't/');

    // Calculate total debt to repay
    const vaultDebt = params.vaultState.debt +
      params.vaultState.accruedInterest +
      params.vaultState.redistributedDebt;

    // Calculate excess zkUSD
    const excessZkusd = params.zkusdAmount > vaultDebt
      ? params.zkusdAmount - vaultDebt
      : 0n;

    // Operation code for CloseVault
    const CLOSE_VAULT_OP = 18; // 0x12

    const spell: Spell = {
      version: SPELL_VERSION,
      apps: {
        '$00': vmAppRef,
        '$01': tokenAppRef,
      },
      // Private inputs with witness structs
      private_inputs: {
        // VaultManager witness for CloseVault operation
        '$00': {
          op: CLOSE_VAULT_OP,
          vault_id: hexToBytes(params.vaultState.id, 32),
          collateral: 0,  // Not changing collateral amount
          debt: safeToNumber(vaultDebt, 'vaultDebt'),  // Total debt being repaid
          // Advanced operation fields (not used for close)
          flash_purpose: null,
          rescuer_discount: null,
          coverage: null,
          premium: null,
          trigger_icr: null,
          insurance_id: null,
          new_owner: null,
        },
      },
      ins: [
        // Input 1: Vault NFT to close
        // CRITICAL: Rust expects [u8; 32] byte arrays for id and owner
        {
          utxo: params.vaultUtxo,
          charms: {
            '$00': {
              id: hexToBytes(params.vaultState.id, 32),
              owner: hexToBytes(params.vaultState.owner, 32),
              collateral: safeToNumber(params.vaultState.collateral, 'vaultState.collateral'),
              debt: safeToNumber(params.vaultState.debt, 'vaultState.debt'),
              created_at: params.vaultState.createdAt,
              last_updated: params.vaultState.lastUpdated,
              status: 'Active',
              interest_rate_bps: params.vaultState.interestRateBps,
              accrued_interest: safeToNumber(params.vaultState.accruedInterest, 'accruedInterest'),
              redistributed_debt: safeToNumber(params.vaultState.redistributedDebt, 'redistributedDebt'),
              redistributed_collateral: safeToNumber(params.vaultState.redistributedCollateral, 'redistributedCollateral'),
              insurance_balance: safeToNumber(params.vaultState.insuranceBalance, 'insuranceBalance'),
            },
          },
        },
        // Input 2: zkUSD to repay debt
        {
          utxo: params.zkusdUtxo,
          charms: {
            '$01': safeToNumber(params.zkusdAmount ?? 0n, 'zkusdAmount'),
          },
        },
      ],
      outs: [
        // Output 1: Recovered collateral (vault NFT is NOT included = burned)
        {
          address: params.ownerAddress,
          charms: {},
        },
        // Output 2: Excess zkUSD returned (if any)
        ...(excessZkusd > 0n ? [{
          address: params.ownerAddress,
          charms: {
            '$01': Number(excessZkusd),
          },
        }] : []),
      ],
    };

    return spell;
  }

  /**
   * Calculate opening fee for a given debt
   */
  calculateOpeningFee(debt: bigint, baseRate: number): bigint {
    // Fee = debt * (baseRate + 0.5%)
    const feeRate = BigInt(baseRate + 50); // base rate + 0.5% floor
    return (debt * feeRate) / 10000n;
  }

  /**
   * Simulate opening a vault
   */
  async simulateOpenVault(params: OpenVaultParams): Promise<{
    valid: boolean;
    icr: number;
    fee: bigint;
    vaultDebt: bigint;
    error?: string;
  }> {
    const price = await this.client.oracle.getPrice();
    const state = await this.getProtocolState();

    if (!state) {
      return { valid: false, icr: 0, fee: 0n, vaultDebt: 0n, error: 'Protocol not initialized' };
    }

    const fee = this.calculateOpeningFee(params.debt, state.protocol.baseRate);
    // Vault debt = user debt + liquidation reserve (NOT fee!)
    const vaultDebt = params.debt + LIQUIDATION_RESERVE;
    const icr = calculateICR(params.collateral, vaultDebt, price.price);

    if (!isVaultHealthy(icr)) {
      return { valid: false, icr, fee, vaultDebt, error: 'ICR below minimum' };
    }

    return { valid: true, icr, fee, vaultDebt };
  }
}
