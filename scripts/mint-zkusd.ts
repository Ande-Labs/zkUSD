#!/usr/bin/env npx ts-node
/**
 * zkUSD CLI Mint Script
 *
 * Unified command to mint zkUSD by opening a new vault.
 * Builds spell → proves → signs → broadcasts in one step.
 *
 * Usage:
 *   WALLET_WIF="cXXXX..." npx ts-node scripts/mint-zkusd.ts --collateral 500000 --debt 10
 *
 * Arguments:
 *   --collateral <sats>   BTC collateral in satoshis (e.g., 500000 = 0.005 BTC)
 *   --debt <zkusd>        zkUSD to mint in whole units (e.g., 10 = 10.00 zkUSD)
 *   --price <usd>         BTC price in USD (default: 100000)
 *   --fee-rate <sat/vb>   Fee rate override (default: auto from mempool.space)
 *   --dry-run             Build and prove but don't broadcast
 *
 * Environment:
 *   WALLET_WIF            Wallet private key in WIF format (required)
 */

import * as fs from 'fs';
import * as path from 'path';
import { BitcoinSigner, decodeTransaction } from './lib/bitcoin-signer';
import { TESTNET4_CONFIG } from '../packages/config/src/testnet4';

// ============================================================================
// Constants
// ============================================================================

const MEMPOOL_API = 'https://mempool.space/testnet4/api';
const PROVER_URL = 'https://v11.charms.dev/spells/prove';
const SPELL_VERSION = 9;
const LIQUIDATION_RESERVE = 200_000_000; // 2 zkUSD (8 decimals)
const TOKEN_DECIMALS = 1e8;
const DEFAULT_BTC_PRICE = 10_000_000_000_000; // $100,000 with 8 decimals
const MIN_FEE_UTXO = 50_000; // Minimum sats for fee UTXO
const VAULT_STATUS_ACTIVE = 'Active';
const DEFAULT_INTEREST_RATE_BPS = 100;
const DEFAULT_BASE_RATE_BPS = 50;

// WASM binary paths (relative to project root)
const WASM_DIR = path.resolve(__dirname, '../apps/web/public/wasm');

// ============================================================================
// Helpers
// ============================================================================

function hexToBytes(hex: string, length: number): number[] {
  const clean = hex.replace(/^0x/, '');
  const bytes: number[] = [];
  for (let i = 0; i < clean.length; i += 2) {
    bytes.push(parseInt(clean.substring(i, i + 2), 16));
  }
  while (bytes.length < length) bytes.push(0);
  return bytes.slice(0, length);
}

function generateVaultId(fundingUtxo: string): string {
  const input = `vault:${fundingUtxo}`;
  let hash = 0;
  for (let i = 0; i < input.length; i++) {
    hash = ((hash << 5) - hash) + input.charCodeAt(i);
  }
  const hexPart = Math.abs(hash).toString(16).padStart(16, '0');
  return hexPart.repeat(4);
}

function safeToNumber(value: bigint | number, label: string): number {
  const n = typeof value === 'bigint' ? Number(value) : value;
  if (!Number.isSafeInteger(n)) {
    throw new Error(`${label} value ${n} exceeds safe integer range`);
  }
  return n;
}

async function fetchJson(url: string): Promise<unknown> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`API error ${res.status}: ${await res.text()}`);
  return res.json();
}

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`API error ${res.status}: ${await res.text()}`);
  return res.text();
}

function loadWasmBase64(filename: string): string {
  const filePath = path.join(WASM_DIR, filename);
  if (!fs.existsSync(filePath)) {
    throw new Error(`WASM binary not found: ${filePath}`);
  }
  const buffer = fs.readFileSync(filePath);
  return buffer.toString('base64');
}

// ============================================================================
// CLI Argument Parsing
// ============================================================================

interface CliArgs {
  collateralSats: number;
  debtZkusd: number;
  btcPriceUsd: number;
  feeRateOverride?: number;
  dryRun: boolean;
}

