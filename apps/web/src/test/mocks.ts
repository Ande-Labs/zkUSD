import { vi } from 'vitest';

// Mock price data
export const mockPriceData = {
  price: 70000,
  source: 'mock',
  timestamp: Date.now(),
  confidence: 100,
};

// Mock wallet state
export const mockWalletConnected = {
  isConnected: true,
  address: 'tb1qtest123456789abcdef',
  publicKey: '02abc123def456789',
  balance: 10_000_000, // 0.1 BTC in sats
  utxos: [
    { txid: 'abc123', vout: 0, value: 5_000_000 },
    { txid: 'def456', vout: 1, value: 5_000_000 },
  ],
  connect: vi.fn(),
  disconnect: vi.fn(),
  signTransaction: vi.fn(),
  signMessage: vi.fn(),
};

export const mockWalletDisconnected = {
  isConnected: false,
  address: null,
  publicKey: null,
  balance: 0,
  utxos: [],
  connect: vi.fn(),
  disconnect: vi.fn(),
  signTransaction: vi.fn(),
  signMessage: vi.fn(),
};

// Mock vault data
export const mockVault = {
  id: 'vault-1234567890abcdef',
  utxo: 'abc123:0',
  owner: '02abc123def456789',
  collateral: 500_000n, // 0.005 BTC
  debt: 1_200_000_000n, // 12 zkUSD (10 + 2 reserve)
  status: 'active' as const,
  createdAt: 126596,
  lastUpdated: 126596,
  interestRateBps: 100,
  accruedInterest: 0n,
  redistributedDebt: 0n,
  redistributedCollateral: 0n,
  insuranceBalance: 0n,
};

// Mock vault metrics
export const mockVaultMetrics = {
  icr: 29166, // ~291.66%
  icrDisplay: '291.7%',
  healthStatus: 'safe' as const,
  liquidationPrice: 26400,
  maxDebt: 31_818_181_818n,
  maxWithdrawable: 311_111n,
  fee: 100_000_000n, // 1 zkUSD
  totalDebt: 1_200_000_000n,
  isValid: true,
  validationError: null,
  isLoading: false,
};

// Mock protocol constants
export const mockProtocol = {
  MCR: 11000, // 110%
  CCR: 15000, // 150%
  MIN_DEBT: 1_000_000_000n, // 10 zkUSD
  GAS_COMPENSATION: 200_000_000n, // 2 zkUSD
  DECIMALS: 8,
  LIQUIDATION_BONUS_BPS: 50,
  REDEMPTION_FEE_FLOOR_BPS: 50,
};

// Create mock usePrice hook
export function createMockUsePrice(data = mockPriceData, isLoading = false) {
  return vi.fn(() => ({
    data,
    isLoading,
    error: null,
    refetch: vi.fn(),
  }));
}

// Create mock useWallet hook
export function createMockUseWallet(connected = true) {
  return vi.fn(() => (connected ? mockWalletConnected : mockWalletDisconnected));
}

// Create mock useVaultMetrics hook
export function createMockUseVaultMetrics(metrics = mockVaultMetrics) {
  return vi.fn(() => metrics);
}
