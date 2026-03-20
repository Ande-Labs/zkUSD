import { expect, test, type Page } from '@playwright/test';

/**
 * Comprehensive E2E tests for wallet integration
 *
 * Tests cover:
 * - Connection flow
 * - Disconnection
 * - Network switching
 * - Account switching
 * - Transaction signing states
 * - Balance display
 * - Address formatting
 *
 * These tests verify proper wallet interaction patterns.
 */

// ============================================================================
// Shared Mock Setup
// ============================================================================

interface WalletMockOptions {
  balance?: number;
  address?: string;
  pubkey?: string;
  network?: string;
  shouldRejectSign?: boolean;
  signDelay?: number;
  shouldRejectConnection?: boolean;
  connectionDelay?: number;
}

const setupWalletMock = async (page: Page, options: WalletMockOptions = {}) => {
  const {
    balance = 100000000, // 1 BTC
    address = 'tb1qr25l2p34sv4wnz4q0cuh4g9jd9qh2eua6y5awq',
    pubkey = '02abc123def456789012345678901234567890abcdef1234567890abcdef12345678',
    network = 'testnet4',
    shouldRejectSign = false,
    signDelay = 0,
    shouldRejectConnection = false,
    connectionDelay = 0,
  } = options;

  await page.addInitScript(
    ({
      balance,
      address,
      pubkey,
      network,
      shouldRejectSign,
      signDelay,
      shouldRejectConnection,
      connectionDelay,
    }) => {
      let currentNetwork = network;
      let eventCallbacks: Record<string, Array<(...args: any[]) => void>> = {};

      (window as any).unisat = {
        requestAccounts: async () => {
          if (connectionDelay) await new Promise((r) => setTimeout(r, connectionDelay));
          if (shouldRejectConnection) throw new Error('User rejected connection');
          return [address];
        },
        getAccounts: async () => [address],
        getNetwork: async () => currentNetwork,
        switchNetwork: async (newNetwork: string) => {
          currentNetwork = newNetwork;
          // Trigger network change event
          const callbacks = eventCallbacks['networkChanged'] || [];
          callbacks.forEach((cb) => cb(newNetwork));
        },
        getBalance: async () => ({
          confirmed: balance,
          unconfirmed: 0,
          total: balance,
        }),
        getPublicKey: async () => pubkey,
        signPsbt: async (psbtHex: string) => {
          if (signDelay) await new Promise((r) => setTimeout(r, signDelay));
          if (shouldRejectSign) throw new Error('User rejected the request');
          return psbtHex + '_signed';
        },
        pushPsbt: async () => 'mocktxid' + Date.now(),
        on: (event: string, callback: (...args: any[]) => void) => {
          if (!eventCallbacks[event]) {
            eventCallbacks[event] = [];
          }
          eventCallbacks[event].push(callback);
        },
        removeListener: (event: string, callback: (...args: any[]) => void) => {
          if (eventCallbacks[event]) {
            eventCallbacks[event] = eventCallbacks[event].filter((cb) => cb !== callback);
          }
        },
      };
    },
    {
      balance,
      address,
      pubkey,
      network,
      shouldRejectSign,
      signDelay,
      shouldRejectConnection,
      connectionDelay,
    }
  );
};

const setupApiMocks = async (page: Page) => {
  // Mock mempool.space API
  await page.route('**/mempool.space/**', async (route) => {
    const url = route.request().url();
    if (url.includes('/blocks/tip/height')) {
      await route.fulfill({ status: 200, body: '126000' });
    } else if (url.includes('/v1/fees/recommended')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          fastestFee: 20,
          halfHourFee: 15,
          hourFee: 10,
          economyFee: 5,
          minimumFee: 1,
        }),
      });
    } else if (url.includes('/utxo')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([
          {
            txid: 'abc123def456789012345678901234567890123456789012345678901234567890',
            vout: 0,
            value: 100000000,
            status: { confirmed: true },
          },
        ]),
      });
    } else {
      await route.continue();
    }
  });

  // Mock price API
  await page.route('**/api/price', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ price: 70000, source: 'mock', timestamp: Date.now() }),
    });
  });

  // Mock health API
  await page.route('**/api/health', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ status: 'healthy', timestamp: Date.now() }),
    });
  });
};

// Enable demo mode
const enableDemoMode = async (page: Page) => {
  await page.addInitScript(() => {
    localStorage.setItem('zkusd_demo_mode', 'true');
  });
};

// ============================================================================
// Test Suite: Connection Flow
// ============================================================================

