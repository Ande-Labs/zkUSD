// Environment Variable Validation
// Validates all required environment variables at startup
// Throws clear errors if variables are missing or invalid

// ============================================================================
// Types
// ============================================================================

export interface EnvValidationResult {
  isValid: boolean;
  errors: string[];
  warnings: string[];
  config: ValidatedEnvConfig;
}

export interface ValidatedEnvConfig {
  network: 'testnet4' | 'mainnet';
  mempoolApiUrl: string;
  explorerUrl: string;
  proverUrl: string | null;
  sentryDsn: string | null;
  isDemoMode: boolean;
}

// ============================================================================
// Validation Schema
// ============================================================================

interface EnvVarConfig {
  name: string;
  required: boolean;
  validator?: (value: string) => boolean;
  errorMessage?: string;
  defaultValue?: string;
}

const ENV_SCHEMA: EnvVarConfig[] = [
  {
    name: 'NEXT_PUBLIC_NETWORK',
    required: true,
    validator: (value) => ['testnet4', 'mainnet'].includes(value),
    errorMessage: 'NEXT_PUBLIC_NETWORK must be either "testnet4" or "mainnet"',
    defaultValue: 'testnet4',
  },
  {
    name: 'NEXT_PUBLIC_EXPLORER_API_URL',
    required: false,
    validator: (value) => isValidUrl(value),
    errorMessage: 'NEXT_PUBLIC_EXPLORER_API_URL must be a valid URL',
  },
  {
    name: 'NEXT_PUBLIC_EXPLORER_URL',
    required: false,
    validator: (value) => isValidUrl(value),
    errorMessage: 'NEXT_PUBLIC_EXPLORER_URL must be a valid URL',
  },
  {
    name: 'NEXT_PUBLIC_PROVER_URL',
    required: false,
    validator: (value) => value === '' || isValidUrl(value),
    errorMessage: 'NEXT_PUBLIC_PROVER_URL must be a valid URL or empty for demo mode',
  },
  {
    name: 'NEXT_PUBLIC_SENTRY_DSN',
    required: false,
    validator: (value) => value === '' || isValidDsn(value),
    errorMessage: 'NEXT_PUBLIC_SENTRY_DSN must be a valid Sentry DSN',
  },
];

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

function isValidDsn(value: string): boolean {
  // Basic Sentry DSN format: https://key@o123.ingest.sentry.io/123
  return /^https:\/\/[a-f0-9]+@[^/]+\/\d+$/.test(value);
}

function getEnvVar(name: string): string | undefined {
  // Access process.env dynamically to support both server and client
  if (typeof window !== 'undefined') {
    // Client-side: only NEXT_PUBLIC_ vars are available
    return (globalThis as Record<string, unknown>)[name] as string | undefined;
  }
  return process.env[name];
}

// ============================================================================
// Main Validation Function
// ============================================================================

/**
 * Validate all environment variables at startup
 * Returns validation result with errors, warnings, and validated config
 */
export function validateEnv(): EnvValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  // Validate each variable
  for (const config of ENV_SCHEMA) {
    const value = process.env[config.name];

    if (config.required && !value && !config.defaultValue) {
      errors.push(`Missing required environment variable: ${config.name}`);
      continue;
    }

    if (value && config.validator && !config.validator(value)) {
      errors.push(config.errorMessage || `Invalid value for ${config.name}`);
    }
  }

  // Build validated config
  const networkEnv = process.env.NEXT_PUBLIC_NETWORK || 'testnet4';
  // Validate network, default to testnet4 if invalid (error already recorded)
  const validNetworks = ['testnet4', 'mainnet'];
  const network = validNetworks.includes(networkEnv) ? networkEnv as 'testnet4' | 'mainnet' : 'testnet4';
  const proverUrl = process.env.NEXT_PUBLIC_PROVER_URL || null;

  // Determine default API URLs based on network
  const defaultApiUrls = {
    testnet4: {
      mempoolApi: 'https://mempool.space/testnet4/api',
      explorer: 'https://mempool.space/testnet4',
    },
    mainnet: {
      mempoolApi: 'https://mempool.space/api',
      explorer: 'https://mempool.space',
    },
  };

  const config: ValidatedEnvConfig = {
    network,
    mempoolApiUrl: process.env.NEXT_PUBLIC_EXPLORER_API_URL || defaultApiUrls[network].mempoolApi,
    explorerUrl: process.env.NEXT_PUBLIC_EXPLORER_URL || defaultApiUrls[network].explorer,
    proverUrl: proverUrl || null,
    sentryDsn: process.env.NEXT_PUBLIC_SENTRY_DSN || null,
    isDemoMode: !proverUrl,
  };

  // Add warnings for non-critical issues
  if (config.isDemoMode) {
    warnings.push('NEXT_PUBLIC_PROVER_URL not set - running in demo mode with simulated transactions');
  }

  if (!config.sentryDsn) {
    warnings.push('NEXT_PUBLIC_SENTRY_DSN not set - error tracking disabled');
  }

  // Warn if using mainnet without prover
  if (network === 'mainnet' && config.isDemoMode) {
    warnings.push('WARNING: Mainnet selected but no prover URL configured - this is unusual');
  }

  return {
    isValid: errors.length === 0,
    errors,
    warnings,
    config,
  };
}

/**
 * Validate and throw on error (for use at app startup)
 * Call this in _app.tsx or layout.tsx to fail fast on invalid config
 */
export function validateEnvOrThrow(): ValidatedEnvConfig {
  const result = validateEnv();

  if (!result.isValid) {
    const errorMessage = [
      '=== Environment Variable Validation Failed ===',
      '',
      'The following environment variables are missing or invalid:',
      ...result.errors.map((e) => `  - ${e}`),
      '',
      'Please check your .env.local file or environment configuration.',
      'See .env.example for required variables.',
      '',
    ].join('\n');

    console.error(errorMessage);
    throw new Error(`Environment validation failed: ${result.errors.join('; ')}`);
  }

  // Log warnings
  if (result.warnings.length > 0) {
    console.warn('[env-validation] Warnings:');
    result.warnings.forEach((w) => console.warn(`  - ${w}`));
  }

  return result.config;
}

/**
 * Get validated config without throwing
 * Returns null if validation fails
 */
export function getValidatedEnvConfig(): ValidatedEnvConfig | null {
  const result = validateEnv();
  return result.isValid ? result.config : null;
}

// ============================================================================
// Singleton validated config (lazy-loaded)
// ============================================================================

let _validatedConfig: ValidatedEnvConfig | null = null;

/**
 * Get the validated environment config (cached)
 * Validates on first access
 */
export function getEnvConfig(): ValidatedEnvConfig {
  if (!_validatedConfig) {
    _validatedConfig = validateEnvOrThrow();
  }
  return _validatedConfig;
}

/**
 * Check if running in demo mode
 */
export function isDemoMode(): boolean {
  return getEnvConfig().isDemoMode;
}

/**
 * Get current network
 */
export function getNetwork(): 'testnet4' | 'mainnet' {
  return getEnvConfig().network;
}
