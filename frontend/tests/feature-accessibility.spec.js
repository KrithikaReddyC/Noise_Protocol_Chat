import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { register, openWorkspace } from './helpers.js';
for (const theme of ['light', 'dark'])
  test(`new workspace feature surfaces are accessible in ${theme}`, async ({ page }, info) => {
    await page.addInitScript((theme) => localStorage.setItem('noise_theme', theme), theme);
    await register(page, 'newfeatureaxe');
    await openWorkspace(page);
    async function audit(name) {
      const result = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      await info.attach(theme + '-' + name + '-axe.json', {
        body: JSON.stringify(result),
        contentType: 'application/json',
      });
      expect(
        result.violations.map(({ id, nodes }) => ({ id, targets: nodes.map((n) => n.target) })),
      ).toEqual([]);
    }
    await page.getByRole('button', { name: 'Shared decisions', exact: true }).click();
    await page.getByRole('button', { name: 'New decision', exact: true }).click();
    await audit('decision-editor');
    await page.getByRole('button', { name: 'Chats — conversations', exact: true }).click();
    async function tools(label) {
      await page.getByRole('button', { name: 'Workspace tools', exact: true }).click();
      await page.getByRole('button', { name: label, exact: true }).click();
      await expect(page.getByRole('dialog')).toHaveCSS('opacity', '1');
    }
    await tools('Room passport & devices');
    await audit('passport');
    await page.getByRole('button', { name: 'Trusted device transfer', exact: true }).click();
    await audit('device-transfer');
    await page.keyboard.press('Escape');
    await tools('Offline vault');
    await audit('offline-setup');
    await page.keyboard.press('Escape');
    await tools('Encrypted transfers');
    await audit('transfers');
    await page.keyboard.press('Escape');
    await tools('Activity and connection');
    await audit('activity');
    await page.keyboard.press('Escape');
  });
