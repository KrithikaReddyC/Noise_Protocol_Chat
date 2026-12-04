import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import {test, expect} from '@playwright/test';
import {createRoom, mutate, openWorkspace, password, register, sendMessage, unique} from './helpers.js';

async function messageMenu(page, message, label) {
  const row = page.locator('#message-' + message.id);
  await row.getByRole('button', {name:'Message actions', exact:true}).click();
  await page.getByRole('menuitem', {name:label, exact:true}).click();
}

async function audit(page, testInfo, name) {
  await page.evaluate(() => document.fonts.ready);
  const dialog = page.getByRole('dialog');
  if (await dialog.count()) await expect(dialog).toHaveCSS('opacity', '1');
  const view = page.locator('.workspace-view');
  if (await view.count()) await expect(view).toHaveCSS('opacity', '1');
  const results = await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
  await testInfo.attach(name + '-axe.json', {body:JSON.stringify(results, null, 2), contentType:'application/json'});
  expect.soft(results.violations.map(({id,impact,nodes}) => ({id,impact,targets:nodes.map(node=>node.target)})), name).toEqual([]);
}

test('saved messages persist, stay private and return to the original historical context', async ({page,browser,baseURL,context}) => {
  await context.grantPermissions(['clipboard-read','clipboard-write']);
  await register(page, 'saved_audit');
  const room = await createRoom(page, unique('Saved_context'));
  const original = await sendMessage(page, room.id, 'A useful older decision to keep.');
  for (let i=0;i<52;i++) await sendMessage(page, room.id, `Later project discussion ${i}`);
  await openWorkspace(page, room.id);
  await page.getByRole('button', {name:'Load earlier messages',exact:true}).click();
  await messageMenu(page, original, 'Copy message link');
  const copied=new URL(await page.evaluate(()=>navigator.clipboard.readText()));
  expect(copied.searchParams.get('room')).toBe(room.id);
  expect(copied.searchParams.get('message')).toBe(original.id);
  await expect(page.locator('#message-'+original.id).getByRole('button',{name:'Message actions',exact:true})).toBeFocused();
  await messageMenu(page, original, 'Save message');
  await expect(page.locator('#message-'+original.id).getByLabel('Saved message', {exact:true})).toBeVisible();
  await expect(page.locator('#message-'+original.id).getByRole('button',{name:'Message actions',exact:true})).toBeFocused();
  await page.getByRole('button', {name:'Saved messages',exact:true}).click();
  await expect(page.locator('.saved-item')).toContainText(original.content);
  await page.reload();
  await expect(page.locator('.saved-item')).toContainText(original.content);
  const search = page.getByRole('searchbox', {name:'Search loaded saved messages',exact:true});
  await search.fill('no-matching-saved-thought');
  await expect(page.getByRole('heading', {name:'No matching saved message',exact:true})).toBeVisible();
  await search.fill('older decision');
  await expect(page.locator('.saved-item')).toHaveCount(1);

  const peerContext = await browser.newContext({baseURL,reducedMotion:'reduce'});
  try {
    const peer = await peerContext.newPage();
    await register(peer, 'saved_peer');
    await mutate(peer.request, `/api/rooms/${room.id}/join`, {invite_code:room.invite_code});
    await peer.goto(`/app?room=${room.id}&view=saved`);
    await expect(peer.getByRole('heading', {name:'Keep a thought for later',exact:true})).toBeVisible();
    const peerSaved = await (await peer.request.get('/api/saved')).json();
    expect(peerSaved.total).toBe(0);
    expect(peerSaved.messages).toEqual([]);
  } finally {await peerContext.close();}

  await page.getByRole('button', {name:'Open in conversation',exact:true}).click();
  await expect(page).toHaveURL(new RegExp('message='+original.id));
  await expect(page.locator('#message-'+original.id)).toBeVisible();
  await expect(page.getByRole('button', {name:/Back to latest/})).toBeVisible();
  await messageMenu(page, original, 'Remove from saved');
  await expect(page.locator('#message-'+original.id).getByLabel('Saved message', {exact:true})).toBeHidden();
  await expect(page.locator('#message-'+original.id).getByRole('button',{name:'Message actions',exact:true})).toBeFocused();
  await messageMenu(page, original, 'Save message');
  await page.getByRole('button', {name:'Saved messages',exact:true}).click();
  await expect(page.locator('.saved-item')).toContainText(original.content);
  await page.getByRole('button', {name:'Remove saved message',exact:true}).click();
  await expect(page.getByRole('heading', {name:'Keep a thought for later',exact:true})).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', {name:'Keep a thought for later',exact:true})).toBeVisible();
  expect((await (await page.request.get('/api/saved')).json()).total).toBe(0);
});

