import { test, expect } from '@playwright/test';
import { openWorkspace, register } from './helpers.js';

test('matte-card light responds without moving its target and stops for reduced motion', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 8 }),
  );
  await register(page, 'material');
  await openWorkspace(page);
  const card = page.getByRole('button', { name: 'Scan invitation', exact: true });
  await expect(card).toHaveAttribute('data-material-depth', 'true');
  const before = await card.boundingBox();
  await page.mouse.move(before.x + before.width * 0.85, before.y + before.height * 0.2);
  await expect
    .poll(() =>
      card.locator('.material-card-light').evaluate((el) => Number(getComputedStyle(el).opacity)),
    )
    .toBeGreaterThan(0.3);
  await expect
    .poll(() =>
      card.locator('.material-card-light').evaluate((el) => {
        const transform = getComputedStyle(el).transform;
        return transform === 'none' ? 0 : Math.abs(new DOMMatrix(transform).m41);
      }),
    )
    .toBeGreaterThan(1);
  const after = await card.boundingBox();
  for (const key of ['x', 'y', 'width', 'height'])
    expect(Math.abs(after[key] - before[key])).toBeLessThan(0.1);
  await card.click();
  await expect(page.getByRole('dialog')).toContainText('Scan your way into Noise');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(card).toHaveAttribute('data-material-depth', 'false');
  await expect(card.locator('.material-card-light')).toHaveCSS('opacity', '0');
  const room = page.locator('.room-row').filter({ hasText: 'Main Room' });
  await room.focus();
  expect(
    await room.evaluate((el) => parseFloat(getComputedStyle(el).outlineWidth)),
  ).toBeGreaterThanOrEqual(2);
  await page.keyboard.press('Enter');
  await expect(page.locator('#message-input')).toBeVisible();
});

test('touch cards keep still, fit the phone and retain scan/share keyboard alternatives', async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 375, height: 812 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'no-preference',
  });
  try {
    const page = await context.newPage();
    await register(page, 'materialtouch');
    await openWorkspace(page);
    const scan = page.getByRole('button', { name: 'Scan invitation', exact: true }),
      share = page.getByRole('button', { name: 'Share app', exact: true });
    for (const card of [scan, share]) {
      await expect(card).toHaveAttribute('data-material-depth', 'false');
      const b = await card.boundingBox();
      expect(b.height).toBeGreaterThanOrEqual(44);
      expect(b.width).toBeGreaterThanOrEqual(44);
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width).toBeLessThanOrEqual(375);
    }
    await scan.tap();
    await expect(page.getByRole('textbox', { name: 'Or paste a Noise link' })).toBeVisible();
    await page.getByRole('button', { name: 'Close dialog', exact: true }).tap();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await share.tap();
    await expect(page.getByRole('img', { name: /QR code/ })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  } finally {
    await context.close();
  }
});
