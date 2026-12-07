import { test, expect } from '@playwright/test';

test('Magic Studio identity and clickable designer credit remain usable across routes', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('brand-logo')).toBeVisible();
  await expect(page.getByTestId('brand-logo')).toContainText('ماجيك ستوديو');
  await expect(page.locator('title')).toHaveText('Magic Studio — ماجيك ستوديو');

  const logoAsset = page.getByTestId('brand-logo').locator('img');
  await expect(logoAsset).toHaveJSProperty('complete', true);
  await expect(logoAsset).toHaveJSProperty('naturalWidth', 64);

  const credit = page.getByRole('link', { name: 'تصميم عبدالله المخلافي — فتح الصفحة الشخصية' });
  await expect(credit).toBeVisible();
  await expect(credit).toHaveAttribute('href', 'https://almkhlafi.carpetbazar.org/');
  await expect(credit).toHaveAttribute('target', '_blank');
  await expect(credit).toHaveAttribute('rel', /noopener noreferrer/);

  await page.getByRole('button', { name: /Settings|الإعدادات/ }).first().click();
  await expect(credit).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId('brand-logo')).toBeVisible();
  await expect(credit).toBeVisible();
  const docOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(docOverflow).toBe(false);
});
