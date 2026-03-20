// Oracle Service - Get BTC/USD price from zkUSD oracle
// Includes security hardening: price validation, bounds checking, staleness detection

import type { OraclePrice } from '@zkusd/types';
import type { ZkUsdClient } from './client';

// ============================================================================
// Price Validation Types
// ============================================================================

export interface PriceValidation {
  isValid: boolean;
  reason?: string;
  price: number;
  timestamp: number;
}

export interface PriceHistoryEntry {
  price: number;
  timestamp: number;
  source: string;
}

// ============================================================================
// Security Constants
// ============================================================================

/**
 * Price validation configuration
 * These bounds are designed to protect against oracle manipulation attacks
 */
export const PRICE_SECURITY_CONFIG = {
  // Reasonable BTC price bounds (in USD)
  MIN_PRICE_USD: 10_000,      // $10,000 - historical low protection
  MAX_PRICE_USD: 500_000,     // $500,000 - upper bound protection

  // Maximum allowed price change in 24 hours (50%)
  MAX_CHANGE_24H_PERCENT: 50,

  // Maximum price age before considered stale (1 hour)
  MAX_STALENESS_SECONDS: 3600,

  // Number of historical prices to keep for validation
  PRICE_HISTORY_SIZE: 24,

  // Minimum time between price history entries (15 minutes)
  PRICE_HISTORY_INTERVAL_MS: 15 * 60 * 1000,
} as const;

// ============================================================================
// Price Validation Functions
// ============================================================================

/**
 * Validate a new price against security bounds and historical data
 */
export function validatePrice(
  newPrice: number,
  previousPrice?: number,
  previousTimestamp?: number
): PriceValidation {
  const now = Date.now();
  const timestamp = Math.floor(now / 1000);

  // Check minimum bounds
  if (newPrice < PRICE_SECURITY_CONFIG.MIN_PRICE_USD) {
    return {
      isValid: false,
      reason: `Price $${newPrice.toLocaleString()} is below minimum bound of $${PRICE_SECURITY_CONFIG.MIN_PRICE_USD.toLocaleString()}`,
      price: newPrice,
      timestamp,
    };
  }

  // Check maximum bounds
  if (newPrice > PRICE_SECURITY_CONFIG.MAX_PRICE_USD) {
    return {
      isValid: false,
      reason: `Price $${newPrice.toLocaleString()} exceeds maximum bound of $${PRICE_SECURITY_CONFIG.MAX_PRICE_USD.toLocaleString()}`,
      price: newPrice,
      timestamp,
    };
  }

  // Check price change if we have historical data
  if (previousPrice !== undefined && previousTimestamp !== undefined) {
    const priceChange = Math.abs((newPrice - previousPrice) / previousPrice) * 100;
    const timeDiffSeconds = timestamp - previousTimestamp;
    const timeDiffHours = timeDiffSeconds / 3600;

    // Interpolate max change based on time elapsed (proportional to 24h)
    const maxChangeAllowed = (timeDiffHours / 24) * PRICE_SECURITY_CONFIG.MAX_CHANGE_24H_PERCENT;

    // Only validate if enough time has passed to make the check meaningful (> 1 minute)
    if (timeDiffSeconds > 60 && priceChange > Math.max(maxChangeAllowed, 5)) {
      return {
        isValid: false,
        reason: `Price changed ${priceChange.toFixed(1)}% in ${timeDiffHours.toFixed(2)} hours, exceeds allowed ${maxChangeAllowed.toFixed(1)}%`,
        price: newPrice,
        timestamp,
      };
    }
  }

  return {
    isValid: true,
    price: newPrice,
    timestamp,
  };
}

/**
 * Check if a price timestamp is stale
 */
export function isPriceTimestampStale(
  priceTimestamp: number,
  maxAgeSeconds: number = PRICE_SECURITY_CONFIG.MAX_STALENESS_SECONDS
): boolean {
  const now = Math.floor(Date.now() / 1000);
  const age = now - priceTimestamp;
  return age > maxAgeSeconds;
}

// ============================================================================
// Oracle Service
// ============================================================================

