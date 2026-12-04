import {readFile} from 'node:fs/promises';
import {test, expect} from '@playwright/test';
import {createRoom, openWorkspace, password, register, unique} from './helpers.js';

async function upload(request, room, name, bytes) {
  const {csrf_token} = await (await request.get('/api/session')).json();
  const response = await request.post(`/api/rooms/${room}/files`, {
    headers: {'X-CSRF-Token': csrf_token},
    multipart: {file: {name, mimeType: 'text/plain', buffer: bytes}},
  });
  expect(response.ok(), await response.text()).toBeTruthy();
  return response.json();
}

test('room creation, roster, invitation, leave cancellation and rejoin follow their labels', async ({page, context}) => {
  const account = await register(page, 'room_audit');
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openWorkspace(page);
  await page.getByRole('button', {name: 'Create a room', exact: true}).click();
  const dialog = page.getByRole('dialog');
  const name = unique('Review_room');
  await expect(dialog.getByRole('radio', {name: /By invitation/})).toBeChecked();
  await dialog.getByLabel('Room name').fill(name);
  await dialog.getByLabel('Description (optional)').fill('A room for a complete interaction audit.');
  await dialog.getByRole('button', {name: 'Cancel', exact: true}).click();
  await expect(dialog).toContainText('Keep your room draft?');
  await dialog.getByRole('button', {name: 'Keep editing', exact: true}).click();
  await expect(dialog.getByLabel('Room name')).toHaveValue(name);
  await expect(dialog.getByLabel('Description (optional)')).toHaveValue('A room for a complete interaction audit.');
  await dialog.getByRole('radio', {name: /Anyone in this workspace/}).check();
  await dialog.getByRole('button', {name: 'Create room', exact: true}).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('textbox', {name: `Message ${name}`, exact: true})).toBeEnabled();
  const rooms = await (await page.request.get('/api/rooms')).json();
  const room = rooms.rooms.find(item => item.name === name);
  expect(room.visibility).toBe('public');
  await page.getByRole('button', {name: 'Room members and details', exact: true}).click();
  await expect(dialog.getByRole('heading', {name: 'People in this room', exact: true})).toBeVisible();
  await expect(dialog.locator('.member-list')).toContainText(account.username);
  await dialog.getByRole('button', {name: 'Leave room', exact: true}).click();
  await expect(dialog).toContainText('Leave this conversation?');
  await dialog.getByRole('button', {name: 'Stay in room', exact: true}).click();
  await expect(dialog).toContainText('People in this room');
  await dialog.getByRole('button', {name: 'Leave room', exact: true}).click();
  await dialog.getByRole('button', {name: 'Leave room', exact: true}).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('textbox', {name: 'Message Main Room', exact: true})).toBeEnabled();
  expect((await page.request.get(`/api/rooms/${room.id}/messages`)).status()).toBe(403);
  await page.getByRole('button', {name: `Join ${name}`, exact: true}).click();
  await expect(page.getByRole('textbox', {name: `Message ${name}`, exact: true})).toBeEnabled();

  const privateRoom = await createRoom(page, unique('Private_invitation'));
  await openWorkspace(page, privateRoom.id);
  await page.getByRole('button', {name: 'Room members and details', exact: true}).click();
  await dialog.getByRole('button', {name: 'Invite people', exact: true}).click();
  const invite = dialog.getByLabel('Invitation link', {exact: true});
  const link = new URL(await invite.inputValue());
  expect(link.searchParams.get('room')).toBe(privateRoom.id);
  expect(link.searchParams.get('invite')).toBe(privateRoom.invite_code);
  await expect(invite).toHaveAttribute('readonly', '');
  await dialog.getByRole('button', {name: 'Copy', exact: true}).click();
  await expect(dialog.getByRole('button', {name: 'Copied', exact: true})).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link.href);
  await dialog.getByRole('button', {name: 'Close dialog', exact: true}).click();
  await expect(page.getByRole('textbox', {name: `Message ${privateRoom.name}`, exact: true})).toBeEnabled();
});

