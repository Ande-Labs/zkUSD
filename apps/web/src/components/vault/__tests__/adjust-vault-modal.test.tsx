import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { AdjustVaultModal } from '../adjust-vault-modal';

// Mock hooks
const mockAdjustVault = vi.fn();
vi.mock('@/features/vault', () => ({
  useAdjustVault: () => ({
    adjustVault: mockAdjustVault,
    isLoading: false,
    status: 'idle',
  }),
  useAdjustVaultDemo: () => ({
    adjustVault: mockAdjustVault,
    isLoading: false,
    status: 'idle',
  }),
  useVaultMetrics: (collateral: bigint, debt: bigint) => {
    const collateralValue = (Number(collateral) / 1e8) * 70000;
    const debtValue = Number(debt) / 1e8;
    const icr = debtValue > 0 ? Math.floor((collateralValue / debtValue) * 10000) : 0;
    return {
      icr,
      icrDisplay: icr > 0 ? `${(icr / 100).toFixed(1)}%` : '--',
      healthStatus: icr >= 15000 ? 'safe' : icr >= 11000 ? 'warning' : 'danger',
      isValid: icr >= 11000 || debt === 0n,
      maxDebt: (collateral * 70000n) / 110n,
      maxWithdrawable: collateral > 0n ? collateral / 2n : 0n,
      liquidationPrice: 5000,
      fee: 0n,
      totalDebt: debt,
      validationError: null,
      isLoading: false,
    };
  },
}));

vi.mock('@/hooks/use-price', () => ({
  usePrice: () => ({
    data: { price: 70000, source: 'mock', timestamp: Date.now() },
    isLoading: false,
  }),
}));

vi.mock('@/lib/services', () => ({
  isDemoMode: () => false,
}));

vi.mock('@/lib/constants', () => ({
  PROTOCOL: {
    MCR: 11000,
    CCR: 15000,
    MIN_DEBT: 1_000_000_000n,
    DECIMALS: 8,
  },
}));

const mockVault = {
  id: 'vault-abc123def456',
  collateral: 500_000n, // 0.005 BTC
  debt: 5_000_000_000n, // 50 zkUSD
  owner: 'tb1qtest123',
  status: 'active' as const,
  txid: 'mock-txid',
  vout: 0,
  createdAt: Date.now(),
};

