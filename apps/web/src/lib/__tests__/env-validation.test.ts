// Web App Environment Validation Tests
import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import {
  validateEnv,
  validateEnvOrThrow,
  getValidatedEnvConfig,
  isDemoMode,
  getNetwork,
} from '../env-validation';

describe('Web App Environment Validation', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    // Reset env before each test
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  describe('validateEnv', () => {
    it('should return valid config with defaults', () => {
      const result = validateEnv();

      expect(result.isValid).toBe(true);
      expect(result.errors).toHaveLength(0);
      expect(result.config.network).toBe('testnet4');
    });

    it('should accept testnet4 network', () => {
      process.env.NEXT_PUBLIC_NETWORK = 'testnet4';

      const result = validateEnv();

      expect(result.isValid).toBe(true);
      expect(result.config.network).toBe('testnet4');
    });

    it('should accept mainnet network', () => {
      process.env.NEXT_PUBLIC_NETWORK = 'mainnet';

      const result = validateEnv();

      expect(result.isValid).toBe(true);
      expect(result.config.network).toBe('mainnet');
    });

    it('should error on invalid network', () => {
      process.env.NEXT_PUBLIC_NETWORK = 'invalid_network';

      const result = validateEnv();

      expect(result.isValid).toBe(false);
      expect(result.errors.some(e => e.includes('NEXT_PUBLIC_NETWORK'))).toBe(true);
    });

    it('should validate explorer URL format', () => {
      process.env.NEXT_PUBLIC_EXPLORER_API_URL = 'not-a-valid-url';

      const result = validateEnv();

      expect(result.isValid).toBe(false);
      expect(result.errors.some(e => e.includes('NEXT_PUBLIC_EXPLORER_API_URL'))).toBe(true);
    });

    it('should accept valid explorer URL', () => {
      process.env.NEXT_PUBLIC_EXPLORER_API_URL = 'https://mempool.space/testnet4/api';

      const result = validateEnv();

      expect(result.isValid).toBe(true);
      expect(result.config.mempoolApiUrl).toBe('https://mempool.space/testnet4/api');
    });

    it('should detect demo mode when prover URL is not set', () => {
      delete process.env.NEXT_PUBLIC_PROVER_URL;

      const result = validateEnv();

      expect(result.isValid).toBe(true);
      expect(result.config.isDemoMode).toBe(true);
      expect(result.warnings.some(w => w.includes('demo mode'))).toBe(true);
    });

    it('should detect non-demo mode when prover URL is set', () => {
      process.env.NEXT_PUBLIC_PROVER_URL = 'https://prover.example.com/prove';

      const result = validateEnv();

      expect(result.isValid).toBe(true);
      expect(result.config.isDemoMode).toBe(false);
    });

    it('should warn for mainnet without prover', () => {
      process.env.NEXT_PUBLIC_NETWORK = 'mainnet';
      delete process.env.NEXT_PUBLIC_PROVER_URL;

      const result = validateEnv();

      expect(result.warnings.some(w => w.includes('Mainnet') && w.includes('unusual'))).toBe(true);
    });

    it('should use default API URLs based on network', () => {
      process.env.NEXT_PUBLIC_NETWORK = 'testnet4';
      delete process.env.NEXT_PUBLIC_EXPLORER_API_URL;

      const result = validateEnv();

      expect(result.config.mempoolApiUrl).toContain('testnet4');
    });

    it('should use mainnet API URLs for mainnet', () => {
      process.env.NEXT_PUBLIC_NETWORK = 'mainnet';
      delete process.env.NEXT_PUBLIC_EXPLORER_API_URL;
      delete process.env.NEXT_PUBLIC_EXPLORER_URL;

      const result = validateEnv();

      expect(result.config.mempoolApiUrl).toBe('https://mempool.space/api');
      expect(result.config.explorerUrl).toBe('https://mempool.space');
    });
  });

  describe('validateEnvOrThrow', () => {
    it('should return config on valid input', () => {
      process.env.NEXT_PUBLIC_NETWORK = 'testnet4';

      const config = validateEnvOrThrow();

      expect(config.network).toBe('testnet4');
    });

    it('should throw on invalid input', () => {
      process.env.NEXT_PUBLIC_NETWORK = 'invalid';

      expect(() => validateEnvOrThrow()).toThrow('Environment validation failed');
    });
  });

  describe('getValidatedEnvConfig', () => {
    it('should return config on valid env', () => {
      process.env.NEXT_PUBLIC_NETWORK = 'testnet4';

      const config = getValidatedEnvConfig();

      expect(config).not.toBeNull();
      expect(config?.network).toBe('testnet4');
    });

    it('should return null on invalid env', () => {
      process.env.NEXT_PUBLIC_NETWORK = 'invalid';

      const config = getValidatedEnvConfig();

      expect(config).toBeNull();
    });
  });

  describe('Sentry DSN validation', () => {
    it('should accept valid Sentry DSN', () => {
      process.env.NEXT_PUBLIC_SENTRY_DSN = 'https://abc123@o123.ingest.sentry.io/456';

      const result = validateEnv();

      expect(result.isValid).toBe(true);
      expect(result.config.sentryDsn).toBe('https://abc123@o123.ingest.sentry.io/456');
    });

    it('should accept empty Sentry DSN', () => {
      process.env.NEXT_PUBLIC_SENTRY_DSN = '';

      const result = validateEnv();

      expect(result.isValid).toBe(true);
      expect(result.config.sentryDsn).toBeNull();
    });

    it('should warn when Sentry DSN is not set', () => {
      delete process.env.NEXT_PUBLIC_SENTRY_DSN;

      const result = validateEnv();

      expect(result.warnings.some(w => w.includes('SENTRY_DSN'))).toBe(true);
    });
  });
});