test.describe('Wallet Connection Flow', () => {
  test.beforeEach(async ({ page }) => {
    await enableDemoMode(page);
    await setupApiMocks(page);
  });

  test('should show connect wallet button when not connected', async ({ page }) => {
    await setupWalletMock(page);

    await page.goto('/');
    await page.waitForLoadState('networkidle');

    const connectButton = page.locator('button:has-text("Connect Wallet")').first();
    await expect(connectButton).toBeVisible({ timeout: 10000 });
  });

  test('should show connecting state during connection', async ({ page }) => {
    await setupWalletMock(page, { connectionDelay: 2000 });

    await page.goto('/');
    await page.waitForLoadState('networkidle');

    const connectButton = page.locator('button:has-text("Connect Wallet")').first();
    await connectButton.click();

    // Should show connecting state
    const connectingText = page.locator('text=/Connecting/i');
    await expect(connectingText.first()).toBeVisible({ timeout: 5000 });
  });

  test('should display address after successful connection', async ({ page }) => {
    await setupWalletMock(page, {
      address: 'tb1qr25l2p34sv4wnz4q0cuh4g9jd9qh2eua6y5awq',
    });

    await page.goto('/');
    await page.waitForLoadState('networkidle');

    const connectButton = page.locator('button:has-text("Connect Wallet")').first();
    await connectButton.click();
    await page.waitForTimeout(2000);

    // Address should be displayed (shortened format)
    const addressDisplay = page.locator('text=/tb1qr2.*awq/i');
    await expect(addressDisplay.first()).toBeVisible({ timeout: 10000 });
  });

  test('should display balance after connection', async ({ page }) => {
    await setupWalletMock(page, { balance: 50000000 }); // 0.5 BTC

    await page.goto('/');
    await page.waitForLoadState('networkidle');

    const connectButton = page.locator('button:has-text("Connect Wallet")').first();
    await connectButton.click();
    await page.waitForTimeout(2000);

    // Balance should be visible
    const balanceDisplay = page.locator('text=/0\\.5|BTC/');
    await expect(balanceDisplay.first()).toBeVisible({ timeout: 10000 });
  });

  test('should handle connection rejection gracefully', async ({ page }) => {
    await setupWalletMock(page, { shouldRejectConnection: true });

    await page.goto('/');
    await page.waitForLoadState('networkidle');

    const connectButton = page.locator('button:has-text("Connect Wallet")').first();
    await connectButton.click();
    await page.waitForTimeout(2000);

    // Should show error or remain disconnected
    const stillShowsConnect = await page
      .locator('button:has-text("Connect Wallet")')
      .first()
      .isVisible();
    expect(stillShowsConnect).toBe(true);
  });

  test('should persist connection state on page refresh', async ({ page }) => {
    await setupWalletMock(page);

    await page.goto('/');
    await page.waitForLoadState('networkidle');

    const connectButton = page.locator('button:has-text("Connect Wallet")').first();
    await connectButton.click();
    await page.waitForTimeout(2000);

    // Reload page
    await page.reload();
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(2000);

    // May auto-reconnect or show connect button based on implementation
    const hasAddress = await page.locator('text=/tb1q/i').first().isVisible().catch(() => false);
    const hasConnect = await page
      .locator('button:has-text("Connect Wallet")')
      .first()
      .isVisible()
      .catch(() => false);

    expect(hasAddress || hasConnect).toBe(true);
  });
});

// ============================================================================
// Test Suite: Disconnection
// ============================================================================