describe('AdjustVaultModal', () => {
  const onClose = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('rendering', () => {
    it('renders modal with vault ID', () => {
      render(<AdjustVaultModal isOpen={true} onClose={onClose} vault={mockVault} />);

      expect(screen.getByRole('heading', { name: /adjust vault/i })).toBeInTheDocument();
      // Vault ID shown in description as "Vault #vault-ab"
      expect(screen.getByText(/vault #/i)).toBeInTheDocument();
    });

    it('does not render when closed', () => {
      render(<AdjustVaultModal isOpen={false} onClose={onClose} vault={mockVault} />);

      expect(screen.queryByRole('heading', { name: /adjust vault/i })).not.toBeInTheDocument();
    });

    it('displays current vault state', () => {
      render(<AdjustVaultModal isOpen={true} onClose={onClose} vault={mockVault} />);

      expect(screen.getByText('Current Collateral')).toBeInTheDocument();
      expect(screen.getByText('Current Debt')).toBeInTheDocument();
      expect(screen.getByText('Current ICR')).toBeInTheDocument();
    });
  });

  describe('mode selection', () => {
    it('defaults to collateral mode', () => {
      render(<AdjustVaultModal isOpen={true} onClose={onClose} vault={mockVault} />);

      const collateralBtn = screen.getByRole('button', { name: /^collateral$/i });
      expect(collateralBtn).toHaveClass('bg-amber-500/20');
    });

    it('switches to debt mode when clicked', async () => {
      const user = userEvent.setup();
      render(<AdjustVaultModal isOpen={true} onClose={onClose} vault={mockVault} />);

      const debtBtn = screen.getByRole('button', { name: /^debt$/i });
      await user.click(debtBtn);

      expect(debtBtn).toHaveClass('bg-amber-500/20');
    });
  });

  describe('direction selection', () => {
    it('defaults to add direction', () => {
      render(<AdjustVaultModal isOpen={true} onClose={onClose} vault={mockVault} />);

      const addBtn = screen.getByRole('button', { name: /add collateral/i });
      expect(addBtn).toHaveClass('bg-green-500/20');
    });

    it('switches to remove direction', async () => {
      const user = userEvent.setup();
      render(<AdjustVaultModal isOpen={true} onClose={onClose} vault={mockVault} />);

      const removeBtn = screen.getByRole('button', { name: /remove collateral/i });
      await user.click(removeBtn);

      expect(removeBtn).toHaveClass('bg-red-500/20');
    });

    it('shows borrow/repay labels in debt mode', async () => {
      const user = userEvent.setup();
      render(<AdjustVaultModal isOpen={true} onClose={onClose} vault={mockVault} />);

      const debtBtn = screen.getByRole('button', { name: /^debt$/i });
      await user.click(debtBtn);

      expect(screen.getByRole('button', { name: /borrow more/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /repay debt/i })).toBeInTheDocument();
    });
  });

  describe('amount input', () => {
    it('shows BTC label for collateral mode', () => {
      render(<AdjustVaultModal isOpen={true} onClose={onClose} vault={mockVault} />);

      expect(screen.getByText('Amount (BTC)')).toBeInTheDocument();
    });

    it('shows zkUSD label for debt mode', async () => {
      const user = userEvent.setup();
      render(<AdjustVaultModal isOpen={true} onClose={onClose} vault={mockVault} />);

      await user.click(screen.getByRole('button', { name: /^debt$/i }));

      expect(screen.getByText('Amount (zkUSD)')).toBeInTheDocument();
    });

    it('accepts numeric input', async () => {
      const user = userEvent.setup();
      render(<AdjustVaultModal isOpen={true} onClose={onClose} vault={mockVault} />);

      const input = screen.getByPlaceholderText('0.00');
      await user.type(input, '0.001');

      expect(input).toHaveValue(0.001);
    });

    it('shows USD value for collateral input', async () => {
      const user = userEvent.setup();
      render(<AdjustVaultModal isOpen={true} onClose={onClose} vault={mockVault} />);

      const input = screen.getByPlaceholderText('0.00');
      await user.type(input, '0.001');

      // 0.001 BTC * $70,000 = $70
      await waitFor(() => {
        expect(screen.getByText(/≈.*\$70/)).toBeInTheDocument();
      });
    });
  });

  describe('validation', () => {
    it('shows error when removing more collateral than deposited', async () => {
      const user = userEvent.setup();
      render(<AdjustVaultModal isOpen={true} onClose={onClose} vault={mockVault} />);

      // Switch to remove mode
      await user.click(screen.getByRole('button', { name: /remove collateral/i }));

      // Enter amount larger than collateral (0.005 BTC)
      const input = screen.getByPlaceholderText('0.00');
      await user.type(input, '0.01');

      await waitFor(() => {
        expect(screen.getByText(/cannot remove more/i)).toBeInTheDocument();
      });
    });

    it('shows error for debt repayment (not supported)', async () => {
      const user = userEvent.setup();
      render(<AdjustVaultModal isOpen={true} onClose={onClose} vault={mockVault} />);

      // Switch to debt mode
      await user.click(screen.getByRole('button', { name: /^debt$/i }));
      // Switch to repay direction
      await user.click(screen.getByRole('button', { name: /repay debt/i }));

      const input = screen.getByPlaceholderText('0.00');
      await user.type(input, '10');

      await waitFor(() => {
        expect(screen.getByText(/requires.*charms/i)).toBeInTheDocument();
      });
    });
  });

  describe('preview', () => {
    it('shows after adjustment preview when valid amount entered', async () => {
      const user = userEvent.setup();
      render(<AdjustVaultModal isOpen={true} onClose={onClose} vault={mockVault} />);

      const input = screen.getByPlaceholderText('0.00');
      await user.type(input, '0.001');

      await waitFor(() => {
        expect(screen.getByText('After Adjustment')).toBeInTheDocument();
        expect(screen.getByText('New Collateral')).toBeInTheDocument();
        expect(screen.getByText('New Debt')).toBeInTheDocument();
        expect(screen.getByText('New ICR')).toBeInTheDocument();
      });
    });

    it('does not show preview when validation error exists', async () => {
      const user = userEvent.setup();
      render(<AdjustVaultModal isOpen={true} onClose={onClose} vault={mockVault} />);

      // Remove too much collateral
      await user.click(screen.getByRole('button', { name: /remove collateral/i }));
      const input = screen.getByPlaceholderText('0.00');
      await user.type(input, '1');

      expect(screen.queryByText('After Adjustment')).not.toBeInTheDocument();
    });
  });

  describe('actions', () => {
    it('calls onClose when cancel clicked', async () => {
      const user = userEvent.setup();
      render(<AdjustVaultModal isOpen={true} onClose={onClose} vault={mockVault} />);

      await user.click(screen.getByRole('button', { name: /cancel/i }));

      expect(onClose).toHaveBeenCalled();
    });

    it('disables confirm when no amount entered', () => {
      render(<AdjustVaultModal isOpen={true} onClose={onClose} vault={mockVault} />);

      const confirmBtn = screen.getByRole('button', { name: /confirm adjustment/i });
      expect(confirmBtn).toBeDisabled();
    });

    it('enables confirm with valid amount', async () => {
      const user = userEvent.setup();
      render(<AdjustVaultModal isOpen={true} onClose={onClose} vault={mockVault} />);

      const input = screen.getByPlaceholderText('0.00');
      await user.type(input, '0.001');

      await waitFor(() => {
        const confirmBtn = screen.getByRole('button', { name: /confirm adjustment/i });
        expect(confirmBtn).not.toBeDisabled();
      });
    });

    it('calls adjustVault on confirm', async () => {
      const user = userEvent.setup();
      render(<AdjustVaultModal isOpen={true} onClose={onClose} vault={mockVault} />);

      const input = screen.getByPlaceholderText('0.00');
      await user.type(input, '0.001');

      const confirmBtn = screen.getByRole('button', { name: /confirm adjustment/i });
      await user.click(confirmBtn);

      await waitFor(() => {
        expect(mockAdjustVault).toHaveBeenCalledWith({
          vault: mockVault,
          collateralChange: 100_000n, // 0.001 BTC in sats
          isCollateralIncrease: true,
          debtChange: 0n,
          isDebtIncrease: false,
        });
      });
    });

    it('clears input and closes modal after successful adjustment', async () => {
      mockAdjustVault.mockResolvedValueOnce(undefined);
      const user = userEvent.setup();
      render(<AdjustVaultModal isOpen={true} onClose={onClose} vault={mockVault} />);

      const input = screen.getByPlaceholderText('0.00');
      await user.type(input, '0.001');

      const confirmBtn = screen.getByRole('button', { name: /confirm adjustment/i });
      await user.click(confirmBtn);

      await waitFor(() => {
        expect(onClose).toHaveBeenCalled();
      });
    });
  });
});
