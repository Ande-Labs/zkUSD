import { act } from '@testing-library/react';
import { describe, expect, it, beforeEach, vi } from 'vitest';
import { useVaultsStore, type TrackedVault } from '../vaults';

// Mock localStorage
const localStorageMock = {
  getItem: vi.fn(),
  setItem: vi.fn(),
  removeItem: vi.fn(),
  clear: vi.fn(),
};
Object.defineProperty(window, 'localStorage', { value: localStorageMock });

// Helper to create mock vault
function createMockVault(overrides: Partial<TrackedVault> = {}): TrackedVault {
  return {
    id: `vault-${Math.random().toString(36).slice(2)}`,
    utxo: 'abc123:0',
    owner: '02abc123',
    collateral: 500_000n,
    debt: 1_200_000_000n,
    status: 'active',
    createdAt: 126596,
    lastUpdated: 126596,
    interestRateBps: 100,
    accruedInterest: 0n,
    redistributedDebt: 0n,
    redistributedCollateral: 0n,
    insuranceBalance: 0n,
    ...overrides,
  };
}

describe('VaultsStore', () => {
  beforeEach(() => {
    // Reset store between tests
    act(() => {
      useVaultsStore.setState({ vaults: [] });
    });
    vi.clearAllMocks();
  });

  describe('addVault', () => {
    it('adds a new vault', () => {
      const vault = createMockVault({ id: 'vault-1' });

      act(() => {
        useVaultsStore.getState().addVault(vault);
      });

      expect(useVaultsStore.getState().vaults).toHaveLength(1);
      expect(useVaultsStore.getState().vaults[0].id).toBe('vault-1');
    });

    it('replaces existing vault with same id', () => {
      const vault1 = createMockVault({ id: 'vault-1', collateral: 500_000n });
      const vault2 = createMockVault({ id: 'vault-1', collateral: 1_000_000n });

      act(() => {
        useVaultsStore.getState().addVault(vault1);
        useVaultsStore.getState().addVault(vault2);
      });

      expect(useVaultsStore.getState().vaults).toHaveLength(1);
      expect(useVaultsStore.getState().vaults[0].collateral).toBe(1_000_000n);
    });

    it('preserves other vaults when adding', () => {
      const vault1 = createMockVault({ id: 'vault-1' });
      const vault2 = createMockVault({ id: 'vault-2' });

      act(() => {
        useVaultsStore.getState().addVault(vault1);
        useVaultsStore.getState().addVault(vault2);
      });

      expect(useVaultsStore.getState().vaults).toHaveLength(2);
    });
  });

  describe('updateVault', () => {
    it('updates specific vault properties', () => {
      const vault = createMockVault({ id: 'vault-1', collateral: 500_000n });

      act(() => {
        useVaultsStore.getState().addVault(vault);
        useVaultsStore.getState().updateVault('vault-1', { collateral: 1_000_000n });
      });

      expect(useVaultsStore.getState().vaults[0].collateral).toBe(1_000_000n);
      // Other properties should remain unchanged
      expect(useVaultsStore.getState().vaults[0].debt).toBe(vault.debt);
    });

    it('does not update non-existent vault', () => {
      const vault = createMockVault({ id: 'vault-1' });

      act(() => {
        useVaultsStore.getState().addVault(vault);
        useVaultsStore.getState().updateVault('vault-2', { collateral: 1_000_000n });
      });

      expect(useVaultsStore.getState().vaults).toHaveLength(1);
      expect(useVaultsStore.getState().vaults[0].id).toBe('vault-1');
    });
  });

  describe('removeVault', () => {
    it('removes vault by id', () => {
      const vault = createMockVault({ id: 'vault-1' });

      act(() => {
        useVaultsStore.getState().addVault(vault);
        useVaultsStore.getState().removeVault('vault-1');
      });

      expect(useVaultsStore.getState().vaults).toHaveLength(0);
    });

    it('does not affect other vaults', () => {
      const vault1 = createMockVault({ id: 'vault-1' });
      const vault2 = createMockVault({ id: 'vault-2' });

      act(() => {
        useVaultsStore.getState().addVault(vault1);
        useVaultsStore.getState().addVault(vault2);
        useVaultsStore.getState().removeVault('vault-1');
      });

      expect(useVaultsStore.getState().vaults).toHaveLength(1);
      expect(useVaultsStore.getState().vaults[0].id).toBe('vault-2');
    });
  });

  describe('getVaultById', () => {
    it('returns vault when found', () => {
      const vault = createMockVault({ id: 'vault-1' });

      act(() => {
        useVaultsStore.getState().addVault(vault);
      });

      const found = useVaultsStore.getState().getVaultById('vault-1');
      expect(found).toBeDefined();
      expect(found?.id).toBe('vault-1');
    });

    it('returns undefined when not found', () => {
      const found = useVaultsStore.getState().getVaultById('nonexistent');
      expect(found).toBeUndefined();
    });
  });

  describe('getVaultsByOwner', () => {
    it('returns all vaults for owner', () => {
      const vault1 = createMockVault({ id: 'vault-1', owner: 'owner-a' });
      const vault2 = createMockVault({ id: 'vault-2', owner: 'owner-a' });
      const vault3 = createMockVault({ id: 'vault-3', owner: 'owner-b' });

      act(() => {
        useVaultsStore.getState().addVault(vault1);
        useVaultsStore.getState().addVault(vault2);
        useVaultsStore.getState().addVault(vault3);
      });

      const ownerAVaults = useVaultsStore.getState().getVaultsByOwner('owner-a');
      expect(ownerAVaults).toHaveLength(2);
    });

    it('returns empty array when no vaults for owner', () => {
      const ownerVaults = useVaultsStore.getState().getVaultsByOwner('unknown-owner');
      expect(ownerVaults).toHaveLength(0);
    });
  });

  describe('getActiveVaults', () => {
    it('returns only active vaults', () => {
      const activeVault = createMockVault({ id: 'vault-1', status: 'active' });
      const closedVault = createMockVault({ id: 'vault-2', status: 'closed' });
      const liquidatedVault = createMockVault({ id: 'vault-3', status: 'liquidated' });

      act(() => {
        useVaultsStore.getState().addVault(activeVault);
        useVaultsStore.getState().addVault(closedVault);
        useVaultsStore.getState().addVault(liquidatedVault);
      });

      const activeVaults = useVaultsStore.getState().getActiveVaults();
      expect(activeVaults).toHaveLength(1);
      expect(activeVaults[0].status).toBe('active');
    });
  });

  describe('markPending', () => {
    it('sets pendingTxId and localUpdatedAt', () => {
      const vault = createMockVault({ id: 'vault-1' });
      const beforeTime = Date.now();

      act(() => {
        useVaultsStore.getState().addVault(vault);
        useVaultsStore.getState().markPending('vault-1', 'tx-123');
      });

      const updated = useVaultsStore.getState().vaults[0];
      expect(updated.pendingTxId).toBe('tx-123');
      expect(updated.localUpdatedAt).toBeGreaterThanOrEqual(beforeTime);
    });
  });

  describe('clearPending', () => {
    it('clears pendingTxId', () => {
      const vault = createMockVault({ id: 'vault-1', pendingTxId: 'tx-123' });

      act(() => {
        useVaultsStore.getState().addVault(vault);
        useVaultsStore.getState().clearPending('vault-1');
      });

      expect(useVaultsStore.getState().vaults[0].pendingTxId).toBeUndefined();
    });
  });

  describe('updateVaultUtxo', () => {
    it('updates utxo and clears pending', () => {
      const vault = createMockVault({
        id: 'vault-1',
        utxo: 'old-txid:0',
        pendingTxId: 'tx-123',
      });

      act(() => {
        useVaultsStore.getState().addVault(vault);
        useVaultsStore.getState().updateVaultUtxo('vault-1', 'new-txid:1');
      });

      const updated = useVaultsStore.getState().vaults[0];
      expect(updated.utxo).toBe('new-txid:1');
      expect(updated.pendingTxId).toBeUndefined();
    });

    it('applies additional updates', () => {
      const vault = createMockVault({ id: 'vault-1', collateral: 500_000n });

      act(() => {
        useVaultsStore.getState().addVault(vault);
        useVaultsStore.getState().updateVaultUtxo('vault-1', 'new-txid:1', {
          collateral: 1_000_000n,
        });
      });

      expect(useVaultsStore.getState().vaults[0].collateral).toBe(1_000_000n);
    });
  });

  describe('clearVaults', () => {
    it('removes all vaults', () => {
      act(() => {
        useVaultsStore.getState().addVault(createMockVault({ id: 'vault-1' }));
        useVaultsStore.getState().addVault(createMockVault({ id: 'vault-2' }));
        useVaultsStore.getState().clearVaults();
      });

      expect(useVaultsStore.getState().vaults).toHaveLength(0);
    });
  });
});