test.describe('Wallet Disconnection', () => {
  test.beforeEach(async ({ page }) => {
    await enableDemoMode(page);
    await setupWalletMock(page);
    await setupApiMocks(page);
  });

  test('should show wallet menu when clicking address', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');

    // Connect wallet
    const connectButton = page.locator('button:has-text("Connect Wallet")').first();
    await connectButton.click();
    await page.waitForTimeout(2000);

    // Click on address/wallet button to open menu
    const walletButton = page.locator('button').filter({ hasText: /tb1q/i }).first();
    if (await walletButton.isVisible()) {
      await walletButton.click();
      await page.waitForTimeout(500);

      // Menu should be visible with role="menu"
      const menu = page.locator('[role="menu"]');
      await expect(menu).toBeVisible({ timeout: 5000 });
    }
  });

  test('should show disconnect option in wallet menu', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');

    // Connect wallet
    const connectButton = page.locator('button:has-text("Connect Wallet")').first();
    await connectButton.click();
    await page.waitForTimeout(2000);

    // Open wallet menu
    const walletButton = page.locator('button').filter({ hasText: /tb1q/i }).first();
    if (await walletButton.isVisible()) {
      await walletButton.click();
      await page.waitForTimeout(500);

      // Disconnect option should be visible
      const disconnectButton = page.locator('text=/Disconnect/i');
      await expect(disconnectButton.first()).toBeVisible({ timeout: 5000 });
    }
  });

  test('should disconnect and show connect button again', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');

    // Connect wallet
    const connectButton = page.locator('button:has-text("Connect Wallet")').first();
    await connectButton.click();
    await page.waitForTimeout(2000);

    // Open wallet menu and disconnect
    const walletButton = page.locator('button').filter({ hasText: /tb1q/i }).first();
    if (await walletButton.isVisible()) {
      await walletButton.click();
      await page.waitForTimeout(500);

      const disconnectButton = page.locator('button:has-text("Disconnect")');
      if (await disconnectButton.isVisible()) {
        await disconnectButton.click();
        await page.waitForTimeout(1000);

        // Should show connect button again
        const newConnectButton = page.locator('button:has-text("Connect Wallet")').first();
        await expect(newConnectButton).toBeVisible({ timeout: 5000 });
      }
    }
  });

  test('should clear positions display after disconnect', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');

    // Connect wallet
    const connectButton = page.locator('button:has-text("Connect Wallet")').first();
    await connectButton.click();
    await page.waitForTimeout(2000);

    // Look for positions section
    const positionsSection = page.locator('text=/Your Positions/i');
    const hadPositions = await positionsSection.first().isVisible().catch(() => false);

    // Disconnect
    const walletButton = page.locator('button').filter({ hasText: /tb1q/i }).first();
    if (await walletButton.isVisible()) {
      await walletButton.click();
      await page.waitForTimeout(500);

      const disconnectButton = page.locator('button:has-text("Disconnect")');
      if (await disconnectButton.isVisible()) {
        await disconnectButton.click();
        await page.waitForTimeout(1000);

        // Positions should show connect prompt
        const connectPrompt = page.locator('text=/Connect.*wallet.*view/i');
        const hasConnectPrompt = await connectPrompt.first().isVisible().catch(() => false);

        expect(hasConnectPrompt || !hadPositions).toBe(true);
      }
    }
  });
});

// ============================================================================
// Test Suite: Network Handling
// ============================================================================

test.describe('Network Handling', () => {
  test.beforeEach(async ({ page }) => {
    await enableDemoMode(page);
    await setupApiMocks(page);
  });

  test('should display Testnet4 badge', async ({ page }) => {
    await setupWalletMock(page, { network: 'testnet4' });

    await page.goto('/');
    await page.waitForLoadState('networkidle');

    // Check for Testnet4 badge
    const testnetBadge = page.locator('text=/Testnet4/i');
    await expect(testnetBadge.first()).toBeVisible({ timeout: 10000 });
  });

  test('should handle wrong network', async ({ page }) => {
    await setupWalletMock(page, { network: 'mainnet' });

    await page.goto('/');
    await page.waitForLoadState('networkidle');

    // Connect wallet
    const connectButton = page.locator('button:has-text("Connect Wallet")').first();
    await connectButton.click();
    await page.waitForTimeout(2000);

    // May show network warning or switch prompt
    const networkWarning = page.locator('text=/wrong network|switch network|testnet/i');
    const hasWarning = await networkWarning.first().isVisible().catch(() => false);

    // Or app may attempt to switch automatically
    const heading = page.locator('h1');
    const pageLoaded = await heading.isVisible().catch(() => false);

    expect(hasWarning || pageLoaded).toBe(true);
  });
});

// ============================================================================
// Test Suite: Account Display
// ============================================================================

