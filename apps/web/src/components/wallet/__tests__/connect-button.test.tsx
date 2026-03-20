import { render, screen, waitFor } from '@/test/utils';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { ConnectButton } from '../connect-button';

// Mock sonner toast
vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

// Mock wallet state
const mockConnect = vi.fn();
const mockDisconnect = vi.fn();

const createMockWallet = (overrides = {}) => ({
  isConnected: false,
  isConnecting: false,
  address: null,
  balance: 0,
  isLoadingBalance: false,
  connect: mockConnect,
  disconnect: mockDisconnect,
  error: null,
  ...overrides,
});

let mockWalletState = createMockWallet();

vi.mock('@/stores/wallet', () => ({
  useWallet: () => mockWalletState,
}));

describe('ConnectButton', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockWalletState = createMockWallet();
  });

  describe('disconnected state', () => {
    it('renders connect button', async () => {
      render(<ConnectButton />);

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /connect wallet/i })).toBeInTheDocument();
      });
    });

    it('calls connect when clicked', async () => {
      const user = userEvent.setup();
      render(<ConnectButton />);

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /connect wallet/i })).toBeInTheDocument();
      });

      await user.click(screen.getByRole('button', { name: /connect wallet/i }));
      expect(mockConnect).toHaveBeenCalledTimes(1);
    });

    it('shows connecting state', async () => {
      mockWalletState = createMockWallet({ isConnecting: true });
      render(<ConnectButton />);

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /connecting/i })).toBeInTheDocument();
      });
    });

    it('shows error when present', async () => {
      mockWalletState = createMockWallet({ error: 'Wallet not found' });
      render(<ConnectButton />);

      await waitFor(() => {
        expect(screen.getByText('Wallet not found')).toBeInTheDocument();
      });
    });
  });

  describe('connected state', () => {
    const connectedWallet = {
      isConnected: true,
      address: 'tb1qtest1234567890abcdef',
      balance: 1_500_000, // 0.015 BTC
      isLoadingBalance: false,
    };

    beforeEach(() => {
      mockWalletState = createMockWallet(connectedWallet);
    });

    it('shows truncated address', async () => {
      render(<ConnectButton />);

      await waitFor(() => {
        expect(screen.getByText('tb1qte...cdef')).toBeInTheDocument();
      });
    });

    it('shows balance', async () => {
      render(<ConnectButton />);

      await waitFor(() => {
        expect(screen.getByText('0.015')).toBeInTheDocument();
      });
    });

    it('shows loading state for balance', async () => {
      mockWalletState = createMockWallet({
        ...connectedWallet,
        isLoadingBalance: true,
      });
      render(<ConnectButton />);

      await waitFor(() => {
        expect(screen.getByText('...')).toBeInTheDocument();
      });
    });

    it('opens dropdown menu when clicked', async () => {
      const user = userEvent.setup();
      render(<ConnectButton />);

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /wallet menu/i })).toBeInTheDocument();
      });

      await user.click(screen.getByRole('button', { name: /wallet menu/i }));

      await waitFor(() => {
        expect(screen.getByRole('menu')).toBeInTheDocument();
        expect(screen.getByRole('menuitem', { name: /copy address/i })).toBeInTheDocument();
        expect(screen.getByRole('menuitem', { name: /view on explorer/i })).toBeInTheDocument();
        expect(screen.getByRole('menuitem', { name: /disconnect/i })).toBeInTheDocument();
      });
    });

    it('shows full address in dropdown', async () => {
      const user = userEvent.setup();
      render(<ConnectButton />);

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /wallet menu/i })).toBeInTheDocument();
      });

      await user.click(screen.getByRole('button', { name: /wallet menu/i }));

      await waitFor(() => {
        expect(screen.getByText('tb1qtest1234567890abcdef')).toBeInTheDocument();
      });
    });

    it('calls disconnect when disconnect clicked', async () => {
      const user = userEvent.setup();
      render(<ConnectButton />);

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /wallet menu/i })).toBeInTheDocument();
      });

      await user.click(screen.getByRole('button', { name: /wallet menu/i }));

      await waitFor(() => {
        expect(screen.getByRole('menuitem', { name: /disconnect/i })).toBeInTheDocument();
      });

      await user.click(screen.getByRole('menuitem', { name: /disconnect/i }));
      expect(mockDisconnect).toHaveBeenCalledTimes(1);
    });

    it('copies address to clipboard', async () => {
      const user = userEvent.setup();
      const writeText = vi.fn().mockResolvedValue(undefined);

      // Mock clipboard properly
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText },
        writable: true,
        configurable: true,
      });

      render(<ConnectButton />);

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /wallet menu/i })).toBeInTheDocument();
      });

      await user.click(screen.getByRole('button', { name: /wallet menu/i }));

      await waitFor(() => {
        expect(screen.getByRole('menuitem', { name: /copy address/i })).toBeInTheDocument();
      });

      await user.click(screen.getByRole('menuitem', { name: /copy address/i }));
      expect(writeText).toHaveBeenCalledWith('tb1qtest1234567890abcdef');
    });

    it('has explorer link with correct URL', async () => {
      const user = userEvent.setup();
      render(<ConnectButton />);

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /wallet menu/i })).toBeInTheDocument();
      });

      await user.click(screen.getByRole('button', { name: /wallet menu/i }));

      await waitFor(() => {
        const explorerLink = screen.getByRole('menuitem', { name: /view on explorer/i });
        expect(explorerLink).toHaveAttribute(
          'href',
          'https://mempool.space/testnet4/address/tb1qtest1234567890abcdef'
        );
        expect(explorerLink).toHaveAttribute('target', '_blank');
      });
    });

    it('has correct aria attributes', async () => {
      const user = userEvent.setup();
      render(<ConnectButton />);

      await waitFor(() => {
        const button = screen.getByRole('button', { name: /wallet menu/i });
        expect(button).toHaveAttribute('aria-haspopup', 'menu');
        expect(button).toHaveAttribute('aria-expanded', 'false');
      });

      await user.click(screen.getByRole('button', { name: /wallet menu/i }));

      await waitFor(() => {
        const button = screen.getByRole('button', { name: /wallet menu/i });
        expect(button).toHaveAttribute('aria-expanded', 'true');
      });
    });
  });
});
