/**
 * Custom hook wrapper for next-intl useTranslations
 *
 * NOTE: This is a stub implementation. Install next-intl to enable full i18n:
 * pnpm add next-intl
 *
 * Usage (after installing next-intl):
 * ```tsx
 * const t = useTranslations('wallet');
 * return <button>{t('connectWallet')}</button>;
 * ```
 */

// Stub implementation that returns the key as-is
// Replace with actual next-intl import after installation:
// import { useTranslations as useNextIntlTranslations } from 'next-intl';

type TranslationFunction = (key: string, params?: Record<string, unknown>) => string;

export function useTranslations(_namespace?: string): TranslationFunction {
  // Stub: returns the key itself (useful for development)
  return (key: string) => key;
}

// Type-safe translation keys based on the message structure
export type TranslationNamespace =
  | 'common'
  | 'navigation'
  | 'wallet'
  | 'vault'
  | 'vaultStatus'
  | 'stabilityPool'
  | 'positions'
  | 'utxo'
  | 'errors'
  | 'home'
  | 'footer'
  | 'protocol'
  | 'demo'
  | 'modal';
