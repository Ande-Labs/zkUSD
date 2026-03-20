// SDK Environment Variable Validation
// Validates environment configuration for SDK operations
// Provides type-safe access to configuration

import type { Network } from '@zkusd/types';

// ============================================================================
// Types
// ============================================================================

export interface SdkEnvValidationResult {
  isValid: boolean;
  errors: string[];
  warnings: string[];
  config: SdkEnvConfig;
}

export interface SdkEnvConfig {
  network: Network;
  proverUrl: string | null;
  mempoolApiUrl: string;
  charmsApiUrl: string | null;
  debug: boolean;
}

// ============================================================================
// Default Configuration
// ============================================================================

const DEFAULT_MEMPOOL_URLS: Record<Network, string> = {
  mainnet: 'https://mempool.space/api',
  testnet4: 'https://mempool.space/testnet4/api',
  signet: 'https://mempool.space/signet/api',
  regtest: 'http://localhost:8080/api',
};

const DEFAULT_PROVER_URLS: Record<Network, string> = {
  mainnet: 'https://v11.charms.dev/spells/prove',
  testnet4: 'https://v11.charms.dev/spells/prove',
  signet: 'https://v11.charms.dev/spells/prove',
  regtest: 'http://localhost:17784/spells/prove',
};

// ============================================================================
// Validation Helpers
// ============================================================================

function isValidUrl(value: string): boolean {
  try {
    new URL(value);
    return true;
  } catch {
    return false;
  }
}

function isValidNetwork(value: string): value is Network {
  return ['mainnet', 'testnet4', 'signet', 'regtest'].includes(value);
}

// ============================================================================
// Main Validation Function
// ============================================================================

/**
 * Validate SDK environment configuration
 * Can be called with explicit config or will read from environment
 */
export function validateSdkEnv(overrides?: Partial<SdkEnvConfig>): SdkEnvValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  // Determine network from env or override
  const networkEnv = overrides?.network || process.env.ZKUSD_NETWORK || process.env.NEXT_PUBLIC_NETWORK || 'testnet4';

  if (!isValidNetwork(networkEnv)) {
    errors.push(`Invalid network: "${networkEnv}". Must be one of: mainnet, testnet4, signet, regtest`);
  }

  const network = isValidNetwork(networkEnv) ? networkEnv : 'testnet4';

  // Validate prover URL if provided
  const proverUrlEnv = overrides?.proverUrl ||
                       process.env.ZKUSD_PROVER_URL ||
                       process.env.NEXT_PUBLIC_PROVER_URL ||
                       null;

  if (proverUrlEnv && !isValidUrl(proverUrlEnv)) {
    errors.push(`Invalid prover URL: "${proverUrlEnv}". Must be a valid URL`);
  }

  // Validate mempool API URL if provided
  const mempoolUrlEnv = overrides?.mempoolApiUrl ||
                        process.env.ZKUSD_MEMPOOL_API_URL ||
                        process.env.NEXT_PUBLIC_EXPLORER_API_URL ||
                        DEFAULT_MEMPOOL_URLS[network];

  if (!isValidUrl(mempoolUrlEnv)) {
    errors.push(`Invalid mempool API URL: "${mempoolUrlEnv}". Must be a valid URL`);
  }

  // Validate Charms API URL if provided
  const charmsUrlEnv = overrides?.charmsApiUrl ||
                       process.env.ZKUSD_CHARMS_API_URL ||
                       null;

  if (charmsUrlEnv && !isValidUrl(charmsUrlEnv)) {
    errors.push(`Invalid Charms API URL: "${charmsUrlEnv}". Must be a valid URL`);
  }

  // Build config
  const config: SdkEnvConfig = {
    network,
    proverUrl: proverUrlEnv,
    mempoolApiUrl: mempoolUrlEnv,
    charmsApiUrl: charmsUrlEnv,
    debug: process.env.ZKUSD_DEBUG === 'true' || process.env.NODE_ENV === 'development',
  };

  // Add warnings
  if (!proverUrlEnv) {
    warnings.push('No prover URL configured - SDK will operate in read-only mode (no transactions)');
  }

  if (network === 'mainnet' && !proverUrlEnv) {
    warnings.push('WARNING: Mainnet network without prover URL - transactions will fail');
  }

  if (network === 'regtest') {
    warnings.push('Using regtest network - ensure local services are running');
  }

  return {
    isValid: errors.length === 0,
    errors,
    warnings,
    config,
  };
}

/**
 * Validate and throw on error
 */
export function validateSdkEnvOrThrow(overrides?: Partial<SdkEnvConfig>): SdkEnvConfig {
  const result = validateSdkEnv(overrides);

  if (!result.isValid) {
    const errorMessage = [
      '=== SDK Environment Validation Failed ===',
      '',
      'Configuration errors:',
      ...result.errors.map((e) => `  - ${e}`),
      '',
      'Environment variables:',
      '  ZKUSD_NETWORK or NEXT_PUBLIC_NETWORK - Network to use',
      '  ZKUSD_PROVER_URL or NEXT_PUBLIC_PROVER_URL - Prover endpoint',
      '  ZKUSD_MEMPOOL_API_URL - Bitcoin API endpoint',
      '',
    ].join('\n');

    console.error(errorMessage);
    throw new Error(`SDK environment validation failed: ${result.errors.join('; ')}`);
  }

  // Log warnings in debug mode
  if (result.config.debug && result.warnings.length > 0) {
    console.warn('[sdk-env-validation] Warnings:');
    result.warnings.forEach((w) => console.warn(`  - ${w}`));
  }

  return result.config;
}

// ============================================================================
// Configuration Builder
// ============================================================================

/**
 * Build SDK configuration with validation
 * Use this to create typed configuration objects
 */
export function buildSdkConfig(options: {
  network?: Network;
  proverUrl?: string;
  mempoolApiUrl?: string;
  debug?: boolean;
} = {}): SdkEnvConfig {
  return validateSdkEnvOrThrow({
    network: options.network,
    proverUrl: options.proverUrl,
    mempoolApiUrl: options.mempoolApiUrl,
    debug: options.debug,
  });
}

/**
 * Get default prover URL for a network
 */
export function getDefaultProverUrl(network: Network): string {
  return DEFAULT_PROVER_URLS[network];
}

/**
 * Get default mempool API URL for a network
 */
export function getDefaultMempoolUrl(network: Network): string {
  return DEFAULT_MEMPOOL_URLS[network];
}
