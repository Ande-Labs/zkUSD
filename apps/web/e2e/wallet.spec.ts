import { expect, test } from '@playwright/test';

test.describe('Wallet Connection', () => {
  test.beforeEach(async ({ page }) => {
    // Inject mock Unisat wallet before page loads
    await page.addInitScript(() => {
      (window as any).unisat = {
        requestAccounts: async () => ['tb1qr25l2p34sv4wnz4q0cuh4g9jd9qh2eua6y5awq'],
        getAccounts: async () => ['tb1qr25l2p34sv4wnz4q0cuh4g9jd9qh2eua6y5awq'],
        getNetwork: async () => 'testnet',
        switchNetwork: async () => {},
        getBalance: async () => ({
          confirmed: 10000000,
          unconfirmed: 0,
          total: 10000000,
        }),
        getPublicKey: async () => '02abc123def456789',
        signPsbt: async (psbtHex: string) => psbtHex + 'signed',
        pushPsbt: async (psbtHex: string) => 'mocktxid123456789',
        on: () => {},
        removeListener: () => {},
      };
    });
  });

  test('should show connect wallet button', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');

    const connectButton = page.locator('button:has-text("Connect Wallet")').first();
    await expect(connectButton).toBeVisible({ timeout: 10000 });
  });

  test('should connect wallet when clicking connect', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');

    // Click connect button
    const connectButton = page.locator('button:has-text("Connect Wallet")').first();
    await connectButton.click();

    // Wait for connection
    await page.waitForTimeout(2000);

    // Should show address (shortened format)
    const addressDisplay = page.locator('text=/tb1q.*\\.\\.\\..*awq/i').first();
    await expect(addressDisplay).toBeVisible({ timeout: 10000 });
  });

  test('should display balance after connection', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');

    // Connect wallet
    const connectButton = page.locator('button:has-text("Connect Wallet")').first();
    await connectButton.click();

    await page.waitForTimeout(2000);

    // Should show BTC balance (0.1 BTC = 10000000 sats)
    const balance = page.locator('text=/0\\.1.*BTC/').first();
    await expect(balance).toBeVisible({ timeout: 10000 });
  });
});

test.describe('Wallet - No Wallet Installed', () => {
  test('should show connect button even without wallet', async ({ page }) => {
    // Don't inject wallet mock
    await page.goto('/');
    await page.waitForLoadState('networkidle');

    const connectButton = page.locator('button:has-text("Connect Wallet")').first();
    await expect(connectButton).toBeVisible({ timeout: 10000 });
  });
});