test('composer tools preserve the draft and validate external media before insertion', async ({page}) => {
  await register(page, 'composer_audit');
  const room = await createRoom(page, unique('Composer_tools'));
  await openWorkspace(page, room.id);
  const composer = page.locator('#message-input');
  await composer.fill('Review this');
  await composer.press('Shift+Enter');
  await expect(composer).toHaveValue('Review this\n');
  await page.getByRole('button', {name: 'Insert emoji', exact: true}).click();
  await page.getByRole('button', {name: 'Insert 🎉', exact: true}).click();
  await expect(composer).toHaveValue('Review this\n🎉');
  await expect(composer).toBeFocused();
  await page.getByRole('button', {name: 'Formatting help', exact: true}).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Bold emphasis');
  await expect(dialog).toContainText('A small code snippet');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(composer).toHaveValue('Review this\n🎉');
  await page.getByRole('button', {name: 'GIF', exact: true}).click();
  await expect(dialog).toContainText('GIF search is unavailable on this service.');
  const media = dialog.getByRole('textbox', {name: 'Image or GIF link', exact: true});
  await media.fill('http://example.test/review.gif');
  await dialog.getByRole('button', {name: 'Add to message', exact: true}).click();
  await expect(dialog.getByRole('alert')).toContainText('Use a complete HTTPS image or GIF link.');
  await expect(composer).toHaveValue('Review this\n🎉');
  await media.fill('https://example.test/review.gif');
  await dialog.getByRole('button', {name: 'Add to message', exact: true}).click();
  await expect(dialog).toBeHidden();
  await expect(composer).toHaveValue('Review this\n🎉\n![](https://example.test/review.gif)');
  await expect(composer).toBeFocused();
  await page.getByRole('button', {name: 'Send message', exact: true}).click();
  await expect(page.locator('.message-list').getByRole('button', {name: /Show shared image/})).toBeVisible();
  const history = await (await page.request.get(`/api/rooms/${room.id}/messages`)).json();
  expect(history.messages).toHaveLength(1);
  expect(history.messages[0].content).toBe('Review this\n🎉\n![](https://example.test/review.gif)');
});

test('file library filters, searches, sorts and downloads across joined rooms', async ({page}, testInfo) => {
  await page.addInitScript(() => localStorage.setItem('noise_theme', 'dark'));
  await register(page, 'library_audit');
  const first = await createRoom(page, unique('Research_files'));
  const second = await createRoom(page, unique('Review_files'));
  const small = Buffer.from('Small research note.');
  const large = Buffer.from('Longer review note.\n'.repeat(25));
  await upload(page.request, first.id, 'a-research.txt', small);
  await upload(page.request, second.id, 'z-review.txt', large);
  await openWorkspace(page, first.id);
  await page.getByRole('button', {name: 'Shared files', exact: true}).click();
  const table = page.getByRole('table');
  await expect(table).toContainText('a-research.txt');
  await expect(table).not.toContainText('z-review.txt');
  await page.getByRole('combobox', {name: 'Filter by room', exact: true}).selectOption('all');
  await expect(table).toContainText('z-review.txt');
  const query = page.getByRole('searchbox', {name: 'Search shared files', exact: true});
  await query.fill('nothing-matches-this');
  await expect(page.getByRole('heading', {name: 'No matching files.', exact: true})).toBeVisible();
  await query.fill('review');
  await expect(table).toContainText('z-review.txt');
  await expect(table).not.toContainText('a-research.txt');
  await query.fill('');
  await page.getByRole('combobox', {name: 'Sort files', exact: true}).selectOption('name');
  await expect(table.locator('tbody tr').first()).toContainText('a-research.txt');
  await page.getByRole('combobox', {name: 'Sort files', exact: true}).selectOption('size');
  await expect(table.locator('tbody tr').first()).toContainText('z-review.txt');
  await page.getByRole('combobox', {name: 'Sort files', exact: true}).selectOption('newest');
  const downloadEvent = page.waitForEvent('download');
  await page.getByRole('link', {name: 'Download z-review.txt', exact: true}).click();
  const download = await downloadEvent;
  const target = testInfo.outputPath('z-review.txt');
  await download.saveAs(target);
  expect(await readFile(target)).toEqual(large);
  await table.getByRole('button', {name: second.name, exact: true}).click();
  await expect(page.getByRole('textbox', {name: `Message ${second.name}`, exact: true})).toBeEnabled();
  await page.getByRole('button', {name: /Switch to light theme/, exact: true}).click();
  await page.getByRole('button', {name: 'Room members and details', exact: true}).click();
  await expect(page.getByRole('dialog')).toContainText(second.name);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await page.getByRole('button', {name: /Switch to dark theme/, exact: true}).click();
  await page.getByRole('button', {name: 'About privacy', exact: true}).click();
  await expect(page.getByRole('dialog')).toContainText('Private rooms, encrypted in your browser');
  await page.getByRole('button', {name: 'Close dialog', exact: true}).click();
});

