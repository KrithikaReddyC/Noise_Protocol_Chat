import {test, expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import {mutate, openWorkspace, register, unique} from './helpers.js';

test.use({serviceWorkers:'block'});

async function protectedRoom(page) {
  await openWorkspace(page);
  await page.getByRole('button',{name:'Create a room',exact:true}).click();
  await page.getByLabel('Room name').fill(unique('Resume_room'));
  const created=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/rooms');
  await page.getByRole('button',{name:'Create room',exact:true}).click();
  const {room}=await (await created).json();
  expect(room.encryption_mode).toBe('browser-aesgcm-v1');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('#message-input')).toBeEnabled();
  return room;
}
async function transfers(page) {
  await page.getByRole('button',{name:'Workspace tools',exact:true}).click();
  await page.getByRole('button',{name:'Encrypted transfers',exact:true}).click();
  return page.getByRole('dialog');
}
async function localRecord(page) {
  return page.evaluate(()=>new Promise((resolve,reject)=>{
    const opened=indexedDB.open('noise-resumable-v1',1);
    opened.onerror=()=>reject(opened.error);
    opened.onsuccess=()=>{
      const request=opened.result.transaction('transfers').objectStore('transfers').getAll();
      request.onsuccess=()=>{resolve(request.result.map(({blob,...record})=>({...record,blob_size:blob.size})));opened.result.close();};
      request.onerror=()=>reject(request.error);
    };
  }));
}

test('interrupted encrypted upload resumes persisted original ciphertext after reload and completes once',async({page})=>{
  await register(page,'resume');
  const room=await protectedRoom(page), secret=unique('private_file_material'), filename=unique('private_filename')+'.txt';
  const plaintext=Buffer.from((secret+'\n').repeat(16000));
  const inits=[],chunks=[];
  let failed=false;
  await page.route('**/api/uploads/*/chunks/*',async route=>{
    const request=route.request(),part=Number(new URL(request.url()).pathname.split('/').at(-1));
    const payload=request.postDataBuffer();
    chunks.push({part,payload,sha256:request.headers()['x-chunk-sha256']});
    if(part===1&&!failed){failed=true;await route.abort('failed');return;}
    await route.continue();
  });
  page.on('request',request=>{if(request.method()==='POST'&&new URL(request.url()).pathname===`/api/rooms/${room.id}/uploads`)inits.push(request.postDataJSON());});
  await page.getByLabel('Choose an attachment').setInputFiles({name:filename,mimeType:'text/plain',buffer:plaintext});
  await expect.poll(()=>failed).toBe(true);
  const panel=await transfers(page);
  await expect(panel).toContainText(filename);
  await expect(panel.getByRole('button',{name:'Resume transfer',exact:true})).toBeEnabled();
  const before=(await localRecord(page))[0];
  expect(before.blob_size).toBe(plaintext.length+16);
  expect(inits).toHaveLength(1);
  expect(JSON.stringify(inits)).not.toContain(secret);
  expect(JSON.stringify(inits)).not.toContain(filename);
  const status=(await (await page.request.get('/api/uploads/'+before.upload_id)).json()).upload;
  expect(status.received).toEqual([0]);
  await page.reload();
  await expect(page.locator('#message-input')).toBeEnabled();
  expect((await localRecord(page))[0]).toEqual(before);
  const resumed=await transfers(page);
  const completed=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===`/api/uploads/${before.upload_id}/complete`);
  await resumed.getByRole('button',{name:'Resume transfer',exact:true}).click();
  const response=await completed;
  expect(response.status()).toBe(201);
  const message=(await response.json()).message;
  expect(message.client_id).toBe(before.client_id);
  expect(message.e2ee).toEqual(before.e2ee);
  expect(inits).toHaveLength(1);
  expect(chunks.filter(chunk=>chunk.part===0)).toHaveLength(1);
  expect(chunks.filter(chunk=>chunk.part===1)).toHaveLength(2);
  for(const chunk of chunks){expect(chunk.payload.includes(Buffer.from(secret))).toBe(false);expect(chunk.sha256).toMatch(/^[0-9a-f]{64}$/);}
  expect(chunks.filter(chunk=>chunk.part===1)[0].payload).toEqual(chunks.filter(chunk=>chunk.part===1)[1].payload);
  await expect.poll(()=>localRecord(page)).toEqual([]);
  await expect(resumed).toContainText('No saved transfers');
  const duplicate=await mutate(page.request,`/api/uploads/${before.upload_id}/complete`,{});
  expect(duplicate.duplicate).toBe(true);
  expect(duplicate.message.id).toBe(message.id);
  const messages=await (await page.request.get(`/api/rooms/${room.id}/messages`)).json();
  expect(messages.messages.filter(row=>row.client_id===before.client_id)).toHaveLength(1);
  await page.keyboard.press('Escape');
  const row=page.locator('#message-'+message.id);
  await expect(row).toContainText(filename);
  const downloaded=page.waitForEvent('download');
  await row.getByRole('link',{name:'Download '+filename,exact:true}).click();
  expect(await readFile(await (await downloaded).path())).toEqual(plaintext);
});

test('pause aborts an active chunk and cancel clears server and browser staging',async({page})=>{
  await register(page,'pause');
  await protectedRoom(page);
  let held;
  await page.route('**/api/uploads/*/chunks/1',route=>{held=route;});
  await page.getByLabel('Choose an attachment').setInputFiles({name:'pause-test.txt',mimeType:'text/plain',buffer:Buffer.alloc(600000,65)});
  await expect.poll(()=>Boolean(held)).toBe(true);
  const dialog=await transfers(page);
  const record=(await localRecord(page))[0];
  await dialog.getByRole('button',{name:'Pause transfer',exact:true}).click();
  await expect(dialog.getByRole('button',{name:'Resume transfer',exact:true})).toBeEnabled();
  await held.abort('aborted').catch(()=>{});
  await dialog.getByRole('button',{name:'Cancel transfer',exact:true}).click();
  await expect(dialog).toContainText('No saved transfers');
  expect(await localRecord(page)).toEqual([]);
  expect((await page.request.get('/api/uploads/'+record.upload_id)).status()).toBe(410);
});
