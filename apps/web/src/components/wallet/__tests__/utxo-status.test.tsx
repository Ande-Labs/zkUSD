import { render, screen, waitFor } from '@/test/utils';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { UtxoStatus } from '../utxo-status';

// Mock wallet state
const createMockWallet = (overrides = {}) => ({
  isConnected: true,
  address: 'tb1qtest123',
  ...overrides,
});

let mockWalletState = createMockWallet();

vi.mock('@/stores/wallet', () => ({
  useWallet: () => mockWalletState,
}));

// Mock UTXO service
const mockGetCategorizedUtxos = vi.fn();

vi.mock('@/lib/services', () => ({
  getUtxoService: () => ({
    getCategorizedUtxos: mockGetCategorizedUtxos,
  }),
}));

describe('UtxoStatus', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockWalletState = createMockWallet();
    mockGetCategorizedUtxos.mockResolvedValue({
      available: [],
      reserved: [],
    });
  });

  it('returns null when not connected', () => {
    mockWalletState = createMockWallet({ isConnected: false });

    const { container } = render(<UtxoStatus />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows UTXO Status header', async () => {
    render(<UtxoStatus />);

    await waitFor(() => {
      expect(screen.getByText('UTXO Status')).toBeInTheDocument();
    });
  });

  it('shows available UTXOs count', async () => {
    mockGetCategorizedUtxos.mockResolvedValue({
      available: [
        { txid: 'abc123', vout: 0, value: 500_000, confirmed: true },
        { txid: 'def456', vout: 1, value: 300_000, confirmed: true },
      ],
      reserved: [],
    });

    render(<UtxoStatus />);

    await waitFor(() => {
      expect(screen.getByText(/2 available/)).toBeInTheDocument();
      // Total: 800,000 sats = 0.008 BTC
      expect(screen.getByText(/0\.008/)).toBeInTheDocument();
    });
  });

  it('shows reserved UTXOs count', async () => {
    const futureTime = Date.now() + 3600000; // 1 hour from now
    mockGetCategorizedUtxos.mockResolvedValue({
      available: [],
      reserved: [{ txid: 'abc123', vout: 0, value: 500_000, confirmed: true, availableAt: futureTime }],
    });

    render(<UtxoStatus />);

    await waitFor(() => {
      expect(screen.getByText(/1 reserved/)).toBeInTheDocument();
    });
  });

  it('shows refresh button', async () => {
    render(<UtxoStatus />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /refresh/i })).toBeInTheDocument();
    });
  });

  it('calls refresh on button click', async () => {
    const user = userEvent.setup();
    render(<UtxoStatus />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /refresh/i })).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /refresh/i }));

    // Should have been called on mount and on click
    expect(mockGetCategorizedUtxos).toHaveBeenCalledTimes(2);
  });

  it('shows loading state during refresh', async () => {
    // Make the mock take some time
    mockGetCategorizedUtxos.mockImplementation(
      () =>
        new Promise((resolve) =>
          setTimeout(() => resolve({ available: [], reserved: [] }), 100)
        )
    );

    render(<UtxoStatus />);

    await waitFor(() => {
      expect(screen.getByText('...')).toBeInTheDocument();
    });
  });

  it('shows "Show expiry times" button when reserved UTXOs exist', async () => {
    const futureTime = Date.now() + 3600000;
    mockGetCategorizedUtxos.mockResolvedValue({
      available: [],
      reserved: [{ txid: 'abc123', vout: 0, value: 500_000, confirmed: true, availableAt: futureTime }],
    });

    render(<UtxoStatus />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /show expiry times/i })).toBeInTheDocument();
    });
  });

  it('toggles details view', async () => {
    const user = userEvent.setup();
    const futureTime = Date.now() + 3600000;
    mockGetCategorizedUtxos.mockResolvedValue({
      available: [],
      reserved: [{ txid: 'abc12345678901234567890', vout: 0, value: 500_000, confirmed: true, availableAt: futureTime }],
    });

    render(<UtxoStatus />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /show expiry times/i })).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /show expiry times/i }));

    await waitFor(() => {
      expect(screen.getByText(/reserved utxos will become available/i)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /hide details/i })).toBeInTheDocument();
    });
  });

  it('shows warning when all UTXOs are reserved', async () => {
    const futureTime = Date.now() + 3600000;
    mockGetCategorizedUtxos.mockResolvedValue({
      available: [],
      reserved: [{ txid: 'abc123', vout: 0, value: 500_000, confirmed: true, availableAt: futureTime }],
    });

    render(<UtxoStatus />);

    await waitFor(() => {
      expect(screen.getByText('Waiting for cache expiry')).toBeInTheDocument();
    });
  });

  it('shows time remaining for reserved UTXOs', async () => {
    // Set availableAt to 30 minutes from now
    const futureTime = Date.now() + 30 * 60 * 1000;
    mockGetCategorizedUtxos.mockResolvedValue({
      available: [],
      reserved: [{ txid: 'abc123', vout: 0, value: 500_000, confirmed: true, availableAt: futureTime }],
    });

    render(<UtxoStatus />);

    await waitFor(() => {
      // Should show approximately 30 minutes - use getAllByText since multiple elements match
      const timeElements = screen.getAllByText(/30m/);
      expect(timeElements.length).toBeGreaterThan(0);
    });
  });

  it('does not show details button when no reserved UTXOs', async () => {
    mockGetCategorizedUtxos.mockResolvedValue({
      available: [{ txid: 'abc123', vout: 0, value: 500_000, confirmed: true }],
      reserved: [],
    });

    render(<UtxoStatus />);

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /show expiry times/i })).not.toBeInTheDocument();
    });
  });

  it('displays green indicator for available UTXOs', async () => {
    mockGetCategorizedUtxos.mockResolvedValue({
      available: [{ txid: 'abc123', vout: 0, value: 500_000, confirmed: true }],
      reserved: [],
    });

    render(<UtxoStatus />);

    await waitFor(() => {
      const greenDot = document.querySelector('.text-green-500');
      expect(greenDot).toBeInTheDocument();
    });
  });

  it('displays yellow indicator for reserved UTXOs', async () => {
    const futureTime = Date.now() + 3600000;
    mockGetCategorizedUtxos.mockResolvedValue({
      available: [],
      reserved: [{ txid: 'abc123', vout: 0, value: 500_000, confirmed: true, availableAt: futureTime }],
    });

    render(<UtxoStatus />);

    await waitFor(() => {
      const yellowDot = document.querySelector('.text-yellow-500');
      expect(yellowDot).toBeInTheDocument();
    });
  });
});