/**
 * Service for interacting with the price oracle
 * Includes security hardening with price validation and staleness checks
 */
export class OracleService {
  private cachedPrice: OraclePrice | null = null;
  private cacheExpiry = 0;
  private cacheDuration = 60_000; // 1 minute cache

  // Price history for security validation
  private priceHistory: PriceHistoryEntry[] = [];

  // Flag to enable/disable strict validation (can be disabled in emergencies)
  private strictValidation = true;

  constructor(private client: ZkUsdClient) {}

  /**
   * Get current BTC/USD price from oracle
   * Fetches real-time price from external APIs with multiple fallbacks
   * Includes security validation for price bounds and sudden changes
   */
  async getPrice(): Promise<OraclePrice> {
    // Return cached price if valid and not stale
    if (this.cachedPrice && Date.now() < this.cacheExpiry) {
      // Even cached prices should be checked for staleness in strict mode
      if (this.strictValidation && isPriceTimestampStale(this.cachedPrice.timestamp)) {
        console.warn('[OracleService] Cached price is stale, fetching fresh price');
      } else {
        return this.cachedPrice;
      }
    }

    // Try to fetch real price from external APIs
    const priceData = await this.fetchExternalPrice();

    if (priceData) {
      const priceUsd = Number(priceData.price) / 100_000_000;
      const timestamp = Math.floor(Date.now() / 1000);

      // Security validation in strict mode
      if (this.strictValidation) {
        const lastHistoryEntry = this.priceHistory[this.priceHistory.length - 1];
        const validation = validatePrice(
          priceUsd,
          lastHistoryEntry?.price,
          lastHistoryEntry?.timestamp
        );

        if (!validation.isValid) {
          console.error(`[OracleService] Price validation failed: ${validation.reason}`);

          // If we have cached data, return it instead of invalid price
          if (this.cachedPrice) {
            console.warn('[OracleService] Returning cached price due to validation failure');
            return this.cachedPrice;
          }

          // If no cached data and validation fails, throw error
          throw new Error(`Oracle price validation failed: ${validation.reason}`);
        }
      }

      const oraclePrice: OraclePrice = {
        price: priceData.price,
        timestamp,
        source: priceData.source,
      };

      // Update price history
      this.recordPriceHistory(priceUsd, timestamp, priceData.source);

      this.cachedPrice = oraclePrice;
      this.cacheExpiry = Date.now() + this.cacheDuration;

      return oraclePrice;
    }

    // If all APIs fail but we have cached data, return it (marked stale)
    if (this.cachedPrice) {
      // Warn if cached price is stale
      if (isPriceTimestampStale(this.cachedPrice.timestamp)) {
        console.warn('[OracleService] Returning stale cached price (all APIs failed)');
      }
      return this.cachedPrice;
    }

    // Last resort: throw error if no price available
    throw new Error('Unable to fetch BTC price from any source');
  }

  /**
   * Get validated price with explicit validation result
   * Use this for critical operations that need to check validation status
   */
  async getValidatedPrice(): Promise<{ price: OraclePrice; validation: PriceValidation }> {
    const price = await this.getPrice();
    const priceUsd = Number(price.price) / 100_000_000;

    const lastHistoryEntry = this.priceHistory[this.priceHistory.length - 1];
    const validation = validatePrice(
      priceUsd,
      lastHistoryEntry?.price,
      lastHistoryEntry?.timestamp
    );

    // Add staleness check to validation
    if (validation.isValid && isPriceTimestampStale(price.timestamp)) {
      return {
        price,
        validation: {
          isValid: false,
          reason: `Price is stale (age: ${Math.floor(Date.now() / 1000) - price.timestamp}s, max: ${PRICE_SECURITY_CONFIG.MAX_STALENESS_SECONDS}s)`,
          price: priceUsd,
          timestamp: price.timestamp,
        },
      };
    }

    return { price, validation };
  }

