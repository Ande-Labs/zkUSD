import { getNetworkConfig, getProverEndpoints } from '@zkusd/config';
import type { NetworkId } from '@zkusd/config';

// Default Network — change this single value to switch the entire app to mainnet
export const DEFAULT_NETWORK: NetworkId = 'testnet4';

// Protocol Constants — derived from config package for the active network
const _config = getNetworkConfig(DEFAULT_NETWORK);
export const PROTOCOL = {
  MCR: _config.protocolParams.mcr, // 110% Minimum Collateral Ratio (basis points)
  CCR: _config.protocolParams.ccr, // 150% Critical Collateral Ratio (basis points)
  MIN_DEBT: _config.protocolParams.minDebt,
  GAS_COMPENSATION: _config.protocolParams.gasCompensation,
  DECIMALS: 8,
  LIQUIDATION_BONUS_BPS: _config.protocolParams.liquidationBonusBps,
  REDEMPTION_FEE_FLOOR_BPS: _config.protocolParams.redemptionFeeFloorBps,
} as const;

// Network Configuration — derived from config package
export const NETWORKS = {
  testnet4: {
    name: 'Testnet4' as const,
    explorerUrl: getNetworkConfig('testnet4').explorerUrl,
    explorerApiUrl: getNetworkConfig('testnet4').explorerApiUrl,
    charmsProverUrl: getProverEndpoints('testnet4')[0].url,
  },
  mainnet: {
    name: 'Mainnet' as const,
    explorerUrl: getNetworkConfig('mainnet').explorerUrl,
    explorerApiUrl: getNetworkConfig('mainnet').explorerApiUrl,
    charmsProverUrl: getProverEndpoints('mainnet')[0].url,
  },
} as const;

export type { NetworkId };

// Refresh Intervals (ms)
export const REFRESH_INTERVALS = {
  price: 60_000, // 1 minute
  fees: 120_000, // 2 minutes
  blockHeight: 30_000, // 30 seconds
  balance: 30_000, // 30 seconds
} as const;

// UI Constants
export const UI = {
  MAX_DECIMALS_DISPLAY: 4,
  TOAST_DURATION: 5000,
  DEBOUNCE_MS: 300,
} as const;
