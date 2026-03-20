import { render, screen } from '@/test/utils';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { CloseVaultModal } from '../close-vault-modal';
import type { TrackedVault } from '@/stores/vaults';

// Mock dependencies
vi.mock('@/hooks/use-price', () => ({
  usePrice: () => ({
    data: { price: 70000, source: 'mock', timestamp: Date.now() },
    isLoading: false,
  }),
}));

vi.mock('@/lib/services', () => ({
  isDemoMode: () => false,
}));

const mockCloseVault = vi.fn();
vi.mock('@/features/vault', () => ({
  useCloseVault: () => ({
    closeVault: mockCloseVault,
    isLoading: false,
    status: 'idle',
  }),
  useCloseVaultDemo: () => ({
    closeVault: vi.fn(),
    isLoading: false,
    status: 'idle',
  }),
  useVaultMetrics: (collateral: bigint, debt: bigint) => ({
    icr: debt > 0n ? Math.floor((Number(collateral) * 70000 * 10000) / Number(debt)) : 0,
    icrDisplay: '--',
    healthStatus: 'safe' as const,
    liquidationPrice: 0,
    maxDebt: 0n,
    maxWithdrawable: collateral,
    fee: 0n,
    totalDebt: debt,
    isValid: true,
    validationError: null,
    isLoading: false,
  }),
}));

// Helper to create mock vault
function createMockVault(overrides: Partial<TrackedVault> = {}): TrackedVault {
  return {
    id: 'vault-123456789abc',
    utxo: 'abc123:0',
    owner: '02abc123',
    collateral: 500_000n,
    debt: 0n,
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

describe('CloseVaultModal', () => {
  const mockOnClose = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders nothing when closed', () => {
    render(
      <CloseVaultModal
        isOpen={false}
        onClose={mockOnClose}
        vault={createMockVault()}
      />
    );

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('renders modal when open', () => {
    render(
      <CloseVaultModal
        isOpen={true}
        onClose={mockOnClose}
        vault={createMockVault()}
      />
    );

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    // Check for title (heading)
    expect(screen.getByRole('heading', { name: /close vault/i })).toBeInTheDocument();
  });

  it('shows vault ID in description', () => {
    render(
      <CloseVaultModal
        isOpen={true}
        onClose={mockOnClose}
        vault={createMockVault({ id: 'vault-abcdefgh12345678' })}
      />
    );

    expect(screen.getByText('Vault #vault-ab')).toBeInTheDocument();
  });

  it('displays collateral amount', () => {
    render(
      <CloseVaultModal
        isOpen={true}
        onClose={mockOnClose}
        vault={createMockVault({ collateral: 1_000_000n })}
      />
    );

    // There are multiple "Collateral" texts - use getAllByText
    const collateralLabels = screen.getAllByText('Collateral');
    expect(collateralLabels.length).toBeGreaterThan(0);
    // 1_000_000 sats = 0.01 BTC - check for multiple matches
    const btcValues = screen.getAllByText('0.01');
    expect(btcValues.length).toBeGreaterThan(0);
  });

  describe('vault with no debt', () => {
    it('shows ready to close message', () => {
      render(
        <CloseVaultModal
          isOpen={true}
          onClose={mockOnClose}
          vault={createMockVault({ debt: 0n })}
        />
      );

      expect(screen.getByText('Ready to close')).toBeInTheDocument();
    });

    it('shows recovery amount', () => {
      render(
        <CloseVaultModal
          isOpen={true}
          onClose={mockOnClose}
          vault={createMockVault({ collateral: 500_000n, debt: 0n })}
        />
      );

      expect(screen.getByText('You Will Receive')).toBeInTheDocument();
    });

    it('enables close button', () => {
      render(
        <CloseVaultModal
          isOpen={true}
          onClose={mockOnClose}
          vault={createMockVault({ debt: 0n })}
        />
      );

      const closeButton = screen.getByRole('button', { name: /close vault/i });
      expect(closeButton).not.toBeDisabled();
    });

    it('calls closeVault when close button clicked', async () => {
      const user = userEvent.setup();
      const vault = createMockVault({ debt: 0n });

      render(
        <CloseVaultModal
          isOpen={true}
          onClose={mockOnClose}
          vault={vault}
        />
      );

      await user.click(screen.getByRole('button', { name: /close vault/i }));
      expect(mockCloseVault).toHaveBeenCalledWith({ vault });
    });
  });

  describe('vault with debt', () => {
    it('shows warning message', () => {
      render(
        <CloseVaultModal
          isOpen={true}
          onClose={mockOnClose}
          vault={createMockVault({ debt: 1_000_000_000n })}
        />
      );

      expect(screen.getByText('Cannot close vault with debt')).toBeInTheDocument();
    });

    it('shows total debt including interest', () => {
      render(
        <CloseVaultModal
          isOpen={true}
          onClose={mockOnClose}
          vault={createMockVault({
            debt: 1_000_000_000n,
            accruedInterest: 100_000_000n,
          })}
        />
      );

      expect(screen.getByText('Total Debt')).toBeInTheDocument();
      expect(screen.getByText('Accrued Interest')).toBeInTheDocument();
    });

    it('disables close button', () => {
      render(
        <CloseVaultModal
          isOpen={true}
          onClose={mockOnClose}
          vault={createMockVault({ debt: 1_000_000_000n })}
        />
      );

      const closeButton = screen.getByRole('button', { name: /repay debt first/i });
      expect(closeButton).toBeDisabled();
    });

    it('does not show recovery section', () => {
      render(
        <CloseVaultModal
          isOpen={true}
          onClose={mockOnClose}
          vault={createMockVault({ debt: 1_000_000_000n })}
        />
      );

      expect(screen.queryByText('You Will Receive')).not.toBeInTheDocument();
    });
  });

  it('calls onClose when cancel button clicked', async () => {
    const user = userEvent.setup();

    render(
      <CloseVaultModal
        isOpen={true}
        onClose={mockOnClose}
        vault={createMockVault()}
      />
    );

    await user.click(screen.getByRole('button', { name: /cancel/i }));
    expect(mockOnClose).toHaveBeenCalledTimes(1);
  });

  it('displays ICR badge', () => {
    render(
      <CloseVaultModal
        isOpen={true}
        onClose={mockOnClose}
        vault={createMockVault({ collateral: 1_000_000n, debt: 500_000_000n })}
      />
    );

    expect(screen.getByText('Collateral Ratio')).toBeInTheDocument();
  });
});