test('command menu filters and navigates by keyboard without replacing message search', async ({page}) => {
  await register(page, 'command_audit');
  const prefix = unique('Protocol_review');
  const first = await createRoom(page, prefix+' A');
  const second = await createRoom(page, prefix+' B');
  await openWorkspace(page);
  await page.locator('#message-input').fill('Keep this main-room draft.');
  await page.keyboard.press('Control+k');
  let dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', {name:'Go anywhere',exact:true})).toBeVisible();
  const command = dialog.getByRole('combobox', {name:'Workspace commands',exact:true});
  await expect(command).toBeFocused();
  await command.fill('nothing-could-match-this-action');
  await expect(dialog.getByText('No matching room or action. Try “files” or a room name.', {exact:true})).toBeVisible();
  await command.fill(prefix);
  const optionA = dialog.getByRole('option').filter({hasText:first.name});
  const optionB = dialog.getByRole('option').filter({hasText:second.name});
  await expect(optionA).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowDown');
  await expect(optionB).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('textbox', {name:`Message ${second.name}`,exact:true})).toBeEnabled();
  await page.keyboard.press('Control+Shift+k');
  dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', {name:'Find the thread',exact:true})).toBeVisible();
  await expect(dialog.getByRole('searchbox', {name:'Search messages',exact:true})).toBeVisible();
  await expect(dialog.getByRole('combobox', {name:'Workspace commands',exact:true})).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await page.getByRole('button', {name:'Open command menu',exact:true}).click();
  await page.getByRole('combobox', {name:'Workspace commands',exact:true}).fill('Main Room');
  await page.keyboard.press('Enter');
  await expect(page.locator('#message-input')).toHaveValue('Keep this main-room draft.');
});