function parseArgs(): CliArgs {
  const args = process.argv.slice(2);
  let collateralSats = 0;
  let debtZkusd = 0;
  let btcPriceUsd = 100_000;
  let feeRateOverride: number | undefined;
  let dryRun = false;

  for (let i = 0; i < args.length; i++) {
    switch (args[i]) {
      case '--collateral':
        collateralSats = parseInt(args[++i], 10);
        break;
      case '--debt':
        debtZkusd = parseFloat(args[++i]);
        break;
      case '--price':
        btcPriceUsd = parseFloat(args[++i]);
        break;
      case '--fee-rate':
        feeRateOverride = parseInt(args[++i], 10);
        break;
      case '--dry-run':
        dryRun = true;
        break;
      default:
        console.error(`Unknown argument: ${args[i]}`);
        process.exit(1);
    }
  }

  if (!collateralSats || !debtZkusd) {
    console.error('Usage: WALLET_WIF="..." npx ts-node scripts/mint-zkusd.ts --collateral <sats> --debt <zkusd>');
    console.error('');
    console.error('Example: WALLET_WIF="cXXX..." npx ts-node scripts/mint-zkusd.ts --collateral 500000 --debt 10');
    process.exit(1);
  }

  return { collateralSats, debtZkusd, btcPriceUsd, feeRateOverride, dryRun };
}

// ============================================================================
// Main Mint Flow
// ============================================================================

