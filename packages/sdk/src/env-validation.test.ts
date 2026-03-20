// SDK Environment Validation Tests
import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import {
  validateSdkEnv,
  validateSdkEnvOrThrow,
  buildSdkConfig,
  getDefaultProverUrl,
  getDefaultMempoolUrl,
} from './env-validation';

describe('SDK Environment Validation', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    // Reset env before each test
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  describe('validateSdkEnv', () => {
    it('should return valid config with defaults', () => {
      const result = validateSdkEnv();

      expect(result.isValid).toBe(true);
      expect(result.errors).toHaveLength(0);
      expect(result.config.network).toBe('testnet4');
    });

    it('should accept valid network from env', () => {
      process.env.ZKUSD_NETWORK = 'mainnet';

      const result = validateSdkEnv();

      expect(result.isValid).toBe(true);
      expect(result.config.network).toBe('mainnet');
    });

    it('should error on invalid network', () => {
      const result = validateSdkEnv({ network: 'invalid' as 'testnet4' });

      expect(result.isValid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
      expect(result.errors[0]).toContain('Invalid network');
    });

    it('should validate prover URL format', () => {
      const result = validateSdkEnv({ proverUrl: 'not-a-url' });

      expect(result.isValid).toBe(false);
      expect(result.errors[0]).toContain('Invalid prover URL');
    });

    it('should accept valid prover URL', () => {
      const result = validateSdkEnv({ proverUrl: 'https://prover.example.com/prove' });

      expect(result.isValid).toBe(true);
      expect(result.config.proverUrl).toBe('https://prover.example.com/prove');
    });

    it('should warn when no prover URL is set', () => {
      const result = validateSdkEnv({ proverUrl: undefined });

      expect(result.isValid).toBe(true);
      expect(result.warnings.some(w => w.includes('read-only mode'))).toBe(true);
    });

    it('should warn for mainnet without prover', () => {
      const result = validateSdkEnv({ network: 'mainnet' });

      expect(result.warnings.some(w => w.includes('Mainnet'))).toBe(true);
    });

    it('should warn for regtest network', () => {
      const result = validateSdkEnv({ network: 'regtest' });

      expect(result.warnings.some(w => w.includes('regtest'))).toBe(true);
    });
  });

  describe('validateSdkEnvOrThrow', () => {
    it('should return config on valid input', () => {
      const config = validateSdkEnvOrThrow({ network: 'testnet4' });

      expect(config.network).toBe('testnet4');
    });

    it('should throw on invalid input', () => {
      expect(() => {
        validateSdkEnvOrThrow({ proverUrl: 'not-a-url' });
      }).toThrow('SDK environment validation failed');
    });
  });

  describe('buildSdkConfig', () => {
    it('should build config with explicit options', () => {
      const config = buildSdkConfig({
        network: 'mainnet',
        proverUrl: 'https://prover.example.com/prove',
      });

      expect(config.network).toBe('mainnet');
      expect(config.proverUrl).toBe('https://prover.example.com/prove');
    });

    it('should use defaults when no options provided', () => {
      const config = buildSdkConfig();

      expect(config.network).toBe('testnet4');
    });
  });

  describe('getDefaultProverUrl', () => {
    it('should return correct URL for testnet4', () => {
      const url = getDefaultProverUrl('testnet4');
      expect(url).toContain('charms.dev');
    });

    it('should return correct URL for mainnet', () => {
      const url = getDefaultProverUrl('mainnet');
      expect(url).toContain('charms.dev');
    });

    it('should return localhost for regtest', () => {
      const url = getDefaultProverUrl('regtest');
      expect(url).toContain('localhost');
    });
  });

  describe('getDefaultMempoolUrl', () => {
    it('should return correct URL for testnet4', () => {
      const url = getDefaultMempoolUrl('testnet4');
      expect(url).toContain('mempool.space/testnet4');
    });

    it('should return correct URL for mainnet', () => {
      const url = getDefaultMempoolUrl('mainnet');
      expect(url).toBe('https://mempool.space/api');
    });

    it('should return localhost for regtest', () => {
      const url = getDefaultMempoolUrl('regtest');
      expect(url).toContain('localhost');
    });
  });
});
