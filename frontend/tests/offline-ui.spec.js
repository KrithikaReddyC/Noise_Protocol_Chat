import { test, expect } from '@playwright/test';
import { register, openWorkspace, unique } from './helpers.js';
import AxeBuilder from '@axe-core/playwright';
const passphrase = 'A long synthetic offline passphrase 2026';
async function vault(page) {
  await page.getByRole('button', { name: 'Workspace tools', exact: true }).click();
  await page.getByRole('button', { name: 'Offline vault', exact: true }).click();
}
test('opt-in vault survives real offline reload, keeps text encrypted at rest and sends exact queued ciphertext once after response loss', async ({
  page,
  context,
}, info) => {
  const user = await register(page, 'offlineui');
  await openWorkspace(page);
  const roomName = unique('Vault private');
  await page.getByRole('button', { name: 'Create a room', exact: true }).click();
  await page.getByLabel('Room name').fill(roomName);
  await page.getByRole('button', { name: 'Create room', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('#message-input')).toBeEnabled();
  const original = 'SNAPSHOT SENTINEL 48268';
  await page.locator('#message-input').fill(original);
  await page.getByRole('button', { name: 'Send message', exact: true }).click();
  await expect(page.locator('.message-list')).toContainText(original);
  await vault(page);
  await page.getByRole('checkbox', { name: new RegExp(roomName) }).check();
  await page.getByLabel('Vault passphrase', { exact: true }).fill(passphrase);
  await page.getByLabel('Confirm passphrase', { exact: true }).fill(passphrase);
  await page.getByRole('checkbox', { name: /^This is a trusted device/ }).check();
  await page.getByRole('button', { name: 'Prepare offline vault', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Lock vault', exact: true })).toBeVisible({
    timeout: 30000,
  });
  await expect(page.getByRole('dialog')).toHaveCSS('opacity', '1');
  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  await info.attach('offline-vault-axe.json', {
    body: JSON.stringify(axe),
    contentType: 'application/json',
  });
  expect(axe.violations).toEqual([]);
  const stored = await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const r = indexedDB.open('noise-offline-vault-v1', 1);
      r.onsuccess = () => resolve(r.result);
      r.onerror = reject;
    });
    return new Promise((resolve) => {
      const r = db.transaction('vaults').objectStore('vaults').getAll();
      r.onsuccess = () => resolve(JSON.stringify(r.result));
    });
  });
  expect(stored).not.toContain(original);
  expect(stored).not.toContain(passphrase);
  expect(stored).not.toContain(roomName);
  await context.setOffline(true);
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Your offline workspace', exact: true }),
  ).toBeVisible();
  await expect(page.locator('body')).not.toContainText(original);
  await page.getByLabel('Vault passphrase', { exact: true }).fill('wrong offline passphrase');
  await page.getByRole('button', { name: 'Unlock offline vault', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('incorrect');
  await page.getByLabel('Vault passphrase', { exact: true }).fill(passphrase);
  await page.getByRole('button', { name: 'Unlock offline vault', exact: true }).click();
  await expect(page.getByLabel('Saved conversation')).toContainText(original);
  const queued = 'QUEUED PRIVATE SENTINEL 5299';
  await page.getByLabel('Offline draft', { exact: true }).fill(queued);
  await page.getByRole('button', { name: 'Queue message', exact: true }).click();
  await expect(page.locator('.offline-outbox')).toContainText(queued);
  await page.reload();
  await page.getByLabel('Vault passphrase', { exact: true }).fill(passphrase);
  await page.getByRole('button', { name: 'Unlock offline vault', exact: true }).click();
  await expect(page.locator('.offline-outbox')).toContainText(queued);
  await context.setOffline(false);
  await page.getByRole('button', { name: 'Reconnect and sign in', exact: true }).click();
  await expect(page.locator('#message-input')).toBeEnabled();
  await vault(page);
  await page.getByLabel('Vault passphrase', { exact: true }).fill(passphrase);
  await page.getByRole('button', { name: 'Unlock offline vault', exact: true }).click();
  const requests = [];
  let dropped = false;
  await page.route('**/api/rooms/*/messages', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    requests.push(route.request().postDataJSON());
    if (!dropped) {
      dropped = true;
      await route.fetch();
      return route.abort('failed');
    }
    return route.continue();
  });
  await page.getByRole('button', { name: 'Send queued messages', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Cannot reach');
  await expect(page.locator('.offline-outbox')).toContainText(queued);
  await page.getByRole('button', { name: 'Send queued messages', exact: true }).click();
  await expect(page.locator('.offline-outbox')).not.toContainText(queued);
  expect(requests).toHaveLength(2);
  expect(requests[0]).toEqual(requests[1]);
  expect(JSON.stringify(requests)).not.toContain(queued);
  expect(requests[0].e2ee).toBeTruthy();
  await page.keyboard.press('Escape');
  await expect(page.locator('.message-row').filter({ hasText: queued })).toHaveCount(1, {
    timeout: 15000,
  });
  await vault(page);
  await page.getByRole('button', { name: 'Remove offline vault', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm removal', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Prepare offline vault', exact: true }),
  ).toBeVisible();
  expect(await page.evaluate(() => caches.has('noise-optin-shell-v1'))).toBe(false);
});