test('diagnostics runs real checks and exports measured benchmark results through the UI', async ({page}, testInfo) => {
  test.setTimeout(90000);
  await register(page, 'diagnostics_audit');
  await openWorkspace(page);
  let releaseStatus;
  const statusHeld = new Promise(resolve => {releaseStatus = resolve;});
  let held = false;
  await page.route('**/api/diagnostics/security', async route => {
    if (route.request().method() === 'GET' && !held) {
      held = true;
      await statusHeld;
    }
    await route.continue();
  });
  await page.getByRole('button', {name: 'Transport diagnostics', exact: true}).click();
  await expect(page.getByText('Checking for an existing run…', {exact: true}).first()).toBeVisible();
  await expect(page.getByRole('button', {name: 'Run security checks', exact: true})).toBeDisabled();
  releaseStatus();
  await expect(page.getByRole('heading', {name: 'Start with the evidence', exact: true})).toBeVisible();
  await page.getByRole('button', {name: 'Run security checks', exact: true}).click();
  await expect(page.getByRole('heading', {name: '8 of 8 checks passed', exact: true})).toBeVisible({timeout:30000});
  await expect(page.getByRole('list', {name: 'Executed security check results'}).getByRole('listitem')).toHaveCount(8);
  await page.getByRole('tab', {name: 'Performance', exact: true}).click();
  await expect(page.getByRole('heading', {name: 'No measurements yet', exact: true})).toBeVisible();
  const count = page.getByRole('spinbutton', {name: 'Messages per trial', exact: true});
  const size = page.getByRole('spinbutton', {name: 'Payload size', exact: true});
  await count.fill('0');
  for (const id of ['noise', 'tls13', 'plain_tls', 'unencrypted']) await page.locator(`#benchmark-protocol-${id}`).uncheck();
  await page.getByRole('button', {name: 'Run benchmark', exact: true}).click();
  await expect(page.getByText('Enter a whole number between 1 and 2,000.', {exact: true})).toBeVisible();
  await expect(page.getByText('Select at least one protocol to measure.', {exact: true})).toBeVisible();
  await expect(count).toBeFocused();
  await count.fill('3');
  await size.fill('32');
  await page.locator('#benchmark-protocol-noise').check();
  await page.locator('#benchmark-protocol-tls13').check();
  await page.getByRole('button', {name: 'Run benchmark', exact: true}).click();
  const results = page.getByRole('region', {name: 'Your benchmark results', exact: true});
  await expect(results).toBeVisible({timeout:30000});
  await expect(results.getByRole('table')).toContainText('Noise XX');
  await expect(results.getByRole('table')).toContainText('TLS 1.3');
  await results.getByRole('button', {name: 'Show latency chart', exact: true}).click();
  await expect(page.locator('#latency-chart')).toBeVisible();
  await results.getByRole('button', {name: 'Hide latency chart', exact: true}).click();
  await expect(page.locator('#latency-chart')).toBeHidden();
  await page.getByText('Methodology & environment', {exact: true}).click();
  await expect(page.locator('details.methodology')).toHaveAttribute('open', '');
  for (const format of ['JSON', 'CSV']) {
    const downloadEvent = page.waitForEvent('download');
    await results.getByRole('link', {name: `Export ${format}`, exact: true}).click();
    const download = await downloadEvent;
    const target = testInfo.outputPath(`noise-benchmark.${format.toLowerCase()}`);
    await download.saveAs(target);
    const content = await readFile(target, 'utf8');
    if (format === 'JSON') {
      const data = JSON.parse(content);
      expect(data.status).toBe('completed');
      expect(Object.keys(data.results).sort()).toEqual(['noise', 'tls13']);
      for (const result of Object.values(data.results)) {
        expect(result.messages).toBe(3);
        expect(result.message_size).toBe(32);
        expect(result.trials).toBe(3);
        expect(result.avg_latency).toBeGreaterThan(0);
      }
    } else {
      expect(content).toContain('protocol,');
      expect(content).toMatch(/\nnoise,/);
      expect(content).toMatch(/\ntls13,/);
    }
  }
});