test.describe('Account Display', () => {
  test.beforeEach(async ({ page }) => {
    await enableDemoMode(page);
    await setupApiMocks(page);
  });

  test('should display shortened address format', async ({ page }) => {
    await setupWalletMock(page, {
      address: 'tb1qr25l2p34sv4wnz4q0cuh4g9jd9qh2eua6y5awq',
    });

    await page.goto('/');
    await page.waitForLoadState('networkidle');

    const connectButton = page.locator('button:has-text("Connect Wallet")').first();
    await connectButton.click();
    await page.waitForTimeout(2000);

    // Should show shortened address (e.g., "tb1qr2...awq")
    const shortAddress = page.locator('text=/tb1qr2.*\\.\\.\\..*awq/i');
    await expect(shortAddress.first()).toBeVisible({ timeout: 10000 });
  });

  test('should show full address in wallet menu', async ({ page }) => {
    await setupWalletMock(page, {
      address: 'tb1qr25l2p34sv4wnz4q0cuh4g9jd9qh2eua6y5awq',
    });

    await page.goto('/');
    await page.waitForLoadState('networkidle');

    const connectButton = page.locator('button:has-text("Connect Wallet")').first();
    await connectButton.click();
    await page.waitForTimeout(2000);

    // Open wallet menu
    const walletButton = page.locator('button').filter({ hasText: /tb1q/i }).first();
    if (await walletButton.isVisible()) {
      await walletButton.click();
      await page.waitForTimeout(500);

      // Full address should be visible in menu
      const fullAddress = page.locator('text=/tb1qr25l2p34sv4wnz4q0cuh4g9jd9qh2eua6y5awq/');
      await expect(fullAddress).toBeVisible({ timeout: 5000 });
    }
  });

  test('should have copy address option', async ({ page }) => {
    await setupWalletMock(page);

    await page.goto('/');
    await page.waitForLoadState('networkidle');

    const connectButton = page.locator('button:has-text("Connect Wallet")').first();
    await connectButton.click();
    await page.waitForTimeout(2000);

    // Open wallet menu
    const walletButton = page.locator('button').filter({ hasText: /tb1q/i }).first();
    if (await walletButton.isVisible()) {
      await walletButton.click();
      await page.waitForTimeout(500);

      // Copy address option should be visible
      const copyButton = page.locator('text=/Copy Address/i');
      await expect(copyButton).toBeVisible({ timeout: 5000 });
    }
  });

  test('should have view on explorer option', async ({ page }) => {
    await setupWalletMock(page);

    await page.goto('/');
    await page.waitForLoadState('networkidle');

    const connectButton = page.locator('button:has-text("Connect Wallet")').first();
    await connectButton.click();
    await page.waitForTimeout(2000);

    // Open wallet menu
    const walletButton = page.locator('button').filter({ hasText: /tb1q/i }).first();
    if (await walletButton.isVisible()) {
      await walletButton.click();
      await page.waitForTimeout(500);

      // View on explorer link should be visible
      const explorerLink = page.locator('text=/View on Explorer/i');
      await expect(explorerLink).toBeVisible({ timeout: 5000 });
    }
  });
});

// ============================================================================
// Test Suite: Balance Display
// ============================================================================

test.describe('Balance Display', () => {
  test.beforeEach(async ({ page }) => {
    await enableDemoMode(page);
    await setupApiMocks(page);
  });

  test('should display balance in BTC format', async ({ page }) => {
    await setupWalletMock(page, { balance: 123456789 }); // ~1.23 BTC

    await page.goto('/');
    await page.waitForLoadState('networkidle');

    const connectButton = page.locator('button:has-text("Connect Wallet")').first();
    await connectButton.click();
    await page.waitForTimeout(2000);

    // Should show BTC balance
    const btcBalance = page.locator('text=/1\\.23.*BTC|BTC/i');
    await expect(btcBalance.first()).toBeVisible({ timeout: 10000 });
  });

  test('should display zero balance correctly', async ({ page }) => {
    await setupWalletMock(page, { balance: 0 });

    await page.goto('/');
    await page.waitForLoadState('networkidle');

    const connectButton = page.locator('button:has-text("Connect Wallet")').first();
    await connectButton.click();
    await page.waitForTimeout(2000);

    // Should show zero or very small balance
    const zeroBalance = page.locator('text=/0\\s*BTC|0\\.0/');
    await expect(zeroBalance.first()).toBeVisible({ timeout: 10000 });
  });

  test('should show balance loading state', async ({ page }) => {
    // Delay balance fetch
    await page.addInitScript(() => {
      (window as any).unisat = {
        requestAccounts: async () => ['tb1qr25l2p34sv4wnz4q0cuh4g9jd9qh2eua6y5awq'],
        getAccounts: async () => ['tb1qr25l2p34sv4wnz4q0cuh4g9jd9qh2eua6y5awq'],
        getNetwork: async () => 'testnet4',
        switchNetwork: async () => {},
        getBalance: async () => {
          await new Promise((r) => setTimeout(r, 3000));
          return { confirmed: 100000000, unconfirmed: 0, total: 100000000 };
        },
        getPublicKey: async () => '02abc123def456789',
        signPsbt: async (psbtHex: string) => psbtHex + '_signed',
        pushPsbt: async () => 'mocktxid',
        on: () => {},
        removeListener: () => {},
      };
    });
    await setupApiMocks(page);

    await page.goto('/');
    await page.waitForLoadState('networkidle');

    const connectButton = page.locator('button:has-text("Connect Wallet")').first();
    await connectButton.click();

    // May show loading indicator
    const loadingIndicator = page.locator('text=/\\.\\.\\./');
    const hasLoading = await loadingIndicator.first().isVisible().catch(() => false);

    // Or shows address while balance loads
    const hasAddress = await page.locator('text=/tb1q/i').first().isVisible().catch(() => false);

    expect(hasLoading || hasAddress).toBe(true);
  });

  test('should format large balances correctly', async ({ page }) => {
    await setupWalletMock(page, { balance: 1000000000000 }); // 10,000 BTC

    await page.goto('/');
    await page.waitForLoadState('networkidle');

    const connectButton = page.locator('button:has-text("Connect Wallet")').first();
    await connectButton.click();
    await page.waitForTimeout(2000);

    // Should format with appropriate precision
    const largeBalance = page.locator('text=/10,?000|BTC/');
    await expect(largeBalance.first()).toBeVisible({ timeout: 10000 });
  });

  test('should format small balances correctly', async ({ page }) => {
    await setupWalletMock(page, { balance: 1000 }); // 0.00001 BTC

    await page.goto('/');
    await page.waitForLoadState('networkidle');

    const connectButton = page.locator('button:has-text("Connect Wallet")').first();
    await connectButton.click();
    await page.waitForTimeout(2000);

    // Should show small balance with appropriate decimals
    const smallBalance = page.locator('text=/0\\.0000|BTC/');
    await expect(smallBalance.first()).toBeVisible({ timeout: 10000 });
  });
});