async function main() {
  const args = parseArgs();
  const walletWif = process.env.WALLET_WIF;

  if (!walletWif) {
    console.error('ERROR: WALLET_WIF environment variable not set');
    console.error('  export WALLET_WIF="cXXXXXXX..."');
    process.exit(1);
  }

  // Convert debt to base units (8 decimals)
  const debtBaseUnits = Math.round(args.debtZkusd * TOKEN_DECIMALS);
  const btcPrice = Math.round(args.btcPriceUsd * TOKEN_DECIMALS);

  console.log('='.repeat(60));
  console.log('  zkUSD CLI Mint');
  console.log('='.repeat(60));
  console.log('');

  // ── Step 1: Initialize wallet ──
  console.log('[1/8] Initializing wallet...');
  const signer = new BitcoinSigner({ privateKeyWif: walletWif });
  const address = signer.getAddress();
  const pubkey = signer.getPublicKeyHex();
  console.log(`  Address: ${address}`);
  console.log(`  Pubkey:  ${pubkey}`);
  console.log('');

  // ── Step 2: Fetch chain state ──
  console.log('[2/8] Fetching chain state...');
  const [blockHeight, feeEstimates] = await Promise.all([
    fetchText(`${MEMPOOL_API}/blocks/tip/height`).then(Number),
    fetchJson(`${MEMPOOL_API}/v1/fees/recommended`) as Promise<{ halfHourFee: number }>,
  ]);
  const feeRate = args.feeRateOverride ?? Math.max(feeEstimates.halfHourFee, 2);
  console.log(`  Block height: ${blockHeight}`);
  console.log(`  Fee rate: ${feeRate} sat/vB`);
  console.log('');

  // ── Step 3: Select UTXOs ──
  console.log('[3/8] Selecting UTXOs...');
  const utxos = await fetchJson(`${MEMPOOL_API}/address/${address}/utxo`) as Array<{
    txid: string; vout: number; value: number; status: { confirmed: boolean };
  }>;

  const confirmedUtxos = utxos
    .filter(u => u.status.confirmed)
    .sort((a, b) => b.value - a.value);

  if (confirmedUtxos.length === 0) {
    console.error('ERROR: No confirmed UTXOs available');
    process.exit(1);
  }

  // Skip protocol state UTXOs (they're not ours to spend)
  const protocolUtxos = new Set([
    TESTNET4_CONFIG.contracts.vaultManager.stateUtxo,
    TESTNET4_CONFIG.contracts.zkusdToken.stateUtxo,
    TESTNET4_CONFIG.contracts.priceOracle.stateUtxo,
    TESTNET4_CONFIG.contracts.stabilityPool.stateUtxo,
  ]);

  const spendableUtxos = confirmedUtxos.filter(
    u => !protocolUtxos.has(`${u.txid}:${u.vout}`)
  );

  if (spendableUtxos.length === 0) {
    console.error('ERROR: No spendable UTXOs (all are protocol state UTXOs)');
    process.exit(1);
  }

  // Select collateral UTXO (must cover collateral amount)
  const collateralUtxo = spendableUtxos.find(u => u.value >= args.collateralSats);
  if (!collateralUtxo) {
    console.error(`ERROR: No UTXO large enough for ${args.collateralSats} sats collateral`);
    console.error(`  Largest available: ${spendableUtxos[0]?.value ?? 0} sats`);
    process.exit(1);
  }

  // Select fee UTXO (different from collateral, must cover fees)
  const feeUtxo = spendableUtxos.find(
    u => u.txid !== collateralUtxo.txid || u.vout !== collateralUtxo.vout
  );
  if (!feeUtxo || feeUtxo.value < MIN_FEE_UTXO) {
    console.error(`ERROR: No fee UTXO available (need separate UTXO with >= ${MIN_FEE_UTXO} sats)`);
    process.exit(1);
  }

  const collateralUtxoId = `${collateralUtxo.txid}:${collateralUtxo.vout}`;
  const feeUtxoId = `${feeUtxo.txid}:${feeUtxo.vout}`;

  console.log(`  Collateral UTXO: ${collateralUtxoId} (${collateralUtxo.value} sats)`);
  console.log(`  Fee UTXO:        ${feeUtxoId} (${feeUtxo.value} sats)`);
  console.log('');

  // ── Step 4: Build spell ──
  console.log('[4/8] Building spell...');
  const config = TESTNET4_CONFIG;
  const ps = config.protocolState;

  const adminBytes = hexToBytes(config.addresses.admin, 32);
  const tokenAppIdBytes = hexToBytes(config.contracts.zkusdToken.appId, 32);
  const spAppIdBytes = hexToBytes(config.contracts.stabilityPool.appId, 32);
  const oracleAppIdBytes = hexToBytes(config.contracts.priceOracle.appId, 32);

  const vaultId = generateVaultId(collateralUtxoId);
  const vaultDebt = debtBaseUnits + LIQUIDATION_RESERVE;

  const currentVmState = {
    protocol: {
      total_collateral: ps?.totalCollateral ?? 0,
      total_debt: ps?.totalDebt ?? 0,
      active_vault_count: ps?.activeVaultCount ?? 0,
      base_rate: ps?.baseRate ?? DEFAULT_BASE_RATE_BPS,
      last_fee_update_block: ps?.lastFeeUpdateBlock ?? 0,
      admin: adminBytes,
      is_paused: false,
    },
    zkusd_token_id: tokenAppIdBytes,
    stability_pool_id: spAppIdBytes,
    price_oracle_id: oracleAppIdBytes,
    active_pool: adminBytes,
    default_pool: adminBytes,
  };

  const updatedVmState = {
    protocol: {
      total_collateral: (ps?.totalCollateral ?? 0) + args.collateralSats,
      total_debt: (ps?.totalDebt ?? 0) + vaultDebt,
      active_vault_count: (ps?.activeVaultCount ?? 0) + 1,
      base_rate: ps?.baseRate ?? DEFAULT_BASE_RATE_BPS,
      last_fee_update_block: blockHeight,
      admin: adminBytes,
      is_paused: false,
    },
    zkusd_token_id: tokenAppIdBytes,
    stability_pool_id: spAppIdBytes,
    price_oracle_id: oracleAppIdBytes,
    active_pool: adminBytes,
    default_pool: adminBytes,
  };

  const currentTokenSupply = ps?.tokenTotalSupply ?? 0;
  const vmAppIdBytes = hexToBytes(config.contracts.vaultManager.appId, 32);

  const tokenState = {
    admin: adminBytes,
    authorized_minter: vmAppIdBytes,
    total_supply: currentTokenSupply,
  };

  const updatedTokenState = {
    admin: adminBytes,
    authorized_minter: vmAppIdBytes,
    total_supply: currentTokenSupply + debtBaseUnits,
  };

  const vaultState = {
    id: hexToBytes(vaultId, 32),
    owner: hexToBytes(pubkey, 32),
    collateral: args.collateralSats,
    debt: vaultDebt,
    created_at: blockHeight,
    last_updated: blockHeight,
    status: VAULT_STATUS_ACTIVE,
    interest_rate_bps: DEFAULT_INTEREST_RATE_BPS,
    accrued_interest: 0,
    redistributed_debt: 0,
    redistributed_collateral: 0,
    insurance_balance: 0,
  };

  const spell = {
    version: SPELL_VERSION,
    apps: {
      '$00': config.contracts.vaultManager.appRef,
      '$01': config.contracts.zkusdToken.appRef.replace('n/', 't/'),
      '$02': config.contracts.zkusdToken.appRef,
    },
    public_inputs: {
      '$00': {
        price: btcPrice,
        timestamp_block: blockHeight,
        source: 'Mock',
        confidence: 100,
      },
    },
    private_inputs: {
      '$00': {
        op: 16, // OPEN_VAULT
        vault_id: hexToBytes(vaultId, 32),
        collateral: args.collateralSats,
        debt: debtBaseUnits,
        flash_purpose: null,
        rescuer_discount: null,
        coverage: null,
        premium: null,
        trigger_icr: null,
        insurance_id: null,
        new_owner: null,
      },
      '$02': {
        op: 2, // OP_MINT
        from: null,
        to: hexToBytes(pubkey, 32),
        amount: debtBaseUnits,
      },
    },
    ins: [
      { utxo: config.contracts.vaultManager.stateUtxo, charms: { '$00': currentVmState } },
      { utxo: collateralUtxoId, charms: {} },
      { utxo: config.contracts.zkusdToken.stateUtxo, charms: { '$02': tokenState } },
    ],
    outs: [
      { address: config.addresses.outputAddress, charms: { '$00': updatedVmState } },
      { address, charms: { '$00': vaultState } },
      { address: config.addresses.outputAddress, charms: { '$02': updatedTokenState } },
      { address, charms: { '$01': debtBaseUnits } },
      { address, charms: {} },
    ],
  };

  console.log(`  Vault ID:     ${vaultId}`);
  console.log(`  Collateral:   ${args.collateralSats} sats (${(args.collateralSats / 1e8).toFixed(8)} BTC)`);
  console.log(`  Debt:         ${args.debtZkusd} zkUSD (+ 2 zkUSD reserve = ${vaultDebt / TOKEN_DECIMALS} total)`);
  console.log(`  BTC Price:    $${args.btcPriceUsd.toLocaleString()}`);
  console.log(`  New supply:   ${(currentTokenSupply + debtBaseUnits) / TOKEN_DECIMALS} zkUSD`);
  console.log('');

  // ── Step 5: Load binaries ──
  console.log('[5/8] Loading WASM binaries...');
  const vmWasm = loadWasmBase64('zkusd-vault-manager-app.wasm');
  const tokenWasm = loadWasmBase64('zkusd-token-app.wasm');

  const binaries: Record<string, string> = {
    [config.contracts.vaultManager.vk]: vmWasm,
    [config.contracts.zkusdToken.vk]: tokenWasm,
  };
  console.log(`  VaultManager: ${vmWasm.length} bytes (base64)`);
  console.log(`  Token:        ${tokenWasm.length} bytes (base64)`);
  console.log('');

  // ── Step 6: Fetch prev_txs and prove ──
  console.log('[6/8] Proving spell (this may take several minutes)...');

  // Collect unique txids from all inputs + fee UTXO
  const allUtxos = [
    config.contracts.vaultManager.stateUtxo,
    collateralUtxoId,
    config.contracts.zkusdToken.stateUtxo,
    feeUtxoId,
  ];
  const uniqueTxids = [...new Set(allUtxos.map(u => u.split(':')[0]))];

  const prevTxsHex = await Promise.all(
    uniqueTxids.map(txid => fetchText(`${MEMPOOL_API}/tx/${txid}/hex`))
  );

  // Transform spell for prover API: utxo -> utxo_id
  const transformedSpell = {
    ...spell,
    ins: spell.ins.map((input: { utxo: string; charms: Record<string, unknown> }) => ({
      utxo_id: input.utxo,
      charms: input.charms,
    })),
  };

  const proveRequest = {
    spell: transformedSpell,
    binaries,
    prev_txs: prevTxsHex.map(hex => ({ bitcoin: hex })),
    funding_utxo: feeUtxoId,
    funding_utxo_value: feeUtxo.value,
    change_address: address,
    fee_rate: feeRate,
    chain: 'bitcoin',
  };

  const proveResponse = await fetch(PROVER_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(proveRequest),
    signal: AbortSignal.timeout(300_000), // 5 minute timeout
  });

  if (!proveResponse.ok) {
    const errorText = await proveResponse.text();
    console.error(`PROVER ERROR (${proveResponse.status}): ${errorText}`);
    process.exit(1);
  }

  const proveResult = await proveResponse.json() as Array<{ bitcoin: string } | string>;

  // Parse response (supports both wrapped and raw formats)
  const commitTxHex = typeof proveResult[0] === 'string'
    ? proveResult[0]
    : (proveResult[0] as { bitcoin: string }).bitcoin;
  const spellTxHex = typeof proveResult[1] === 'string'
    ? proveResult[1]
    : (proveResult[1] as { bitcoin: string }).bitcoin;

  console.log('  Proof generated successfully!');
  console.log(`  Commit TX: ${commitTxHex.length / 2} bytes`);
  console.log(`  Spell TX:  ${spellTxHex.length / 2} bytes`);
  console.log('');

  if (args.dryRun) {
    console.log('='.repeat(60));
    console.log('  DRY RUN — Transactions not broadcast');
    console.log('='.repeat(60));
    console.log('');
    console.log('Commit TX hex:');
    console.log(commitTxHex);
    console.log('');
    console.log('Spell TX hex:');
    console.log(spellTxHex);
    return;
  }

  // ── Step 7: Sign transactions ──
  console.log('[7/8] Signing transactions...');

  // Decode commit TX to find which inputs to sign
  const commitDecoded = decodeTransaction(commitTxHex);
  const commitInputValues: number[] = [];
  for (const input of commitDecoded.inputs) {
    // Check if this input is our fee UTXO
    if (input.txid === feeUtxo.txid && input.vout === feeUtxo.vout) {
      commitInputValues.push(feeUtxo.value);
    } else {
      // Not our input — use 0 as placeholder (won't be signed)
      commitInputValues.push(0);
    }
  }

  const signedCommitHex = signer.signP2wpkhTransaction(commitTxHex, commitInputValues);
  console.log('  Commit TX signed');

  // Spell TX: the prover creates the spell TX with inputs from the commit TX
  // We need to decode it and find our inputs
  const spellDecoded = decodeTransaction(spellTxHex);
  const commitTxId = commitDecoded.txid;

  const spellInputValues: number[] = [];
  for (const input of spellDecoded.inputs) {
    if (input.txid === commitTxId) {
      // This comes from the commit TX — find its value from commit outputs
      const commitOutput = commitDecoded.outputs[input.vout];
      spellInputValues.push(commitOutput?.value ?? 0);
    } else if (input.txid === collateralUtxo.txid && input.vout === collateralUtxo.vout) {
      spellInputValues.push(collateralUtxo.value);
    } else {
      spellInputValues.push(0);
    }
  }

  const signedSpellHex = signer.signP2wpkhTransaction(spellTxHex, spellInputValues);
  console.log('  Spell TX signed');
  console.log('');

  // ── Step 8: Broadcast ──
  console.log('[8/8] Broadcasting transactions...');

  // Broadcast commit TX
  const commitRes = await fetch(`${MEMPOOL_API}/tx`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' },
    body: signedCommitHex,
  });

  if (!commitRes.ok) {
    const err = await commitRes.text();
    console.error(`COMMIT TX FAILED: ${err}`);
    process.exit(1);
  }

  const commitTxId2 = await commitRes.text();
  console.log(`  Commit TX: ${commitTxId2}`);
  console.log(`  Explorer:  https://mempool.space/testnet4/tx/${commitTxId2}`);

  // Wait for propagation
  console.log('  Waiting 5s for propagation...');
  await new Promise(resolve => setTimeout(resolve, 5000));

  // Broadcast spell TX
  const spellRes = await fetch(`${MEMPOOL_API}/tx`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' },
    body: signedSpellHex,
  });

  if (!spellRes.ok) {
    const err = await spellRes.text();
    console.error(`SPELL TX FAILED: ${err}`);
    console.error('Commit TX was already broadcast. You may need to wait and retry the spell TX.');
    process.exit(1);
  }

  const spellTxId = await spellRes.text();

  console.log(`  Spell TX:  ${spellTxId}`);
  console.log(`  Explorer:  https://mempool.space/testnet4/tx/${spellTxId}`);
  console.log('');

  // ── Success ──
  console.log('='.repeat(60));
  console.log('  MINT SUCCESSFUL!');
  console.log('='.repeat(60));
  console.log('');
  console.log(`  Vault ID:        ${vaultId}`);
  console.log(`  Vault NFT:       ${spellTxId}:1`);
  console.log(`  zkUSD Tokens:    ${spellTxId}:3  (${args.debtZkusd} zkUSD)`);
  console.log(`  BTC Change:      ${spellTxId}:4`);
  console.log(`  VM State:        ${spellTxId}:0`);
  console.log(`  Token State:     ${spellTxId}:2`);
  console.log('');
  console.log('  Update config with new state UTXOs:');
  console.log(`    vaultManager.stateUtxo = "${spellTxId}:0"`);
  console.log(`    zkusdToken.stateUtxo   = "${spellTxId}:2"`);
  console.log('');
  console.log('  Update protocol state:');
  console.log(`    totalCollateral:   ${(ps?.totalCollateral ?? 0) + args.collateralSats}`);
  console.log(`    totalDebt:         ${(ps?.totalDebt ?? 0) + vaultDebt}`);
  console.log(`    activeVaultCount:  ${(ps?.activeVaultCount ?? 0) + 1}`);
  console.log(`    tokenTotalSupply:  ${currentTokenSupply + debtBaseUnits}`);
  console.log('');
}

main().catch((e) => {
  console.error('Fatal error:', e);
  process.exit(1);
});
