import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { StabilityPoolForm } from '../deposit-form';

// Mock hooks
const mockDeposit = vi.fn();
const mockWithdraw = vi.fn();
const mockClaimGains = vi.fn();
const mockConnect = vi.fn();

vi.mock('@/features/stability-pool', () => ({
  useStabilityPoolState: () => ({
    data: {
      totalDeposits: 100_000_000_000n, // 1000 zkUSD
      totalCollateralGains: 1_000_000n, // 0.01 BTC
    },
    isLoading: false,
  }),
  useStabilityPoolStateDemo: () => ({
    data: {
      totalDeposits: 100_000_000_000n,
      totalCollateralGains: 1_000_000n,
    },
    isLoading: false,
  }),
  useUserDeposit: () => ({
    data: {
      deposit: 10_000_000_000n, // 100 zkUSD
      collateralGain: 500_000n, // 0.005 BTC
    },
    isLoading: false,
  }),
  useUserDepositDemo: () => ({
    data: {
      deposit: 10_000_000_000n,
      collateralGain: 500_000n,
    },
    isLoading: false,
  }),
  useStabilityPoolDeposit: () => ({
    deposit: mockDeposit,
    isLoading: false,
  }),
  useStabilityPoolDepositDemo: () => ({
    deposit: mockDeposit,
    isLoading: false,
  }),
  useStabilityPoolWithdraw: () => ({
    withdraw: mockWithdraw,
    isLoading: false,
  }),
  useStabilityPoolWithdrawDemo: () => ({
    withdraw: mockWithdraw,
    isLoading: false,
  }),
  useStabilityPoolClaimGains: () => ({
    claimGains: mockClaimGains,
    isLoading: false,
  }),
  useStabilityPoolClaimGainsDemo: () => ({
    claimGains: mockClaimGains,
    isLoading: false,
  }),
}));

vi.mock('@/lib/services', () => ({
  isDemoMode: () => false,
}));

vi.mock('@/stores/wallet', () => ({
  useWallet: vi.fn(() => ({
    isConnected: true,
    connect: mockConnect,
  })),
}));

// Access mock for dynamic state changes
import { useWallet } from '@/stores/wallet';
const mockUseWallet = vi.mocked(useWallet);

