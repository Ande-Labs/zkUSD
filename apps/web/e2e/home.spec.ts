import { expect, test } from '@playwright/test';

test.describe('Home Page', () => {
  test('should load the home page', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');

    // Check that the page has the zkUSD title/heading
    const heading = page.locator('h1');
    await expect(heading).toContainText('Stablecoin', { timeout: 10000 });
  });

  test('should display zkUSD logo in header', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');

    // Check for zkUSD logo text
    const logo = page.locator('text=zkUSD').first();
    await expect(logo).toBeVisible({ timeout: 10000 });
  });

  test('should display Testnet4 badge', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');

    // Check for Testnet4 badge
    const testnetBadge = page.locator('text=Testnet4').first();
    await expect(testnetBadge).toBeVisible({ timeout: 10000 });
  });

  test('should display connect wallet button in header', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');

    // Look for connect wallet button
    const connectButton = page.locator('button:has-text("Connect Wallet")').first();
    await expect(connectButton).toBeVisible({ timeout: 10000 });
  });

  test('should display How It Works section', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');

    // Check for How It Works section
    const howItWorks = page.locator('text=How It Works').first();
    await expect(howItWorks).toBeVisible({ timeout: 10000 });
  });

  test('should display Explorer link', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');

    // Check for Explorer link
    const explorerLink = page.locator('a[href="/explorer"]').first();
    await expect(explorerLink).toBeVisible({ timeout: 10000 });
  });

  test('should navigate to Explorer page', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');

    // Click Explorer link
    const explorerLink = page.locator('a[href="/explorer"]').first();
    await explorerLink.click();

    // Should navigate to explorer
    await page.waitForURL('/explorer');
  });
});
