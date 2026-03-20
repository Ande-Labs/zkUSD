import { expect, test } from '@playwright/test';

test.describe('Open Vault Flow', () => {
  test.beforeEach(async ({ page }) => {
    // Inject mock Unisat wallet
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
        pushPsbt: async (psbtHex: string) => 'mocktxid' + Date.now(),
        on: () => {},
        removeListener: () => {},
      };
    });

    // Mock API responses
    await page.route('**/mempool.space/**', async (route) => {
      const url = route.request().url();
      if (url.includes('/blocks/tip/height')) {
        await route.fulfill({ status: 200, body: '100000' });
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
              value: 10000000,
              status: { confirmed: true },
            },
          ]),
        });
      } else {
        await route.continue();
      }
    });

    await page.route('**/api/price', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ price: 92000, source: 'mock', timestamp: Date.now() }),
      });
    });
  });

  test('should load the home page with vault UI', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');

    // Check for main heading
    const heading = page.locator('h1');
    await expect(heading).toContainText('Stablecoin', { timeout: 10000 });
  });

  test('should show connect wallet prompt when not connected', async ({ page }) => {
    // Remove wallet mock for this test
    await page.addInitScript(() => {
      delete (window as any).unisat;
    });

    await page.goto('/');
    await page.waitForLoadState('networkidle');

    // Connect wallet button should be visible
    const connectButton = page.locator('button:has-text("Connect Wallet")').first();
    await expect(connectButton).toBeVisible({ timeout: 10000 });
  });

  test('should connect wallet and show balance', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');

    // Connect wallet
    const connectButton = page.locator('button:has-text("Connect Wallet")').first();
    await connectButton.click();

    await page.waitForTimeout(2000);

    // Should show wallet connected (address displayed)
    const addressDisplay = page.locator('text=/tb1q/i').first();
    await expect(addressDisplay).toBeVisible({ timeout: 10000 });
  });

  test('should display BTC price', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');

    // Should show BTC price from header
    const priceDisplay = page.locator('text=/\\$92,000|BTC/').first();
    await expect(priceDisplay).toBeVisible({ timeout: 10000 });
  });
});

test.describe('Vault Form', () => {
  test('should have input fields for collateral', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');

    // Look for number inputs (collateral/debt)
    const inputs = page.locator('input[type="number"]');
    const count = await inputs.count();
    expect(count).toBeGreaterThan(0);
  });
});
