import { act } from '@testing-library/react';
import { describe, expect, it, beforeEach, vi } from 'vitest';
import { useWalletStore } from '../wallet';

// Mock localStorage
const localStorageMock = {
  getItem: vi.fn(),
  setItem: vi.fn(),
  removeItem: vi.fn(),
  clear: vi.fn(),
};
Object.defineProperty(window, 'localStorage', { value: localStorageMock });

// Mock Unisat wallet
const createMockUnisat = (overrides = {}) => ({
  requestAccounts: vi.fn().mockResolvedValue(['tb1qtest123']),
  getAccounts: vi.fn().mockResolvedValue(['tb1qtest123']),
  getPublicKey: vi.fn().mockResolvedValue('02abc123def456'),
  getNetwork: vi.fn().mockResolvedValue('testnet4'),
  switchNetwork: vi.fn().mockResolvedValue(undefined),
  getBalance: vi.fn().mockResolvedValue({ confirmed: 1000000, unconfirmed: 0, total: 1000000 }),
  sendBitcoin: vi.fn(),
  signMessage: vi.fn(),
  signPsbt: vi.fn(),
  on: vi.fn(),
  removeListener: vi.fn(),
  ...overrides,
});

describe('WalletStore', () => {
  beforeEach(() => {
    // Reset store
    act(() => {
      useWalletStore.setState({
        isConnected: false,
        isConnecting: false,
        address: null,
        publicKey: null,
        walletType: null,
        balance: 0,
        isLoadingBalance: false,
        network: 'testnet4',
        error: null,
      });
    });
    vi.clearAllMocks();
    // Remove mock unisat
    delete (window as { unisat?: unknown }).unisat;
  });

  describe('initial state', () => {
    it('starts disconnected', () => {
      const state = useWalletStore.getState();
      expect(state.isConnected).toBe(false);
      expect(state.address).toBeNull();
      expect(state.publicKey).toBeNull();
    });

    it('has default network as testnet4', () => {
      expect(useWalletStore.getState().network).toBe('testnet4');
    });

    it('has no error initially', () => {
      expect(useWalletStore.getState().error).toBeNull();
    });
  });

  describe('connect', () => {
    it('sets error when unisat not installed', async () => {
      await act(async () => {
        await useWalletStore.getState().connect();
      });

      expect(useWalletStore.getState().error).toContain('Unisat wallet not found');
      expect(useWalletStore.getState().isConnected).toBe(false);
    });

    it('connects successfully with unisat', async () => {
      window.unisat = createMockUnisat();

      await act(async () => {
        await useWalletStore.getState().connect();
      });

      const state = useWalletStore.getState();
      expect(state.isConnected).toBe(true);
      expect(state.address).toBe('tb1qtest123');
      expect(state.publicKey).toBe('02abc123def456');
      expect(state.walletType).toBe('unisat');
    });

    it('fetches balance after connecting', async () => {
      const mockUnisat = createMockUnisat();
      window.unisat = mockUnisat;

      await act(async () => {
        await useWalletStore.getState().connect();
      });

      expect(mockUnisat.getBalance).toHaveBeenCalled();
      expect(useWalletStore.getState().balance).toBe(1000000);
    });

    it('sets isConnecting during connection', async () => {
      window.unisat = createMockUnisat({
        requestAccounts: vi.fn().mockImplementation(
          () => new Promise((resolve) => setTimeout(() => resolve(['tb1qtest']), 100))
        ),
      });

      const connectPromise = act(async () => {
        const promise = useWalletStore.getState().connect();
        // Check connecting state immediately
        expect(useWalletStore.getState().isConnecting).toBe(true);
        await promise;
      });

      await connectPromise;
      expect(useWalletStore.getState().isConnecting).toBe(false);
    });

    it('handles connection error', async () => {
      window.unisat = createMockUnisat({
        requestAccounts: vi.fn().mockRejectedValue(new Error('User rejected')),
      });

      await act(async () => {
        await useWalletStore.getState().connect();
      });

      expect(useWalletStore.getState().isConnected).toBe(false);
      expect(useWalletStore.getState().error).toBe('User rejected');
    });

    it('handles no accounts returned', async () => {
      window.unisat = createMockUnisat({
        requestAccounts: vi.fn().mockResolvedValue([]),
      });

      await act(async () => {
        await useWalletStore.getState().connect();
      });

      expect(useWalletStore.getState().isConnected).toBe(false);
      expect(useWalletStore.getState().error).toContain('No accounts');
    });

    it('warns when on wrong network', async () => {
      window.unisat = createMockUnisat({
        getNetwork: vi.fn().mockResolvedValue('mainnet'),
        switchNetwork: vi.fn().mockRejectedValue(new Error('Switch failed')),
      });

      await act(async () => {
        await useWalletStore.getState().connect();
      });

      // Should still connect but with warning
      expect(useWalletStore.getState().isConnected).toBe(true);
      expect(useWalletStore.getState().error).toContain('mainnet');
    });
  });

  describe('disconnect', () => {
    it('clears all connection state', async () => {
      // First connect
      window.unisat = createMockUnisat();
      await act(async () => {
        await useWalletStore.getState().connect();
      });

      expect(useWalletStore.getState().isConnected).toBe(true);

      // Then disconnect
      act(() => {
        useWalletStore.getState().disconnect();
      });

      const state = useWalletStore.getState();
      expect(state.isConnected).toBe(false);
      expect(state.address).toBeNull();
      expect(state.publicKey).toBeNull();
      expect(state.walletType).toBeNull();
      expect(state.balance).toBe(0);
      expect(state.error).toBeNull();
    });
  });

  describe('refreshBalance', () => {
    it('updates balance when connected', async () => {
      window.unisat = createMockUnisat();

      await act(async () => {
        await useWalletStore.getState().connect();
      });

      // Mock new balance
      window.unisat.getBalance = vi.fn().mockResolvedValue({ total: 2000000 });

      await act(async () => {
        await useWalletStore.getState().refreshBalance();
      });

      expect(useWalletStore.getState().balance).toBe(2000000);
    });

    it('does nothing when disconnected', async () => {
      window.unisat = createMockUnisat();

      await act(async () => {
        await useWalletStore.getState().refreshBalance();
      });

      expect(window.unisat.getBalance).not.toHaveBeenCalled();
    });

    it('sets isLoadingBalance during refresh', async () => {
      window.unisat = createMockUnisat({
        getBalance: vi.fn().mockImplementation(
          () => new Promise((resolve) => setTimeout(() => resolve({ total: 1000 }), 50))
        ),
      });

      await act(async () => {
        await useWalletStore.getState().connect();
      });

      const refreshPromise = act(async () => {
        const promise = useWalletStore.getState().refreshBalance();
        expect(useWalletStore.getState().isLoadingBalance).toBe(true);
        await promise;
      });

      await refreshPromise;
      expect(useWalletStore.getState().isLoadingBalance).toBe(false);
    });
  });

  describe('setNetwork', () => {
    it('switches network and refreshes balance', async () => {
      window.unisat = createMockUnisat();

      await act(async () => {
        await useWalletStore.getState().connect();
      });

      await act(async () => {
        await useWalletStore.getState().setNetwork('testnet');
      });

      expect(window.unisat.switchNetwork).toHaveBeenCalledWith('testnet');
      expect(useWalletStore.getState().network).toBe('testnet');
    });

    it('sets error on network switch failure', async () => {
      window.unisat = createMockUnisat({
        switchNetwork: vi.fn().mockRejectedValue(new Error('Switch failed')),
      });

      await act(async () => {
        await useWalletStore.getState().connect();
      });

      // Clear error from connection
      act(() => {
        useWalletStore.getState().setError(null);
      });

      await act(async () => {
        await useWalletStore.getState().setNetwork('mainnet');
      });

      expect(useWalletStore.getState().error).toContain('Failed to switch');
    });
  });

  describe('setError', () => {
    it('sets error message', () => {
      act(() => {
        useWalletStore.getState().setError('Test error');
      });

      expect(useWalletStore.getState().error).toBe('Test error');
    });

    it('clears error with null', () => {
      act(() => {
        useWalletStore.getState().setError('Test error');
        useWalletStore.getState().setError(null);
      });

      expect(useWalletStore.getState().error).toBeNull();
    });
  });
});
