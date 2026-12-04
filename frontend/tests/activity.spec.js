import { test, expect } from '@playwright/test';
import { register, openWorkspace, mutate, unique, password } from './helpers.js';
import AxeBuilder from '@axe-core/playwright';
test('private notifications contain no room, sender or message text and settings persist per account', async ({
  page,
  browser,
  baseURL,
}, info) => {
  await page.addInitScript(() => {
    window.__hidden = false;
    Object.defineProperty(document, 'hidden', { get: () => window.__hidden });
    window.__notifications = [];
    window.Notification = class {
      static permission = 'granted';
      static async requestPermission() {
        return 'granted';
      }
    };
  });
  const user = await register(page, 'activity');
  await openWorkspace(page);
  await page.evaluate(() => {
    navigator.serviceWorker.getRegistration = async () => ({
      showNotification: async (title, options) =>
        window.__notifications.push({ title, ...options }),
    });
  });
  await page.getByRole('button', { name: 'Workspace tools', exact: true }).click();
  await page.getByRole('button', { name: 'Activity and connection', exact: true }).click();
  await page.getByRole('button', { name: 'Enable private notifications', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('enabled');
  await page.getByLabel('Update frequency').selectOption('low');
  await page.getByRole('button', { name: 'Send a test notification', exact: true }).click();
  const notices = await page.evaluate(() => window.__notifications);
  expect(notices).toHaveLength(1);
  expect(notices[0].title).toBe('Noise');
  expect(notices[0].body).toBe('You have new activity. Open Noise to catch up.');
  expect(JSON.stringify(notices)).not.toContain(user.username);
  await expect(page.getByRole('dialog')).toHaveCSS('opacity', '1');
  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  await info.attach('activity-axe.json', {
    body: JSON.stringify(axe),
    contentType: 'application/json',
  });
  expect(axe.violations).toEqual([]);
  await page.keyboard.press('Escape');
  await page.reload();
  await page.getByRole('button', { name: 'Workspace tools', exact: true }).click();
  await page.getByRole('button', { name: 'Activity and connection', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Turn off notifications', exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel('Update frequency')).toHaveValue('low');
  await page.keyboard.press('Escape');
  await page.evaluate(() => {
    navigator.serviceWorker.getRegistration = async () => ({
      showNotification: async (title, options) =>
        window.__notifications.push({ title, ...options }),
    });
  });
  const activityRoom = (
    await mutate(page.request, '/api/rooms', {
      name: unique('Activity only'),
      visibility: 'public',
    })
  ).room;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.locator('.room-row').filter({ hasText: activityRoom.name })).toBeVisible();
  await page.evaluate(() => {
    window.__hidden = true;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  const other = await browser.newContext({ baseURL });
  try {
    const request = other.request;
    const peer = await mutate(request, '/api/auth/signup', {
      username: unique('activitypeer'),
      password,
    });
    await mutate(request, `/api/rooms/${activityRoom.id}/join`, {});
    await mutate(request, `/api/rooms/${activityRoom.id}/messages`, {
      content: 'PRIVATE NOTIFICATION SENTINEL',
      client_id: unique('activity-msg'),
    });
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect
      .poll(() => page.evaluate(() => window.__notifications.length))
      .toBeGreaterThanOrEqual(1);
    const all = await page.evaluate(() => window.__notifications);
    expect(JSON.stringify(all)).not.toContain('SENTINEL');
    expect(JSON.stringify(all)).not.toContain(peer.user.username);
  } finally {
    await other.close();
  }
});
