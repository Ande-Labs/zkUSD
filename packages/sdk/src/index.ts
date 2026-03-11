// zkUSD SDK - Main exports

export { ZkUsdClient, type ZkUsdClientConfig } from './client';
export { VaultService } from './vault';
export { OracleService } from './oracle';
export { StabilityPoolService } from './stability-pool';
export { StakingService } from './staking';
export { SpellBuilder } from './spell-builder';

// Staking types
export type {
  StakingPoolState,
  StakerPosition,
  StakeParams,
  UnstakeParams,
  StakeResult,
  UnstakeResult,
} from './staking';

// Error handling
export {
  ZkUsdError,
  type ZkUsdErrorCode,
  type ZkUsdErrorDetails,
  createVaultError,
  createNetworkError,
  createWalletError,
  createAmountError,
  wrapError,
  createLogger,
  type Logger,
} from './errors';

// Services
export {
  BitcoinApiService,
  ProverService,
  ProverError,
  BinaryService,
  getBinaryService,
} from './services';

// Storage (client-side state management)
export {
  VaultStorage,
  createVaultStorage,
  UtxoVerifier,
  createUtxoVerifier,
} from './storage';

export type {
  TrackedVault,
  VaultStorageData,
  VerificationResult,
  BatchVerificationResult,
} from './storage';

export type {
  Utxo,
  Transaction,
  BlockStatus,
  FeeEstimates,
  Spell,
  SpellApp,
  SpellInput,
  SpellOutput,
  ProveRequest,
  ProveResponse,
  ProverConfig,
  ProverErrorCode,
  BinaryConfig,
  BinaryCache,
} from './services';

// Re-export types for convenience
export * from '@zkusd/types';
