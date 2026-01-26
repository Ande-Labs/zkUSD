import { expect, test } from '@playwright/test';

test.describe('Explorer Page', () => {
  test.beforeEach(async ({ page }) => {
    // Mock mempool.space API responses for contract verification
    await page.route('**/testnet4/api/tx/*', async (route) => {
      const url = route.request().url();

      // Handle outspends requests
      if (url.endsWith('/outspends')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([
            { spent: false },
            { spent: false },
            { spent: false },
            { spent: false },
            { spent: false },
          ]),
        });
        return;
      }

      // Handle transaction requests
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          txid: '68dd47f7f3759262533e2049fe0313bd848657fb7f05875b9b5fb2d325eca3b2',
          status: {
            confirmed: true,
            block_height: 120191,
            block_time: 1737900000,
          },
          vout: [
            { value: 546, scriptpubkey_address: 'tb1qtest' },
            { value: 546, scriptpubkey_address: 'tb1qtest2' },
            { value: 546, scriptpubkey_address: 'tb1qtest3' },
            { value: 546, scriptpubkey_address: 'tb1qtest4' },
            { value: 50000, scriptpubkey_address: 'tb1qtest5' },
          ],
          fee: 1234,
        }),
      });
    });

    // Mock block height
    await page.route('**/testnet4/api/blocks/tip/height', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'text/plain',
        body: '121500',
      });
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

    // Check page heading
    const heading = page.locator('h1');
    await expect(heading).toContainText('zkUSD Explorer');
  });

  test('should display Live and Testnet4 badges', async ({ page }) => {
    await page.goto('/explorer');
    await page.waitForLoadState('networkidle');

    const liveBadge = page.locator('text=Live').first();
    await expect(liveBadge).toBeVisible({ timeout: 10000 });

    const testnetBadge = page.locator('text=Testnet4').first();
    await expect(testnetBadge).toBeVisible({ timeout: 10000 });
  });

  test('should display protocol statistics section', async ({ page }) => {
    await page.goto('/explorer');
    await page.waitForLoadState('networkidle');

    const statsSection = page.locator('section[aria-label="Protocol Statistics"]');
    await expect(statsSection).toBeVisible({ timeout: 10000 });

    // Check for key stats
    const supplyLabel = page.locator('text=Total zkUSD Supply').first();
    await expect(supplyLabel).toBeVisible({ timeout: 10000 });

    const collateralLabel = page.locator('text=Total Collateral').first();
    await expect(collateralLabel).toBeVisible({ timeout: 10000 });
  });

  test('should display deployed contracts section', async ({ page }) => {
    await page.goto('/explorer');
    await page.waitForLoadState('networkidle');

    const contractsSection = page.locator('section[aria-label="Smart Contract Status"]');
    await expect(contractsSection).toBeVisible({ timeout: 10000 });

    // Section heading with live count badge
    const heading = page.locator('text=Deployed Contracts').first();
    await expect(heading).toBeVisible({ timeout: 10000 });

    // Check for individual contract names
    const vaultManager = page.locator('text=VaultManager').first();
    await expect(vaultManager).toBeVisible({ timeout: 10000 });

    const token = page.locator('text=Token').first();
    await expect(token).toBeVisible({ timeout: 10000 });

    const oracle = page.locator('text=Oracle').first();
    await expect(oracle).toBeVisible({ timeout: 10000 });
  });

  test('should display protocol activity section', async ({ page }) => {
    await page.goto('/explorer');
    await page.waitForLoadState('networkidle');

    const activitySection = page.locator('section[aria-label="Transaction History"]');
    await expect(activitySection).toBeVisible({ timeout: 10000 });

    const heading = page.locator('text=Protocol Activity').first();
    await expect(heading).toBeVisible({ timeout: 10000 });
  });

  test('should display on-chain proof section', async ({ page }) => {
    await page.goto('/explorer');
    await page.waitForLoadState('networkidle');

    const proofSection = page.locator('section[aria-label="On-Chain Proof"]');
    await expect(proofSection).toBeVisible({ timeout: 10000 });

    // Check for token identity info
    const appIdLabel = page.locator('text=Token App ID').first();
    await expect(appIdLabel).toBeVisible({ timeout: 10000 });

    const vkLabel = page.locator('text=Verification Key').first();
    await expect(vkLabel).toBeVisible({ timeout: 10000 });

    // Check for spell TX anatomy
    const spellAnatomyLabel = page.locator('text=Mint Spell Transaction Anatomy').first();
    await expect(spellAnatomyLabel).toBeVisible({ timeout: 10000 });

    // Check for "How zkUSD Exists on Bitcoin" section
    const howItExists = page.locator('text=How zkUSD Exists on Bitcoin').first();
    await expect(howItExists).toBeVisible({ timeout: 10000 });
  });

  test('should have refresh button that works', async ({ page }) => {
    await page.goto('/explorer');
    await page.waitForLoadState('networkidle');

    const refreshButton = page.locator('button:has-text("Refresh")');
    await expect(refreshButton).toBeVisible({ timeout: 10000 });

    // Click refresh
    await refreshButton.click();

    // Should briefly show "Refreshing" state
    const refreshingText = page.locator('text=Refreshing');
    await expect(refreshingText).toBeVisible({ timeout: 5000 });
  });

  test('should show external links to mempool.space', async ({ page }) => {
    await page.goto('/explorer');
    await page.waitForLoadState('networkidle');

    // Check that external links point to mempool.space/testnet4
    const externalLinks = page.locator('a[href*="mempool.space/testnet4"]');
    const count = await externalLinks.count();
    expect(count).toBeGreaterThan(0);

    // All external links should have target="_blank"
    for (let i = 0; i < Math.min(count, 5); i++) {
      const target = await externalLinks.nth(i).getAttribute('target');
      expect(target).toBe('_blank');
    }
  });

  test('should be accessible from header navigation', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');

    // Find and click the Explorer link in the header
    const explorerLink = page.locator('a[href="/explorer"]').first();
    await expect(explorerLink).toBeVisible({ timeout: 10000 });
    await explorerLink.click();

    // Should navigate to explorer page
    await page.waitForURL('/explorer');
    const heading = page.locator('h1');
    await expect(heading).toContainText('zkUSD Explorer');
  });
});
