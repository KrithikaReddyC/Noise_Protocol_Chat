import {test, expect} from '@playwright/test';
import {createRoom, mutate, openWorkspace, password, register, sendMessage, unique} from './helpers.js';

test('room drafts survive switches, reload, and a cancelled room dialog', async ({page}) => {
  await register(page, 'draft');
  const other = await createRoom(page, unique('Draft_room'));
  await openWorkspace(page);
  const composer = page.locator('#message-input');
  await composer.fill('A draft for the main room\nwith a second line');
  await page.getByRole('button', {name: new RegExp(other.name)}).click();
  await expect(composer).toHaveValue('');
  await composer.fill('A different draft for the second room');
  await page.getByRole('button', {name: /^Main Room/}).click();
  await expect(composer).toHaveValue('A draft for the main room\nwith a second line');
  await page.getByRole('button', {name: 'Create a room', exact: true}).click();
  await page.getByLabel('Room name').fill('Unfinished research room');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toContainText('Keep your room draft?');
  await page.getByRole('button', {name: 'Keep editing'}).click();
  await expect(page.getByLabel('Room name')).toHaveValue('Unfinished research room');
  await page.keyboard.press('Escape');
  await page.getByRole('button', {name: 'Discard draft'}).click();
  await page.reload();
  await expect(composer).toHaveValue('A draft for the main room\nwith a second line');
  await page.getByRole('button', {name: new RegExp(other.name)}).click();
  await expect(composer).toHaveValue('A different draft for the second room');
});

test('a lost send response can be retried after reload without duplicate delivery', async ({page}) => {
  await register(page, 'retry');
  const room = await createRoom(page, unique('Retry_room'));
  await openWorkspace(page, room.id);
  const payloads = [];
  let acceptedMessage;
  let retryStarted = false;
  await page.route(`**/api/rooms/${room.id}/messages*`, async route => {
    if (route.request().method() === 'POST') {
      payloads.push(route.request().postDataJSON());
      if (payloads.length === 1) {
        const response = await route.fetch();
        expect(response.status()).toBe(201);
        acceptedMessage = (await response.json()).message;
        await route.abort('failed');
      } else {retryStarted = true; await route.continue();}
    } else if (acceptedMessage && !retryStarted) {
      // Emulate a stale history replica so polling cannot hide the uncertain send.
      await route.fulfill({json: {success: true, messages: [], has_more: false, next_cursor: null}});
    } else await route.continue();
  });
  const content = unique('One_delivery');
  await page.locator('#message-input').fill(content);
  await page.getByRole('button', {name: 'Send message'}).click();
  await expect(page.getByRole('button', {name: 'Retry', exact: true})).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', {name: 'Retry', exact: true})).toBeVisible();
  await page.getByRole('button', {name: 'Retry', exact: true}).click();
  await expect(page.locator(`#message-${acceptedMessage.id}`)).toContainText(content);
  await expect(page.getByRole('button', {name: 'Retry', exact: true})).toHaveCount(0);
  expect(payloads).toHaveLength(2);
  expect(payloads[1].client_id).toBe(payloads[0].client_id);
  const history = await (await page.request.get(`/api/rooms/${room.id}/messages`)).json();
  expect(history.messages.filter(item => item.content === content)).toHaveLength(1);
});

test('search opens an older result outside the latest message window', async ({page}) => {
  await register(page, 'history');
  const room = await createRoom(page, unique('History_room'));
  const needle = unique('Find_this_older_idea');
  const first = await sendMessage(page, room.id, needle);
  for (let index = 0; index < 60; index += 1) await sendMessage(page, room.id, `Later discussion item ${index}`);
  await openWorkspace(page, room.id);
  await expect(page.locator(`#message-${first.id}`)).toHaveCount(0);
  await page.getByRole('button', {name: 'Search messages', exact: true}).click();
  await page.getByRole('searchbox', {name: 'Search messages'}).fill(needle);
  await page.getByRole('dialog').getByRole('button', {name: new RegExp(needle)}).click();
  await expect(page.locator(`#message-${first.id}`)).toBeVisible();
  await expect(page.locator(`#message-${first.id}`)).toContainText(needle);
  await expect(page.getByRole('button', {name: /Back to latest/i})).toBeVisible();
  await page.getByRole('button', {name: /Back to latest/i}).click();
  await expect(page.locator('#message-' + first.id)).toHaveCount(0);
  await expect(page.locator('.message-list').getByText('Later discussion item 59', {exact: true})).toBeVisible();
});