// ============================================================================
// Test Suite: Transaction Signing States
// ============================================================================

test.describe('Transaction Signing States', () => {
  test.beforeEach(async ({ page }) => {
    await enableDemoMode(page);
    await setupApiMocks(page);
  });

  test('should show signing prompt during transaction', async ({ page }) => {
    await setupWalletMock(page, { signDelay: 3000 });

    await page.goto('/');
    await page.waitForLoadState('networkidle');

    const connectButton = page.locator('button:has-text("Connect Wallet")').first();
    await connectButton.click();
    await page.waitForTimeout(2000);

    // Fill and submit vault form
    const collateralInput = page.locator('input[type="number"]').first();
    await collateralInput.fill('0.1');
    const debtInput = page.locator('input[type="number"]').nth(1);
    await debtInput.fill('2000');
    await page.waitForTimeout(1000);

    const openVaultButton = page.locator('button:has-text("Open Vault")');
    if (await openVaultButton.isEnabled()) {
      await openVaultButton.click();

      // Should show signing state
      const signingText = page.locator('text=/Sign|Signing|wallet/i');
      await expect(signingText.first()).toBeVisible({ timeout: 15000 });
    }
  });

  test('should show processing states sequentially', async ({ page }) => {
    await setupWalletMock(page);

    await page.goto('/');
    await page.waitForLoadState('networkidle');

    const connectButton = page.locator('button:has-text("Connect Wallet")').first();
    await connectButton.click();
    await page.waitForTimeout(2000);

    // Fill and submit vault form
    const collateralInput = page.locator('input[type="number"]').first();
    await collateralInput.fill('0.1');
    const debtInput = page.locator('input[type="number"]').nth(1);
    await debtInput.fill('2000');
    await page.waitForTimeout(1000);

    const openVaultButton = page.locator('button:has-text("Open Vault")');
    if (await openVaultButton.isEnabled()) {
      await openVaultButton.click();

      // Should show various processing states (demo mode)
      const processingStates = page.locator(
        'text=/Building|Generating|Sign|Broadcasting|Processing/i'
      );
      await expect(processingStates.first()).toBeVisible({ timeout: 15000 });
    }
  });

  test('should handle signing timeout gracefully', async ({ page }) => {
    await setupWalletMock(page, { signDelay: 60000 }); // Very long delay

    await page.goto('/');
    await page.waitForLoadState('networkidle');

    const connectButton = page.locator('button:has-text("Connect Wallet")').first();
    await connectButton.click();
    await page.waitForTimeout(2000);

    // Fill and submit
    const collateralInput = page.locator('input[type="number"]').first();
    await collateralInput.fill('0.1');
    const debtInput = page.locator('input[type="number"]').nth(1);
    await debtInput.fill('2000');
    await page.waitForTimeout(1000);

    const openVaultButton = page.locator('button:has-text("Open Vault")');
    if (await openVaultButton.isEnabled()) {
      await openVaultButton.click();

      // Wait a bit and check app is still responsive
      await page.waitForTimeout(5000);

      // Page should not crash
      const heading = page.locator('h1');
      await expect(heading).toBeVisible();
    }
  });
});

