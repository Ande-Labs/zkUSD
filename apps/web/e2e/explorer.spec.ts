import { expect, test } from '@playwright/test';

test.describe('Explorer Page', () => {
  test.beforeEach(async ({ page }) => {
    // Mock mempool.space API responses
    await page.route('**/testnet4/api/**', async (route) => {
      const url = route.request().url();

      if (url.includes('/blocks/tip/height')) {
        await route.fulfill({
          status: 200,
          contentType: 'text/plain',
          body: '121500',
        });
        return;
      }

      if (url.includes('/outspends') || url.includes('/outspend')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([{ spent: false }]),
        });
        return;
      }

      if (url.includes('/tx/')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            txid: 'test-txid',
            status: { confirmed: true, block_height: 120191 },
            vout: [{ value: 546, scriptpubkey_address: 'tb1qtest' }],
            fee: 1234,
          }),
        });
        return;
      }

      await route.continue();
    });

    // Mock price API
    await page.route('**/api/price', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ price: 92000, source: 'mock', timestamp: Date.now() }),
      });
    });
  });

  test('should load the explorer page', async ({ page }) => {
    await page.goto('/explorer');
    await page.waitForLoadState('networkidle');

    // Check page has explorer content
    const heading = page.locator('h1');
    await expect(heading).toContainText(/Explorer|zkUSD/i, { timeout: 10000 });
  });

  test('should display Live badge', async ({ page }) => {
    await page.goto('/explorer');
    await page.waitForLoadState('networkidle');

    const liveBadge = page.locator('text=Live').first();
    await expect(liveBadge).toBeVisible({ timeout: 10000 });
  });

  test('should display Testnet4 badge', async ({ page }) => {
    await page.goto('/explorer');
    await page.waitForLoadState('networkidle');

    const testnetBadge = page.locator('text=Testnet4').first();
    await expect(testnetBadge).toBeVisible({ timeout: 10000 });
  });

  test('should display protocol statistics', async ({ page }) => {
    await page.goto('/explorer');
    await page.waitForLoadState('networkidle');

    // Check for total supply stat
    const supplyLabel = page.locator('text=Total zkUSD Supply').first();
    await expect(supplyLabel).toBeVisible({ timeout: 10000 });
  });

  test('should display deployed contracts section', async ({ page }) => {
    await page.goto('/explorer');
    await page.waitForLoadState('networkidle');

    // Check for contracts heading
    const heading = page.locator('text=Deployed Contracts').first();
    await expect(heading).toBeVisible({ timeout: 10000 });
  });

  test('should display protocol activity section', async ({ page }) => {
    await page.goto('/explorer');
    await page.waitForLoadState('networkidle');

    const heading = page.locator('text=Protocol Activity').first();
    await expect(heading).toBeVisible({ timeout: 10000 });
  });

  test('should have refresh button', async ({ page }) => {
    await page.goto('/explorer');
    await page.waitForLoadState('networkidle');

    const refreshButton = page.locator('button:has-text("Refresh")');
    await expect(refreshButton).toBeVisible({ timeout: 10000 });
  });

  test('should be accessible from home page', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');

    // Find and click the Explorer link
    const explorerLink = page.locator('a[href="/explorer"]').first();
    await expect(explorerLink).toBeVisible({ timeout: 10000 });
    await explorerLink.click();

    // Should navigate to explorer page
    await page.waitForURL('/explorer');
  });
});