test('private invitation survives anonymous auth and grants only the invited room', async ({page, browser}) => {
  await register(page, 'owner');
  const room = await createRoom(page, unique('Private_room'));
  const secret = unique('Private_research_note');
  await sendMessage(page, room.id, secret);
  const guestContext = await browser.newContext({baseURL: test.info().project.use.baseURL, reducedMotion: 'reduce'});
  const guest = await guestContext.newPage();
  try {
    await guest.goto(`/app?room=${room.id}&invite=${encodeURIComponent(room.invite_code)}`);
    await expect(guest).toHaveURL(/\/login\?room=.*&invite=/);
    await expect(guest.getByText('Your room invitation will be kept', {exact: false})).toBeVisible();
    await guest.getByRole('form', {name: 'Sign in'}).getByRole('link', {name: 'Create an account', exact: true}).click();
    await guest.getByLabel('Username', {exact: false}).fill(unique('invitee'));
    await guest.getByLabel(/^Password/).fill(password);
    await guest.getByRole('button', {name: 'Create account', exact: true}).click();
    await expect(guest.getByRole('dialog')).toContainText('You’ve been invited to a room');
    expect((await guest.request.get(`/api/rooms/${room.id}/messages`)).status()).toBe(404);
    await guest.getByRole('button', {name: 'Join room', exact: true}).click();
    await expect(guest.getByRole('dialog')).toHaveCount(0);
    await expect(guest.locator('.message-list').getByText(secret, {exact: true})).toBeVisible();
    const visibleRooms = await (await guest.request.get('/api/rooms')).json();
    expect(visibleRooms.rooms.some(item => item.id === room.id && item.is_member)).toBeTruthy();
    await guest.getByRole('button', {name: 'Room members and details'}).click();
    await expect(guest.getByRole('dialog')).toContainText('People in this room');
  } finally {await guestContext.close();}
});

test('settings supports keyboard tabs, reduced motion, dirty guard and focus return', async ({page}) => {
  await register(page, 'settings');
  await openWorkspace(page);
  const trigger = page.getByRole('button', {name: /profile and (settings|account)/i});
  await trigger.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('Display name')).toBeEnabled();
  const original = await dialog.getByLabel('Display name').inputValue();
  await dialog.getByLabel('Display name').fill('A draft display name');
  await page.keyboard.press('Escape');
  await expect(dialog.getByText('Keep your changes?', {exact: true})).toBeVisible();
  await expect(dialog.getByRole('button', {name: 'Keep editing'})).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog.getByLabel('Display name')).toHaveValue('A draft display name');
  await dialog.getByRole('tab', {name: 'Profile', exact: true}).focus();
  await page.keyboard.press('ArrowRight');
  await expect(dialog.getByRole('tab', {name: 'Appearance', exact: true})).toHaveAttribute('aria-selected', 'true');
  await dialog.getByRole('button', {name: 'Dark', exact: true}).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await dialog.getByRole('checkbox', {name: /Reduce motion/}).check();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('noise_reduce_motion'))).toBe('1');
  await page.keyboard.press('Escape');
  await dialog.getByRole('button', {name: 'Discard changes'}).click();
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await trigger.press('Enter');
  await expect(page.getByRole('dialog').getByLabel('Display name')).toHaveValue(original);
});