test('profile changes, password error recovery and confirmed sign-out survive a new sign-in', async ({page}) => {
  const account = await register(page, 'account_audit');
  await openWorkspace(page);
  await page.getByRole('button', {name: /Settings — profile and account/}).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Display name')).toBeEnabled();
  await dialog.getByLabel('Display name').fill('Capstone account reviewer');
  await dialog.getByLabel('Email (optional)', {exact:true}).fill('synthetic-reviewer@example.test');
  await dialog.getByRole('button', {name: 'Cobalt avatar color', exact:true}).click();
  await dialog.getByRole('button', {name: 'Save profile', exact:true}).click();
  await expect(dialog.getByRole('status')).toContainText('Your profile is saved.');
  await expect(dialog.getByRole('button', {name:'Save profile', exact:true})).toBeDisabled();
  await dialog.getByRole('tab', {name:'Account', exact:true}).click();
  const current = dialog.getByLabel(/^Current password/);
  const next = dialog.getByLabel(/^New password/);
  const confirm = dialog.getByLabel(/^Confirm new password/);
  const changedPassword = 'Synthetic-rotated-browser-password-456';
  await current.fill('An-incorrect-current-password');
  await next.fill(changedPassword);
  await confirm.fill(changedPassword);
  await dialog.getByRole('button', {name:'Show new password', exact:true}).click();
  await expect(next).toHaveAttribute('type', 'text');
  await dialog.getByRole('button', {name:'Hide new password', exact:true}).click();
  await expect(next).toHaveAttribute('type', 'password');
  await dialog.getByRole('button', {name:'Change password', exact:true}).click();
  await expect(current).toHaveAttribute('aria-invalid', 'true');
  await expect(current).toBeFocused();
  await current.fill(password);
  await dialog.getByRole('button', {name:'Change password', exact:true}).click();
  await expect(dialog.getByRole('status')).toContainText('Password changed. Other signed-in sessions were ended.');
  await expect(current).toHaveValue('');
  await expect(next).toHaveValue('');
  await dialog.getByRole('button', {name:'Sign out', exact:true}).click();
  await expect(dialog.getByText('Sign out of Noise?', {exact:true})).toBeVisible();
  await dialog.getByRole('button', {name:'Stay signed in', exact:true}).click();
  await expect(dialog.getByText('Sign out of Noise?', {exact:true})).toBeHidden();
  await dialog.getByRole('button', {name:'Sign out', exact:true}).click();
  await dialog.locator('.dirty-confirm').getByRole('button', {name:'Sign out', exact:true}).click();
  await expect(page).toHaveURL(/\/login$/);
  const signIn = page.getByRole('form', {name:'Sign in', exact:true});
  await signIn.getByLabel(/^Username/).fill(account.username);
  await signIn.getByLabel(/^Password/).fill(changedPassword);
  await signIn.getByRole('button', {name:'Sign in', exact:true}).click();
  await expect(page.locator('#message-input')).toBeEnabled();
  await page.getByRole('button', {name: /Settings — profile and account/}).click();
  await expect(page.getByRole('dialog').getByLabel('Display name')).toHaveValue('Capstone account reviewer');
  await expect(page.getByRole('dialog').getByLabel('Email (optional)', {exact:true})).toHaveValue('synthetic-reviewer@example.test');
  await expect(page.getByRole('dialog').getByRole('button', {name:'Cobalt avatar color', exact:true})).toHaveAttribute('aria-pressed', 'true');
});
