import {test, expect} from '@playwright/test';
import {createRoom, openWorkspace, register, sendMessage, unique} from './helpers.js';

async function sendThroughComposer(page, room, content) {
  await page.locator('#message-input').fill(content);
  const sent = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === `/api/rooms/${room}/messages`);
  await page.getByRole('button', {name: 'Send message'}).click();
  const response = await sent;
  expect(response.status()).toBe(201);
  const {message} = await response.json();
  await expect(page.locator('#message-' + message.id)).toBeVisible();
  return message;
}

async function action(page, row, name) {
  await row.hover();
  await row.getByRole('button', {name: 'Message actions', exact: true}).click();
  await page.getByRole('menuitem', {name, exact: true}).click();
}

test('message actions preserve reply focus, reactions, history, context and dialog focus', async ({page}) => {
  await register(page, 'actions');
  const room = await createRoom(page, unique('Actions_room'));
  await openWorkspace(page, room.id);
  const originalText = unique('Original_research_question');
  const original = await sendThroughComposer(page, room.id, originalText);
  const row = page.locator('#message-' + original.id);
  const trigger = row.getByRole('button', {name: 'Message actions', exact: true});

  await action(page, row, 'Reply');
  await expect(page.locator('.reply-composer')).toContainText(originalText);
  await expect(page.locator('#message-input')).toBeFocused();
  await page.getByRole('button', {name: 'Cancel reply', exact: true}).click();
  await expect(page.locator('.reply-composer')).toHaveCount(0);
  await action(page, row, 'Reply');
  await expect(page.locator('#message-input')).toBeFocused();
  const replyText = unique('A_contextual_reply');
  const reply = await sendThroughComposer(page, room.id, replyText);
  expect(reply.parent_id).toBe(original.id);
  const replyRow = page.locator('#message-' + reply.id);
  await expect(replyRow.locator('.reply-quote')).toContainText(originalText);
  await replyRow.locator('.reply-quote').click();
  await expect(row).toHaveClass(/highlight-message/);

  await action(page, row, 'Add reaction');
  // Radix labels menu content from its trigger, including after its items change.
  await expect(page.getByRole('menuitem', {name: 'Back to message actions', exact: true})).toBeVisible();
  await page.getByRole('menuitem', {name: 'Back to message actions', exact: true}).click();
  await page.getByRole('menuitem', {name: 'Add reaction', exact: true}).click();
  await page.getByRole('menuitem', {name: 'React 🎉', exact: true}).click();
  const reaction = row.getByRole('button', {name: '🎉 1 reactions, remove your reaction', exact: true});
  await expect(reaction).toBeVisible();
  await reaction.click();
  await expect(row.locator('.reactions button')).toHaveCount(0);

  await action(page, row, 'Edit message');
  const edited = unique('Refined_research_question');
  await page.getByRole('dialog').getByLabel('Message', {exact: true}).fill(edited);
  await page.getByRole('button', {name: 'Save changes', exact: true}).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(row.locator('.markdown')).toHaveText(edited);
  await expect(row.locator('.message-meta')).toContainText('edited');

  await action(page, row, 'Edit history');
  const history = page.getByRole('dialog', {name: 'How this message changed'});
  await expect(history.locator('.edit-history')).toContainText(originalText);
  await expect(history.locator('.edit-history')).toContainText(edited);
  await history.getByRole('button', {name: 'Close dialog'}).click();
  await expect(history).toHaveCount(0);
  await expect(trigger).toBeFocused();

  await action(page, row, 'Message details');
  const details = page.getByRole('dialog', {name: 'Message details'});
  await expect(details.locator('.details-list')).toContainText('relay acknowledgment verified');
  await expect(details.locator('.scope-note')).toContainText('server can read');
  await page.keyboard.press('Escape');
  await expect(details).toHaveCount(0);
  await expect(trigger).toBeFocused();

  await action(page, row, 'Delete message');
  await page.getByRole('button', {name: 'Keep message', exact: true}).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(row.locator('.markdown')).toHaveText(edited);
  await action(page, row, 'Delete message');
  await page.getByRole('dialog').getByRole('button', {name: 'Delete message', exact: true}).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(row).toContainText('This message was deleted.');
  await expect(replyRow.locator('.reply-quote')).toContainText('Message deleted');
  await expect(replyRow.locator('.markdown')).toHaveText(replyText);
});

test('malformed images and raw HTML stay inert while HTTPS media loads only after consent', async ({page}) => {
  const pageErrors = [];
  const dialogs = [];
  const mediaRequests = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  page.on('dialog', async dialog => {dialogs.push(dialog.type()); await dialog.dismiss();});
  await page.addInitScript(() => {window.__noiseInjected = false;});
  await page.route('https://media.example.test/**', async route => {
    mediaRequests.push(route.request().url());
    await route.fulfill({contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64')});
  });
  await register(page, 'markdown');
  const room = await createRoom(page, unique('Markdown_room'));
  const content = [
    'A safe Markdown boundary check.',
    '![Malformed image](https://[invalid)',
    '![Plain HTTP image](http://media.example.test/plain.png)',
    '![Blocked scheme](javascript:window.__noiseInjected=true)',
    '![HTTPS preview](https://media.example.test/preview.png)',
    '<script>window.__noiseInjected=true</script>',
    '<img src="https://media.example.test/injected.png" onerror="window.__noiseInjected=true">',
    '<a href="javascript:window.__noiseInjected=true">unsafe raw link</a>',
  ].join('\n\n');
  const message = await sendMessage(page, room.id, content);
  await openWorkspace(page, room.id);
  const row = page.locator('#message-' + message.id);
  await expect(row).toContainText('A safe Markdown boundary check.');
  await expect(row).toContainText('Malformed image');
  await expect(row).toContainText('Plain HTTP image (HTTPS link required)');
  await expect(row.locator('script, iframe, [onerror], a[href^="javascript:"]')).toHaveCount(0);
  await expect(row.locator('img')).toHaveCount(0);
  expect(mediaRequests).toEqual([]);
  expect(await page.evaluate(() => window.__noiseInjected)).toBe(false);
  const consent = row.getByRole('button', {name: /Show shared image.*media\.example\.test/});
  await expect(consent).toBeVisible();
  await consent.click();
  const preview = row.getByRole('img', {name: 'HTTPS preview'});
  await expect(preview).toBeVisible();
  await expect.poll(() => preview.evaluate(image => image.complete && image.naturalWidth > 0)).toBeTruthy();
  expect(mediaRequests).toEqual(['https://media.example.test/preview.png']);
  expect(pageErrors).toEqual([]);
  expect(dialogs).toEqual([]);
  expect(await page.evaluate(() => window.__noiseInjected)).toBe(false);
  await expect(page.locator('#message-input')).toBeEnabled();
});

test('a reaction on paginated older history updates immediately',async({page})=>{
  await register(page,'older');
  const room=await createRoom(page,'Older message reactions');
  const original=await sendMessage(page,room.id,'Original discussion to revisit');
  for(let index=0;index<51;index++) await sendMessage(page,room.id,`Later note ${index}`);
  await openWorkspace(page,room.id);
  await page.getByRole('button',{name:'Load earlier messages',exact:true}).click();
  const row=page.locator('#message-'+original.id);
  await row.getByRole('button',{name:'Message actions',exact:true}).click();
  await page.getByRole('menuitem',{name:'Add reaction',exact:true}).click();
  await page.getByRole('menuitem',{name:'React 🎉',exact:true}).click();
  await expect(row.getByRole('button',{name:/🎉 1 reactions, remove/})).toBeVisible();
});
