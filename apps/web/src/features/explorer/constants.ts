import {
  TESTNET4_CONFIG,
  TESTNET4_FIRST_MINT_TX,
  TESTNET4_SECOND_MINT_TX,
  TESTNET4_SET_MINTER_TX,
} from '@zkusd/config';
import type { ExplorerContract, ExplorerTx } from './types';

/** Protocol output address for state UTXOs */
export const PROTOCOL_OUTPUT_ADDRESS = TESTNET4_CONFIG.addresses.outputAddress;

/** Mempool.space explorer base URL */
export const EXPLORER_BASE_URL = TESTNET4_CONFIG.explorerUrl;

/** First successful mint transaction */
export const FIRST_MINT_TX = TESTNET4_FIRST_MINT_TX;

/** Deployed contracts with metadata for explorer display */
export const EXPLORER_CONTRACTS: ExplorerContract[] = [
  {
    name: 'VaultManager',
    key: 'vaultManager',
    version: 'V6',
    description: 'Manages vault creation, collateral, and debt tracking',
    appId: TESTNET4_CONFIG.contracts.vaultManager.appId,
    vk: TESTNET4_CONFIG.contracts.vaultManager.vk,
    stateUtxo: TESTNET4_CONFIG.contracts.vaultManager.stateUtxo ?? '',
    deployTxId: TESTNET4_CONFIG.contracts.vaultManager.spellTx ?? '',
  },
  {
    name: 'zkUSD Token',
    key: 'zkusdToken',
    version: 'V8',
    description: 'Fungible stablecoin token with authorized minter',
    appId: TESTNET4_CONFIG.contracts.zkusdToken.appId,
    vk: TESTNET4_CONFIG.contracts.zkusdToken.vk,
    stateUtxo: TESTNET4_CONFIG.contracts.zkusdToken.stateUtxo ?? '',
    deployTxId: TESTNET4_CONFIG.contracts.zkusdToken.spellTx ?? '',
  },
  {
    name: 'Price Oracle',
    key: 'priceOracle',
    version: 'V2',
    description: 'BTC/USD price feed for collateral valuation',
    appId: TESTNET4_CONFIG.contracts.priceOracle.appId,
    vk: TESTNET4_CONFIG.contracts.priceOracle.vk,
    stateUtxo: TESTNET4_CONFIG.contracts.priceOracle.stateUtxo ?? '',
    deployTxId: TESTNET4_CONFIG.contracts.priceOracle.spellTx ?? '',
  },
  {
    name: 'Stability Pool',
    key: 'stabilityPool',
    version: 'V5',
    description: 'Liquidation backstop and reward distribution',
    appId: TESTNET4_CONFIG.contracts.stabilityPool.appId,
    vk: TESTNET4_CONFIG.contracts.stabilityPool.vk,
    stateUtxo: TESTNET4_CONFIG.contracts.stabilityPool.stateUtxo ?? '',
    deployTxId: TESTNET4_CONFIG.contracts.stabilityPool.spellTx ?? '',
  },
];

/** Second successful mint TX */
export const SECOND_MINT_TX = TESTNET4_SECOND_MINT_TX;

/** Known protocol transactions in chronological order */
export const PROTOCOL_TRANSACTIONS: ExplorerTx[] = [
  {
    txid: TESTNET4_CONFIG.contracts.priceOracle.spellTx ?? '',
    type: 'deploy',
    label: 'Deploy Price Oracle V2',
  },
  {
    txid: TESTNET4_CONFIG.contracts.zkusdToken.spellTx ?? '',
    type: 'deploy',
    label: 'Deploy zkUSD Token V8',
  },
  {
    txid: TESTNET4_CONFIG.contracts.vaultManager.spellTx ?? '',
    type: 'deploy',
    label: 'Deploy VaultManager V6',
  },
  {
    txid: TESTNET4_CONFIG.contracts.stabilityPool.spellTx ?? '',
    type: 'deploy',
    label: 'Deploy Stability Pool V5',
  },
  {
    txid: TESTNET4_SET_MINTER_TX,
    type: 'set-minter',
    label: 'Authorize VaultManager as Token Minter',
  },
  {
    txid: FIRST_MINT_TX,
    type: 'mint',
    label: 'First zkUSD Mint (Vault #1)',
    collateralSats: 500_000, // 0.005 BTC
    zkusdMinted: 1_000_000_000n, // 10 zkUSD
  },
  {
    txid: SECOND_MINT_TX,
    type: 'mint',
    label: 'Second zkUSD Mint (Vault #2)',
    collateralSats: 500_000, // 0.005 BTC
    zkusdMinted: 1_000_000_000n, // 10 zkUSD
  },
];
