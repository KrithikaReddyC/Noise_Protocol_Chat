import {test,expect} from '@playwright/test';
import {createRoom,mutate,openWorkspace,password,register,sendMessage,unique} from './helpers.js';

test('phone room list keeps hidden conversations unread until the conversation is opened',async({page,browser,baseURL})=>{
  await page.setViewportSize({width:375,height:812});
  await register(page,'unread');await openWorkspace(page);await page.bringToFront();
  await expect(page.getByRole('heading',{name:/Rooms/})).toBeVisible();
  await expect(page.locator('#message-input')).toBeHidden();
  const peer=await browser.newContext({baseURL});
  try{
    await mutate(peer.request,'/api/auth/signup',{username:unique('unread_peer'),password});
    const reads=[];page.on('request',request=>{if(request.method()==='POST'&&/\/api\/rooms\/main\/read$/.test(request.url()))reads.push(request.url());});
    await mutate(peer.request,'/api/rooms/main/messages',{content:'A message for the hidden conversation.',client_id:unique('hidden')});
    const main=page.getByRole('button',{name:/^Main Room/});
    await expect(main).toContainText('A message for the hidden conversation.');
    await page.waitForResponse(response=>response.request().method()==='GET'&&/\/api\/rooms\/main\/messages\?/.test(response.url()));
    expect(reads).toEqual([]);
    let rooms=await(await page.request.get('/api/rooms')).json();expect(rooms.rooms.find(room=>room.id==='main').unread_count).toBe(1);
    const read=page.waitForResponse(response=>response.request().method()==='POST'&&/\/api\/rooms\/main\/read$/.test(response.url()));
    await main.click();await expect(page.locator('#message-input')).toBeVisible();await read;
    rooms=await(await page.request.get('/api/rooms')).json();expect(rooms.rooms.find(room=>room.id==='main').unread_count).toBe(0);
  }finally{await peer.close();}
});

test('late history response cannot replace the state of a room after switching away and back',async({page})=>{
  await register(page,'history_race');
  const roomA=await createRoom(page,unique('History_A')),roomB=await createRoom(page,unique('History_B'));
  const oldest=await sendMessage(page,roomA.id,'The oldest history entry.');
  for(let i=0;i<52;i++)await sendMessage(page,roomA.id,'Subsequent entry '+i);
  await openWorkspace(page,roomA.id);
  let unblock,held;const gate=new Promise(resolve=>{unblock=resolve;}),arrived=new Promise(resolve=>{held=resolve;});
  await page.route(`**/api/rooms/${roomA.id}/messages?*`,async route=>{
    if(!new URL(route.request().url()).searchParams.has('before'))return route.continue();
    const response=await route.fetch();held();await gate;await route.fulfill({response});
  });
  await page.getByRole('button',{name:'Load earlier messages',exact:true}).click();await arrived;
  await page.getByRole('button',{name:new RegExp('^'+roomB.name)}).click();
  await expect(page.getByRole('region',{name:roomB.name,exact:true})).toBeVisible();
  await page.getByRole('button',{name:new RegExp('^'+roomA.name)}).click();
  await expect(page.locator('.message-row')).toHaveCount(50);
  const response=page.waitForResponse(res=>res.url().includes(roomA.id+'/messages?')&&res.url().includes('before='));
  unblock();await response;
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  await expect(page.locator('.message-row')).toHaveCount(50);
  await expect(page.locator('#message-'+oldest.id)).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Load earlier messages',exact:true})).toBeEnabled();
});

test('file filters and lab destination survive navigation, and Escape closes the emoji picker first',async({page})=>{
  await register(page,'view_memory');await openWorkspace(page);
  await page.getByRole('button',{name:'Shared files',exact:true}).click();
  await page.getByRole('searchbox',{name:'Search shared files',exact:true}).fill('research');
  await page.getByLabel('Sort files',{exact:true}).selectOption('name');
  await page.getByRole('button',{name:'Transport diagnostics',exact:true}).click();
  await page.getByRole('tab',{name:'Performance',exact:true}).click();
  await page.getByRole('button',{name:'Shared files',exact:true}).click();
  await expect(page.getByRole('searchbox',{name:'Search shared files',exact:true})).toHaveValue('research');
  await expect(page.getByLabel('Sort files',{exact:true})).toHaveValue('name');
  await page.getByRole('button',{name:'Transport diagnostics',exact:true}).click();
  await expect(page.getByRole('tab',{name:'Performance',exact:true})).toHaveAttribute('aria-selected','true');
  await page.getByRole('button',{name:'Chats — conversations',exact:true}).click();
  await page.getByRole('button',{name:'Enter focus mode',exact:true}).click();
  await page.getByRole('button',{name:'Insert emoji',exact:true}).click();
  await expect(page.getByRole('group',{name:'Insert emoji',exact:true})).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('group',{name:'Insert emoji',exact:true})).toBeHidden();
  await expect(page.locator('.workspace')).toHaveClass(/focus-mode/);
  await expect(page.locator('#message-input')).toBeFocused();
});

test('landing transport-lab link keeps its destination through account creation',async({page})=>{
  await page.goto('/#security');
  await page.getByRole('link',{name:'Explore the transport lab',exact:true}).click();
  await expect(page).toHaveURL(/\/signup\?view=diagnostics/);
  await page.locator('input[name=username]').fill(unique('lab_entry'));
  await page.locator('input[name=password]').fill(password);
  await page.getByRole('button',{name:'Create account',exact:true}).click();
  await expect(page).toHaveURL(/\/app\?view=diagnostics/);
  await expect(page.getByRole('heading',{name:'Diagnostics',exact:true})).toBeVisible();
});