describe('StabilityPoolForm', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseWallet.mockReturnValue({
      isConnected: true,
      connect: mockConnect,
    } as ReturnType<typeof useWallet>);
  });

  describe('rendering', () => {
    it('renders mode toggle with deposit and withdraw', () => {
      render(<StabilityPoolForm />);

      expect(screen.getByRole('button', { name: /^deposit$/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /^withdraw$/i })).toBeInTheDocument();
    });

    it('renders pool stats', () => {
      render(<StabilityPoolForm />);

      expect(screen.getByText('Total Pool Deposits')).toBeInTheDocument();
      expect(screen.getByText('Liquidation Rewards')).toBeInTheDocument();
      // 1000 zkUSD formatted with comma
      expect(screen.getByText('1,000.00')).toBeInTheDocument();
    });

    it('renders user position when connected', () => {
      render(<StabilityPoolForm />);

      expect(screen.getByText('Your Position')).toBeInTheDocument();
      expect(screen.getByText('Deposited')).toBeInTheDocument();
      expect(screen.getByText('BTC Rewards')).toBeInTheDocument();
    });

    it('renders info bullets', () => {
      render(<StabilityPoolForm />);

      expect(screen.getByText(/earn btc from liquidated vaults/i)).toBeInTheDocument();
      expect(screen.getByText(/withdraw anytime/i)).toBeInTheDocument();
    });
  });

  describe('disconnected state', () => {
    beforeEach(() => {
      mockUseWallet.mockReturnValue({
        isConnected: false,
        connect: mockConnect,
      } as ReturnType<typeof useWallet>);
    });

    it('shows connect wallet button when disconnected', () => {
      render(<StabilityPoolForm />);

      expect(screen.getByRole('button', { name: /connect wallet/i })).toBeInTheDocument();
    });

    it('hides user position when disconnected', () => {
      render(<StabilityPoolForm />);

      expect(screen.queryByText('Your Position')).not.toBeInTheDocument();
    });

    it('calls connect when submit clicked', async () => {
      const user = userEvent.setup();
      render(<StabilityPoolForm />);

      await user.click(screen.getByRole('button', { name: /connect wallet/i }));

      expect(mockConnect).toHaveBeenCalled();
    });
  });

  describe('mode toggle', () => {
    it('defaults to deposit mode', () => {
      render(<StabilityPoolForm />);

      const depositBtn = screen.getByRole('button', { name: /^deposit$/i });
      expect(depositBtn).toHaveClass('bg-amber-500');
    });

    it('switches to withdraw mode', async () => {
      const user = userEvent.setup();
      render(<StabilityPoolForm />);

      await user.click(screen.getByRole('button', { name: /^withdraw$/i }));

      const withdrawBtn = screen.getByRole('button', { name: /^withdraw$/i });
      expect(withdrawBtn).toHaveClass('bg-amber-500');
    });

    it('shows deposit label in deposit mode', () => {
      render(<StabilityPoolForm />);

      expect(screen.getByText('Deposit Amount (zkUSD)')).toBeInTheDocument();
    });

    it('shows withdraw label in withdraw mode', async () => {
      const user = userEvent.setup();
      render(<StabilityPoolForm />);

      await user.click(screen.getByRole('button', { name: /^withdraw$/i }));

      expect(screen.getByText('Withdraw Amount (zkUSD)')).toBeInTheDocument();
    });

    it('shows available balance in withdraw mode', async () => {
      const user = userEvent.setup();
      render(<StabilityPoolForm />);

      await user.click(screen.getByRole('button', { name: /^withdraw$/i }));

      expect(screen.getByText(/available:/i)).toBeInTheDocument();
    });
  });

  describe('deposit flow', () => {
    it('accepts amount input', async () => {
      const user = userEvent.setup();
      render(<StabilityPoolForm />);

      const input = screen.getByPlaceholderText('0.00');
      await user.type(input, '50');

      expect(input).toHaveValue(50);
    });

    it('shows deposit button with correct text', async () => {
      const user = userEvent.setup();
      render(<StabilityPoolForm />);

      const input = screen.getByPlaceholderText('0.00');
      await user.type(input, '50');

      expect(screen.getByRole('button', { name: /deposit zkusd/i })).toBeInTheDocument();
    });

    it('disables button when no amount', () => {
      render(<StabilityPoolForm />);

      const submitBtn = screen.getByRole('button', { name: /deposit zkusd/i });
      expect(submitBtn).toBeDisabled();
    });

    it('calls deposit function on submit', async () => {
      const user = userEvent.setup();
      render(<StabilityPoolForm />);

      const input = screen.getByPlaceholderText('0.00');
      await user.type(input, '50');

      await user.click(screen.getByRole('button', { name: /deposit zkusd/i }));

      expect(mockDeposit).toHaveBeenCalledWith(5_000_000_000n); // 50 zkUSD
    });

    it('clears input after successful deposit', async () => {
      mockDeposit.mockResolvedValueOnce(undefined);
      const user = userEvent.setup();
      render(<StabilityPoolForm />);

      const input = screen.getByPlaceholderText('0.00');
      await user.type(input, '50');
      await user.click(screen.getByRole('button', { name: /deposit zkusd/i }));

      await waitFor(() => {
        expect(input).toHaveValue(null);
      });
    });

    it('shows zkUSD requirement note', () => {
      render(<StabilityPoolForm />);

      expect(screen.getByText(/to deposit, you need zkusd tokens/i)).toBeInTheDocument();
    });
  });

  describe('withdraw flow', () => {
    it('shows max button in withdraw mode', async () => {
      const user = userEvent.setup();
      render(<StabilityPoolForm />);

      await user.click(screen.getByRole('button', { name: /^withdraw$/i }));

      expect(screen.getByRole('button', { name: /max/i })).toBeInTheDocument();
    });

    it('sets max amount when max clicked', async () => {
      const user = userEvent.setup();
      render(<StabilityPoolForm />);

      await user.click(screen.getByRole('button', { name: /^withdraw$/i }));
      await user.click(screen.getByRole('button', { name: /max/i }));

      const input = screen.getByPlaceholderText('0.00');
      // 100 zkUSD (10_000_000_000n / 1e8)
      expect(input).toHaveValue(100);
    });

    it('shows withdraw button text', async () => {
      const user = userEvent.setup();
      render(<StabilityPoolForm />);

      await user.click(screen.getByRole('button', { name: /^withdraw$/i }));
      const input = screen.getByPlaceholderText('0.00');
      await user.type(input, '50');

      expect(screen.getByRole('button', { name: /withdraw zkusd/i })).toBeInTheDocument();
    });

    it('calls withdraw function on submit', async () => {
      const user = userEvent.setup();
      render(<StabilityPoolForm />);

      await user.click(screen.getByRole('button', { name: /^withdraw$/i }));
      const input = screen.getByPlaceholderText('0.00');
      await user.type(input, '25');

      await user.click(screen.getByRole('button', { name: /withdraw zkusd/i }));

      expect(mockWithdraw).toHaveBeenCalledWith(2_500_000_000n); // 25 zkUSD
    });
  });

  describe('claim gains', () => {
    it('shows claim button when gains available', () => {
      render(<StabilityPoolForm />);

      // User has 0.005 BTC in gains
      const claimBtn = screen.getByRole('button', { name: /claim.*btc/i });
      expect(claimBtn).toBeInTheDocument();
    });

    it('calls claimGains on click', async () => {
      const user = userEvent.setup();
      render(<StabilityPoolForm />);

      const claimBtn = screen.getByRole('button', { name: /claim.*btc/i });
      await user.click(claimBtn);

      expect(mockClaimGains).toHaveBeenCalled();
    });
  });

  describe('user position display', () => {
    it('shows deposited amount', () => {
      render(<StabilityPoolForm />);

      // 100 zkUSD
      expect(screen.getByText('100.00')).toBeInTheDocument();
    });

    it('shows BTC rewards', () => {
      render(<StabilityPoolForm />);

      // 0.005 BTC in amber color
      const rewardElements = screen.getAllByText(/0\.005/);
      expect(rewardElements.length).toBeGreaterThan(0);
    });
  });
});