test('room export downloads complete Markdown and versioned JSON beyond the loaded history', async ({page},testInfo) => {
  await register(page, 'export_audit');
  const room = await createRoom(page, 'Portable / Project: '+unique('review'));
  const history = [];
  for (let i=0;i<105;i++) history.push(await sendMessage(page, room.id, `Transcript note ${String(i).padStart(3,'0')}`));
  await mutate(page.request, `/api/messages/${history[0].id}`, {content:'The edited first decision.'}, 'PATCH');
  const deleted = await sendMessage(page, room.id, 'DELETED_PRIVATE_CONTENT_MUST_NOT_EXPORT');
  await mutate(page.request, `/api/messages/${deleted.id}`, {}, 'DELETE');
  await mutate(page.request, `/api/rooms/${room.id}/messages`, {content:'Reply with context.', parent_id:history[1].id,client_id:unique('export_reply')});
  const bytes = Buffer.from('Portable attachment bytes stay separate.');
  const session = await (await page.request.get('/api/session')).json();
  const upload = await page.request.post(`/api/rooms/${room.id}/files`, {
    headers:{'X-CSRF-Token':session.csrf_token},
    multipart:{file:{name:'portable-notes.txt',mimeType:'text/plain',buffer:bytes}},
  });
  expect(upload.ok(), await upload.text()).toBeTruthy();
  await openWorkspace(page, room.id);
  expect(await page.locator('.message-row').count()).toBeLessThan(108);
  await page.getByRole('button', {name:'Export room',exact:true}).click();
  const dialog = page.getByRole('dialog');
  const markdown = dialog.getByRole('radio', {name:/^Markdown/});
  const json = dialog.getByRole('radio', {name:/^JSON/});
  await expect(dialog.getByRole('radio')).toHaveCount(2);
  await expect(markdown).toBeChecked();
  await expect(dialog).toContainText('File bytes are separate');
  for (const format of ['markdown','json']) {
    if (format==='json') {
      await markdown.focus();
      await page.keyboard.press('ArrowRight');
      await expect(json).toBeChecked();
    }
    const responseEvent = page.waitForResponse(response=>response.url().includes(`/api/rooms/${room.id}/export?format=${format}`));
    const downloadEvent = page.waitForEvent('download');
    await dialog.getByRole('button', {name:'Download export',exact:true}).click();
    const response = await responseEvent;
    expect(response.status()).toBe(200);
    expect(response.headers()['cache-control']).toContain('no-store');
    expect(response.headers()['x-export-message-count']).toBe('108');
    const download = await downloadEvent;
    const extension = format==='json'?'json':'md';
    expect(download.suggestedFilename()).toMatch(new RegExp('\\.'+extension+'$'));
    expect(download.suggestedFilename()).not.toMatch(/[\\/]/);
    const target = testInfo.outputPath('complete-room.'+extension);
    await download.saveAs(target);
    const content = await readFile(target,'utf8');
    expect(content).not.toContain('DELETED_PRIVATE_CONTENT_MUST_NOT_EXPORT');
    expect(content).not.toContain('Transcript note 000');
    expect(content).not.toContain(room.invite_code);
    expect(content).not.toContain(password);
    expect(content).not.toContain(bytes.toString());
    expect(content).toContain('The edited first decision.');
    expect(content).toContain('Transcript note 104');
    expect(content).toContain('portable-notes.txt');
    if (format==='json') {
      const data=JSON.parse(content);
      expect(data.schema).toBe('noise-room-export');
      expect(data.version).toBe(1);
      expect(data.message_count).toBe(108);
      expect(data.messages).toHaveLength(108);
      expect(data.messages[0].id).toBe(history[0].id);
      expect(data.messages.at(-1).file_info.sha256).toBe(createHash('sha256').update(bytes).digest('hex'));
      expect(data.messages.at(-1).file_info.size).toBe(bytes.length);
      expect(data.messages.at(-1).file_info.download_url).toMatch(/^\/api\/files\//);
      expect(data.messages.find(item=>item.id===deleted.id).content).toBe('[Message deleted]');
      expect(data.messages.find(item=>item.content==='Reply with context.').parent_id).toBe(history[1].id);
      for (const key of ['invite_code','csrf_token','password_hash','auth_version','encryption_key','encryption_metadata','edit_history']) expect(content).not.toContain('"'+key+'"');
      expect(data.room.id).toBe(room.id);
      expect(data.scope).toContain('Plaintext snapshot');
    } else {
      expect(content).toContain('Messages: 108');
      expect(content).toContain('Reply to: `'+history[1].id+'`');
      expect(content).toContain('SHA-256:');
    }
    await expect(dialog.getByRole('status')).toContainText('Download prepared.');
  }
});

test('phone layout exposes Saved, room export and a command-menu control', async ({page}) => {
  await page.setViewportSize({width:375,height:812});
  await register(page, 'mobile_tools');
  const room=await createRoom(page, unique('Phone_room'));
  const message=await sendMessage(page, room.id, 'Keep this decision on another screen.');
  await openWorkspace(page, room.id);
  await messageMenu(page,message,'Save message');
  const saved=page.getByRole('button',{name:'Saved messages',exact:true});
  await expect(saved).toBeVisible();
  await saved.click();
  await expect(page.locator('.saved-item')).toContainText(message.content);
  await page.getByRole('button',{name:'Open in conversation',exact:true}).click();
  const exportButton=page.getByRole('button',{name:'Export room',exact:true});
  await expect(exportButton).toBeVisible();
  const rect=await exportButton.boundingBox();
  expect(rect.x).toBeGreaterThanOrEqual(0);
  expect(rect.x+rect.width).toBeLessThanOrEqual(375);
  expect(rect.width).toBeGreaterThanOrEqual(44);
  expect(rect.height).toBeGreaterThanOrEqual(44);
  await exportButton.click();
  await expect(page.getByRole('dialog').getByRole('radio',{name:/^JSON/})).toBeVisible();
  await page.getByRole('button',{name:'Close dialog',exact:true}).click();
  await page.getByRole('button',{name:'Back to rooms',exact:true}).click();
  const commands=page.getByRole('button',{name:'Open command menu',exact:true});
  await expect(commands).toBeVisible();
  await commands.click();
  await page.getByRole('combobox',{name:'Workspace commands',exact:true}).fill('Saved messages');
  await page.getByRole('option',{name:'Saved messages',exact:true}).click();
  await expect(page.locator('.saved-item')).toContainText(message.content);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

for (const theme of ['light','dark']) {
  test(`${theme} command menu, saved collection and export dialog pass automated accessibility checks`, async ({page},testInfo) => {
    await page.addInitScript(theme=>localStorage.setItem('noise_theme',theme),theme);
    await register(page,'tools_axe');
    const room=await createRoom(page,unique('Accessible_tools'));
    const message=await sendMessage(page,room.id,'A useful saved message for the next review.');
    await mutate(page.request,`/api/messages/${message.id}/saved`,{},'PUT');
    await openWorkspace(page,room.id);
    await page.getByRole('button',{name:'Open command menu',exact:true}).click();
    await expect(page.getByRole('combobox',{name:'Workspace commands',exact:true})).toBeFocused();
    await audit(page,testInfo,theme+'-command-menu');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
    await page.getByRole('button',{name:'Saved messages',exact:true}).click();
    await expect(page.locator('.saved-item')).toContainText(message.content);
    await audit(page,testInfo,theme+'-saved-collection');
    await page.getByRole('button',{name:'Open in conversation',exact:true}).click();
    await page.getByRole('button',{name:'Export room',exact:true}).click();
    await expect(page.getByRole('dialog').getByRole('radio',{name:/^Markdown/})).toBeChecked();
    await audit(page,testInfo,theme+'-export-dialog');
  });
}
