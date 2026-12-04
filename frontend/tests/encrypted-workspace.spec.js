import {test, expect} from '@playwright/test';
import fs from 'node:fs/promises';
import {mutate, openWorkspace, password, register, unique} from './helpers.js';

async function createProtected(page) {
  await openWorkspace(page);
  await page.getByRole('button', {name: 'Create a room', exact: true}).click();
  const name = unique('Prism_private');
  await page.getByLabel('Room name').fill(name);
  const response = page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/rooms');
  await page.getByRole('button', {name: 'Create room', exact: true}).click();
  const {room} = await (await response).json();
  expect(room.encryption_mode).toBe('browser-aesgcm-v1');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.room-privacy-strip')).toContainText('End-to-end encrypted');
  await expect(page.locator('#message-input')).toBeEnabled();
  return room;
}
async function send(page, room, content) {
  await page.locator('#message-input').fill(content);
  const response = page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/rooms/${room.id}/messages`);
  await page.getByRole('button', {name:'Send message'}).click();
  const result = await response, message = (await result.json()).message;
  expect(result.status()).toBe(201);
  expect(message.content).toBe('');
  expect(message.e2ee.alg).toBe('A256GCM');
  expect(JSON.stringify(result.request().postDataJSON())).not.toContain(content);
  await expect(page.locator('#message-' + message.id).locator('.markdown')).toHaveText(content);
  return message;
}
async function action(page, row, label) {
  await row.hover(); await row.getByRole('button',{name:'Message actions',exact:true}).click();
  await page.getByRole('menuitem',{name:label,exact:true}).click();
}

test('two browsers exchange encrypted messages, edits, reactions, files and local-only search/exports through a QR invite', async ({page, browser}) => {
  const errors=[]; page.on('pageerror', error=>errors.push(error.message));
  await register(page,'prismowner');
  const room=await createProtected(page), originalText=unique('Confidential_idea_🔬');
  const original=await send(page,room,originalText), row=page.locator('#message-'+original.id);
  await page.context().grantPermissions(['clipboard-read','clipboard-write']);
  await action(page,row,'Copy message text');
  expect(await page.evaluate(()=>navigator.clipboard.readText())).toBe(originalText);
  await page.getByRole('button',{name:'Invite to room'}).click();
  const link=await page.getByLabel('Invitation link').inputValue();
  expect(link).toContain('#key=');
  await expect(page.getByRole('dialog').getByRole('img',{name:/QR code/})).toBeVisible();
  const qrDownload=page.waitForEvent('download');
  await page.getByRole('link',{name:'Save QR image'}).click();
  const qrPath=await (await qrDownload).path();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const peerContext=await browser.newContext({baseURL:test.info().project.use.baseURL,reducedMotion:'reduce'});
  const peer=await peerContext.newPage();
  await register(peer,'prismpeer'); await openWorkspace(peer);
  await peer.getByRole('button',{name:'Scan invitation',exact:true}).click();
  await peer.getByLabel('Choose QR image').setInputFiles({name:'invitation.png',mimeType:'image/png',buffer:await fs.readFile(qrPath)});
  await expect(peer.getByRole('dialog')).toContainText('Room invitation ready');
  await peer.getByRole('button',{name:'Open room',exact:true}).click();
  await expect(peer).not.toHaveURL(/#key=/);
  await peer.getByRole('button',{name:'Join room',exact:true}).click();
  await expect(peer.getByRole('dialog')).toHaveCount(0);
  await expect(peer.locator('#message-input')).toBeEnabled();
  await expect(peer.locator('#message-'+original.id)).toContainText(originalText);
  await send(peer,room,unique('A_reply_from_the_second_browser'));
  await action(page,row,'Reply');
  const reply=await send(page,room,unique('Encrypted_reply'));
  await expect(page.locator('#message-'+reply.id).locator('.reply-quote')).toContainText(originalText);
  await action(page,row,'Add reaction');
  await page.getByRole('menuitem',{name:'React 🎉',exact:true}).click();
  await expect(row.getByRole('button',{name:'🎉 1 reactions, remove your reaction',exact:true})).toBeVisible();
  const rawReaction=await (await page.request.get('/api/messages/'+original.id)).json();
  expect(rawReaction.message.reactions).toEqual({});
  expect(rawReaction.message.encrypted_reactions).toHaveLength(1);
  expect(JSON.stringify(rawReaction.message)).not.toContain('🎉');
  await action(page,row,'Edit message');
  const edited=unique('Refined_confidential_idea');
  await page.getByLabel('Message',{exact:true}).fill(edited);
  await page.getByRole('button',{name:'Save changes',exact:true}).click();
  await expect(row.locator('.markdown')).toHaveText(edited);
  await action(page,row,'Edit history');
  await expect(page.locator('.edit-history')).toContainText(originalText);
  await expect(page.locator('.edit-history')).toContainText(edited);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await action(page,row,'Save message');
  await expect(row.locator('.message-meta')).toContainText('edited');
  const fileText=unique('Private_file_bytes'), filename=unique('private_notes')+'.txt';
  const fileResponse=page.waitForResponse(r=>r.request().method()==='POST' && /^\/api\/uploads\/[^/]+\/complete$/.test(new URL(r.url()).pathname));
  await page.getByLabel('Choose an attachment').setInputFiles({name:filename,mimeType:'text/plain',buffer:Buffer.from(fileText)});
  const fileMessage=(await (await fileResponse).json()).message;
  expect(fileMessage.file_info.filename).toBe('payload.bin');
  expect(JSON.stringify(fileMessage)).not.toContain(filename);
  const fileRow=page.locator('#message-'+fileMessage.id);
  await expect(fileRow).toContainText(filename);
  const rawBytes=await (await page.request.get(fileMessage.file_info.url)).body();
  expect(rawBytes.includes(Buffer.from(fileText))).toBe(false);
  const downloaded=page.waitForEvent('download');
  await fileRow.getByRole('link',{name:'Download '+filename,exact:true}).click();
  expect(await fs.readFile(await (await downloaded).path(),'utf8')).toBe(fileText);
  let phraseSent=false;
  page.on('request',request=>{if(request.url().includes(edited)) phraseSent=true;});
  await page.getByRole('button',{name:'Search messages',exact:true}).click();
  await page.getByRole('searchbox',{name:'Search messages',exact:true}).fill(edited);
  await expect(page.locator('.search-results')).toContainText(edited);
  expect(phraseSent).toBe(false);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button',{name:'Export room',exact:true}).click();
  await page.getByRole('radio',{name:/JSON/}).check();
  const exportDownload=page.waitForEvent('download');
  await page.getByRole('button',{name:'Download export',exact:true}).click();
  const exported=JSON.parse(await fs.readFile(await (await exportDownload).path(),'utf8'));
  expect(exported.messages.find(item=>item.id===original.id).content).toBe(edited);
  expect(JSON.stringify(exported)).not.toContain(new URLSearchParams(new URL(link).hash.slice(1)).get('key'));
  expect(exported.messages.find(item=>item.id===fileMessage.id).file_info).not.toHaveProperty('key');
  await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button',{name:'Saved messages',exact:true}).click();
  await expect(page.locator('.saved-list')).toContainText(edited);
  await page.getByRole('button',{name:'Shared files',exact:true}).click();
  await expect(page.locator('.files-table')).toContainText(filename);
  const libraryDownload=page.waitForEvent('download');
  await page.locator('.files-table').getByRole('link',{name:'Download '+filename,exact:true}).click();
  expect(await fs.readFile(await (await libraryDownload).path(),'utf8')).toBe(fileText);
  expect(errors).toEqual([]);
  await peerContext.close();
});

test('encrypted rooms fail closed without a key, recover locally, reject altered ciphertext, and retry the exact packet after response loss', async ({page,browser})=>{
  const owner=await register(page,'keyowner'), room=await createProtected(page);
  await page.getByRole('button',{name:'Invite to room'}).click();
  const link=await page.getByLabel('Invitation link').inputValue();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const content=unique('Exact_encrypted_retry'), packets=[]; let accepted, retried=false;
  await page.route(`**/api/rooms/${room.id}/messages*`,async route=>{
    if(route.request().method()==='POST'){
      packets.push(route.request().postDataJSON());
      if(packets.length===1){const response=await route.fetch();accepted=(await response.json()).message;await route.abort('failed');}
      else {retried=true;await route.continue();}
    } else if(accepted&&!retried) await route.fulfill({json:{success:true,messages:[],has_more:false,next_cursor:null}});
    else await route.continue();
  });
  await page.locator('#message-input').fill(content); await page.getByRole('button',{name:'Send message'}).click();
  await expect(page.getByRole('button',{name:'Retry',exact:true})).toBeVisible();
  await page.reload();await page.getByRole('button',{name:'Retry',exact:true}).click();
  await expect(page.locator('#message-'+accepted.id)).toContainText(content);
  expect(packets).toHaveLength(2);expect(packets[1]).toEqual(packets[0]);
  const freshContext=await browser.newContext({baseURL:test.info().project.use.baseURL,reducedMotion:'reduce'}), fresh=await freshContext.newPage();
  await mutate(fresh.request,'/api/auth/login',{username:owner.username,password});
  await fresh.goto('/app?room='+room.id);
  await expect(fresh.locator('#message-input')).toBeDisabled();
  await expect(fresh.locator('.room-privacy-strip')).toContainText('key needed');
  await expect(fresh.locator('#message-'+accepted.id)).not.toContainText(content);
  await fresh.getByRole('button',{name:'Unlock room',exact:true}).click();
  await fresh.getByLabel('Full invitation link or room key').fill(link);
  await fresh.getByRole('button',{name:'Unlock on this device'}).click();
  await expect(fresh.locator('#message-input')).toBeEnabled();
  await expect(fresh.locator('#message-'+accepted.id)).toContainText(content);
  await fresh.route(`**/api/rooms/${room.id}/messages*`,async route=>{
    const response=await route.fetch(), data=await response.json();
    for(const message of data.messages||[]) if(message.e2ee) message.e2ee.ct=(message.e2ee.ct[0]==='A'?'B':'A')+message.e2ee.ct.slice(1);
    await route.fulfill({response,json:data});
  });
  await fresh.reload();
  await expect(fresh.locator('#message-'+accepted.id)).toContainText('unlock this room');
  await expect(fresh.locator('#message-'+accepted.id)).not.toContainText(content);
  await freshContext.close();
});

 test('an encrypted invitation survives anonymous signup without sending its key to the server',async({page,browser})=>{
  await register(page,'inviteowner'); const room=await createProtected(page), content=unique('Anonymous_invite_secret'); await send(page,room,content);
  await page.getByRole('button',{name:'Invite to room'}).click(); const link=await page.getByLabel('Invitation link').inputValue();
  const secret=new URLSearchParams(new URL(link).hash.slice(1)).get('key');
  const context=await browser.newContext({baseURL:test.info().project.use.baseURL,reducedMotion:'reduce'}), guest=await context.newPage();
  const leaked=[];guest.on('request',request=>{if(request.url().includes(secret)||(request.postData()||'').includes(secret))leaked.push(request.url());});
  await guest.goto(link);await expect(guest).toHaveURL(/\/login\?room=/);
  await guest.getByRole('form',{name:'Sign in',exact:true}).getByRole('link',{name:'Create an account',exact:true}).click();
  await guest.locator('input[name=username]').fill(unique('encrypted_guest'));await guest.locator('input[name=password]').fill(password);
  await guest.getByRole('button',{name:'Create account',exact:true}).click();await guest.getByRole('button',{name:'Join room',exact:true}).click();
  await expect(guest.locator('#message-'+(await (await page.request.get('/api/rooms/'+room.id+'/messages')).json()).messages[0].id)).toContainText(content);
  expect(leaked).toEqual([]);await context.close();
 });