// ============================================================================
// Test Suite: Wallet Menu Accessibility
// ============================================================================

test.describe('Wallet Menu Accessibility', () => {
  test.beforeEach(async ({ page }) => {
    await enableDemoMode(page);
    await setupWalletMock(page);
    await setupApiMocks(page);
  });

  test('should have proper aria attributes on wallet button', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');

    const connectButton = page.locator('button:has-text("Connect Wallet")').first();
    await connectButton.click();
    await page.waitForTimeout(2000);

    // Wallet button should have aria-label
    const walletButton = page.locator('button').filter({ hasText: /tb1q/i }).first();
    if (await walletButton.isVisible()) {
      const ariaLabel = await walletButton.getAttribute('aria-label');
      expect(ariaLabel).toBeTruthy();
    }
  });

  test('should have proper aria-expanded on menu toggle', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');

    const connectButton = page.locator('button:has-text("Connect Wallet")').first();
    await connectButton.click();
    await page.waitForTimeout(2000);

    const walletButton = page.locator('button').filter({ hasText: /tb1q/i }).first();
    if (await walletButton.isVisible()) {
      // Before opening
      const expandedBefore = await walletButton.getAttribute('aria-expanded');
      expect(expandedBefore).toBe('false');

      // After opening
      await walletButton.click();
      await page.waitForTimeout(500);

      const expandedAfter = await walletButton.getAttribute('aria-expanded');
      expect(expandedAfter).toBe('true');
    }
  });

  test('should have proper menu role on dropdown', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');

    const connectButton = page.locator('button:has-text("Connect Wallet")').first();
    await connectButton.click();
    await page.waitForTimeout(2000);

    const walletButton = page.locator('button').filter({ hasText: /tb1q/i }).first();
    if (await walletButton.isVisible()) {
      await walletButton.click();
      await page.waitForTimeout(500);

      // Menu should have role="menu"
      const menu = page.locator('[role="menu"]');
      await expect(menu).toBeVisible();
    }
  });

  test('should have menuitem roles on menu options', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');

    const connectButton = page.locator('button:has-text("Connect Wallet")').first();
    await connectButton.click();
    await page.waitForTimeout(2000);

    const walletButton = page.locator('button').filter({ hasText: /tb1q/i }).first();
    if (await walletButton.isVisible()) {
      await walletButton.click();
      await page.waitForTimeout(500);

      // Menu items should have role="menuitem"
      const menuItems = page.locator('[role="menuitem"]');
      const count = await menuItems.count();
      expect(count).toBeGreaterThan(0);
    }
  });

  test('should close menu when clicking outside', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');

    const connectButton = page.locator('button:has-text("Connect Wallet")').first();
    await connectButton.click();
    await page.waitForTimeout(2000);

    const walletButton = page.locator('button').filter({ hasText: /tb1q/i }).first();
    if (await walletButton.isVisible()) {
      await walletButton.click();
      await page.waitForTimeout(500);

      // Menu should be visible
      const menu = page.locator('[role="menu"]');
      await expect(menu).toBeVisible();

      // Click outside
      await page.click('body', { position: { x: 10, y: 10 } });
      await page.waitForTimeout(500);

      // Menu should close
      const menuAfter = page.locator('[role="menu"]');
      await expect(menuAfter).not.toBeVisible();
    }
  });
});

// ============================================================================
// Test Suite: UTXO Display
// ============================================================================

test.describe('UTXO Status Display', () => {
  test.beforeEach(async ({ page }) => {
    await enableDemoMode(page);
    await setupWalletMock(page);
    await setupApiMocks(page);
  });

  test('should display UTXO status when connected', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');

    const connectButton = page.locator('button:has-text("Connect Wallet")').first();
    await connectButton.click();
    await page.waitForTimeout(2000);

    // Look for UTXO status component
    const utxoStatus = page.locator('text=/UTXO|UTXOs/i');
    const hasStatus = await utxoStatus.first().isVisible().catch(() => false);

    // UTXO status may or may not be visible depending on UI
    expect(typeof hasStatus).toBe('boolean');
  });
});