  /**
   * Fetch real BTC price from external APIs
   */
  private async fetchExternalPrice(): Promise<{ price: bigint; source: 'coingecko' | 'coinbase' | 'kraken' } | null> {
    // Primary: CoinGecko API
    try {
      const response = await fetch(
        'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd'
      );

      if (response.ok) {
        const data = await response.json() as { bitcoin?: { usd?: number } };
        const priceUsd = data.bitcoin?.usd;

        if (typeof priceUsd === 'number' && priceUsd > 0) {
          const price = BigInt(Math.floor(priceUsd * 100_000_000));
          return { price, source: 'coingecko' };
        }
      }
    } catch {
      // Continue to fallback
    }

    // Fallback: Coinbase API
    try {
      const response = await fetch('https://api.coinbase.com/v2/prices/BTC-USD/spot');

      if (response.ok) {
        const data = await response.json() as { data?: { amount?: string } };
        const priceUsd = parseFloat(data.data?.amount ?? '');

        if (!isNaN(priceUsd) && priceUsd > 0) {
          const price = BigInt(Math.floor(priceUsd * 100_000_000));
          return { price, source: 'coinbase' };
        }
      }
    } catch {
      // Continue to fallback
    }

    // Second fallback: Kraken API
    try {
      const response = await fetch('https://api.kraken.com/0/public/Ticker?pair=XBTUSD');

      if (response.ok) {
        const data = await response.json() as { result?: { XXBTZUSD?: { c?: string[] } } };
        const priceStr = data.result?.XXBTZUSD?.c?.[0];
        const priceUsd = parseFloat(priceStr ?? '');

        if (!isNaN(priceUsd) && priceUsd > 0) {
          const price = BigInt(Math.floor(priceUsd * 100_000_000));
          return { price, source: 'kraken' };
        }
      }
    } catch {
      // All APIs failed
    }

    return null;
  }

  /**
   * Get price in USD (as number for display)
   */
  async getPriceUsd(): Promise<number> {
    const price = await this.getPrice();
    return Number(price.price) / 100_000_000;
  }

  /**
   * Check if price is stale (older than threshold)
   */
  async isPriceStale(maxAgeSeconds = 3600): Promise<boolean> {
    const price = await this.getPrice();
    const age = Math.floor(Date.now() / 1000) - price.timestamp;
    return age > maxAgeSeconds;
  }

  /**
   * Build spell to update oracle price (admin only)
   */
  async buildUpdatePriceSpell(newPrice: bigint): Promise<string> {
    // TODO: Generate YAML spell for price update
    throw new Error('Not implemented - build update price spell');
  }

  /**
   * Clear price cache
   */
  clearCache(): void {
    this.cachedPrice = null;
    this.cacheExpiry = 0;
  }

  /**
   * Clear price history (for testing)
   */
  clearHistory(): void {
    this.priceHistory = [];
  }

  /**
   * Enable or disable strict price validation
   * In emergencies, validation can be disabled to allow extreme but legitimate price moves
   */
  setStrictValidation(enabled: boolean): void {
    this.strictValidation = enabled;
    if (!enabled) {
      console.warn('[OracleService] Strict price validation DISABLED - use with caution');
    }
  }

  /**
   * Check if strict validation is enabled
   */
  isStrictValidationEnabled(): boolean {
    return this.strictValidation;
  }

  /**
   * Get current price history (for debugging/monitoring)
   */
  getPriceHistory(): PriceHistoryEntry[] {
    return [...this.priceHistory];
  }

  /**
   * Record price in history for validation
   */
  private recordPriceHistory(price: number, timestamp: number, source: string): void {
    const lastEntry = this.priceHistory[this.priceHistory.length - 1];

    // Only record if enough time has passed since last entry
    if (!lastEntry ||
        (timestamp - lastEntry.timestamp) * 1000 >= PRICE_SECURITY_CONFIG.PRICE_HISTORY_INTERVAL_MS) {
      this.priceHistory.push({ price, timestamp, source });

      // Keep only recent history
      if (this.priceHistory.length > PRICE_SECURITY_CONFIG.PRICE_HISTORY_SIZE) {
        this.priceHistory = this.priceHistory.slice(-PRICE_SECURITY_CONFIG.PRICE_HISTORY_SIZE);
      }
    }
  }
}
