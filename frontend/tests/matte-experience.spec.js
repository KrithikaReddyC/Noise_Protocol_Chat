import {test,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import fs from 'node:fs/promises';
import {createRoom,openWorkspace,register,sendMessage,unique} from './helpers.js';

async function settle(page){await page.evaluate(()=>document.fonts.ready);await expect.poll(()=>page.evaluate(()=>document.getAnimations().filter(animation=>animation.playState==='running'&&animation.effect?.getTiming().iterations!==Infinity).length)).toBe(0);}
async function audit(page,info,name){await settle(page);const result=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();await info.attach(name+'-axe.json',{body:JSON.stringify(result),contentType:'application/json'});expect(result.violations.map(({id,nodes})=>({id,targets:nodes.map(node=>node.target)}))).toEqual([]);}

test('landing sandbox supports a local conversation, keyboard tabs, saved messages, file download and reset',async({page})=>{
  const sends=[];page.on('request',request=>{if(request.method()==='POST')sends.push(request.url());});
  await page.goto('/');
  const sandbox=page.getByLabel('Interactive local workspace sandbox');
  await sandbox.getByLabel('Try a sandbox message').fill('A useful thought from the presentation.');
  await sandbox.getByRole('button',{name:'Send sandbox message'}).click();
  await expect(sandbox.locator('.sandbox-thread')).toContainText('A useful thought from the presentation.');
  await sandbox.getByRole('button',{name:'Save preview message from You',exact:true}).click();
  await sandbox.getByRole('tab',{name:/Saved/}).click();
  await expect(sandbox.getByRole('tabpanel')).toContainText('A useful thought from the presentation.');
  await sandbox.getByRole('button',{name:'Unsave preview message from You',exact:true}).click();
  await expect(sandbox.getByRole('tabpanel')).not.toContainText('A useful thought from the presentation.');
  await sandbox.getByRole('tab',{name:/Saved/}).focus();await page.keyboard.press('ArrowRight');
  await expect(sandbox.getByRole('tab',{name:'Files',exact:true})).toHaveAttribute('aria-selected','true');
  const download=page.waitForEvent('download');await sandbox.getByRole('button',{name:'Download sample notes'}).click();
  expect(await fs.readFile(await(await download).path(),'utf8')).toContain('Our next good conversation');
  await sandbox.getByRole('button',{name:'Reset workspace sandbox'}).click();
  await expect(sandbox.getByRole('tab',{name:'Conversation',exact:true})).toHaveAttribute('aria-selected','true');
  await expect(sandbox.locator('.sandbox-thread')).not.toContainText('A useful thought from the presentation.');
  expect(sends).toEqual([]);
});

test('local encryption experiment encrypts fresh packets, decrypts real text, rejects tampering and never transmits the text',async({page})=>{
  const phrase=unique('Only_in_this_tab'),leaks=[];
  page.on('request',request=>{if(request.url().includes(phrase)||(request.postData()||'').includes(phrase))leaks.push(request.url());});
  await page.goto('/#security');
  const demo=page.getByLabel('Local browser encryption demonstration');
  await demo.getByLabel('Something worth keeping private.').fill(phrase);
  await demo.getByRole('button',{name:'Encrypt this message',exact:true}).click();
  await expect(demo.locator('.cipher-window')).not.toContainText('will appear');
  const first=await demo.locator('.cipher-window code').innerText();expect(first).toMatch(/^[0-9a-f]+$/);expect(first).not.toContain(phrase);
  await demo.getByRole('button',{name:'Try to decrypt',exact:true}).click();await expect(demo.locator('.encryption-outcome')).toContainText(phrase);
  await demo.getByLabel('Alter one byte').check();await demo.getByRole('button',{name:'Try to decrypt',exact:true}).click();
  await expect(demo.locator('.encryption-outcome')).toContainText('Changed packet. Access refused.');await expect(demo.locator('.encryption-outcome')).not.toContainText(phrase);
  await demo.getByLabel('Alter one byte').uncheck();await demo.getByRole('button',{name:'Try to decrypt',exact:true}).click();await expect(demo.locator('.encryption-outcome')).toContainText(phrase);
  await demo.getByRole('button',{name:'Seal a fresh packet',exact:true}).click();await expect(demo.locator('.cipher-window code')).not.toHaveText(first);
  await demo.getByRole('button',{name:'Reset encryption experiment'}).click();await expect(demo.locator('.cipher-window')).toContainText('will appear');
  expect(leaks).toEqual([]);expect(await page.evaluate(phrase=>JSON.stringify({...localStorage,...sessionStorage}).includes(phrase),phrase)).toBe(false);
});

test('workspace guide persists a personal checklist, opens real actions and copy text preserves the message',async({page,context})=>{
  await context.grantPermissions(['clipboard-read','clipboard-write']);
  await register(page,'guide');const room=await createRoom(page,unique('Guide_room'));await openWorkspace(page,room.id);
  const message=await sendMessage(page,room.id,unique('Copy_this_thought'));
  await page.reload();await expect(page.locator('#message-input')).toBeEnabled();
  const row=page.locator('#message-'+message.id);await row.hover();await row.getByRole('button',{name:'Message actions',exact:true}).click();await page.getByRole('menuitem',{name:'Copy message text',exact:true}).click();
  expect(await page.evaluate(()=>navigator.clipboard.readText())).toBe(message.content);
  await page.getByRole('button',{name:/Explore Noise/,exact:false}).click();const guide=page.getByRole('dialog',{name:'A little guide to your space'});
  await guide.getByLabel('I’ve tried this step').check();await expect(guide).toContainText('1 of 28 explored');
  await page.keyboard.press('Escape');await expect(guide).toHaveCount(0);await page.reload();await expect(page.locator('#message-input')).toBeEnabled();
  await page.getByRole('button',{name:/Explore Noise/,exact:false}).click();await expect(guide).toContainText('1 of 28 explored');
  await guide.getByLabel('Choose a lesson').selectOption('people');await expect(guide).toContainText('First, open a new encrypted private room.');
  await guide.getByRole('button',{name:'Create a private room',exact:true}).click();await expect(page.getByRole('dialog')).toContainText('Make room for a conversation');
  await page.keyboard.press('Escape');await expect(guide).toBeVisible();await guide.getByLabel('Choose a lesson').selectOption('saved');await page.getByRole('button',{name:'Open Saved',exact:true}).click();await expect(page.getByRole('heading',{name:/Saved messages/})).toBeVisible();
  await page.keyboard.press('Control+k');await page.getByRole('option',{name:'Explore Noise — guided walkthrough',exact:true}).click();await page.getByRole('dialog').getByLabel('Choose a lesson').selectOption('navigation');await page.getByRole('button',{name:'Open the quick menu',exact:true}).click();await expect(page.getByRole('dialog',{name:'Go anywhere'})).toBeVisible();await page.keyboard.press('Escape');await expect(guide).toBeVisible();
});

for(const theme of ['light','dark'])test(`matte landing interactive states and workspace guide pass accessibility in ${theme}`,async({page},info)=>{
  await page.addInitScript(theme=>localStorage.setItem('noise_theme',theme),theme);await page.goto('/');
  const sandbox=page.getByLabel('Interactive local workspace sandbox');await sandbox.getByRole('tab',{name:/Saved/}).click();await audit(page,info,theme+'-sandbox-saved');
  await sandbox.getByRole('tab',{name:'Files',exact:true}).click();await audit(page,info,theme+'-sandbox-files');
  const demo=page.getByLabel('Local browser encryption demonstration');await demo.getByRole('button',{name:'Encrypt this message',exact:true}).click();await demo.getByLabel('Alter one byte').check();await demo.getByRole('button',{name:'Try to decrypt',exact:true}).click();await expect(demo.locator('.encryption-outcome')).toContainText('Access refused');await audit(page,info,theme+'-tamper');
  await register(page,'matteaxe');const room=await createRoom(page,unique('Matte_audit'));await openWorkspace(page,room.id);await sendMessage(page,room.id,'A readable matte surface.');await page.reload();await expect(page.locator('#message-input')).toBeEnabled();await page.getByRole('button',{name:/Explore Noise/}).click();await audit(page,info,theme+'-guide');
  await page.setViewportSize({width:375,height:812});
  await page.getByRole('dialog').getByLabel('Choose a lesson').selectOption('comfort');
  await expect(page.getByRole('dialog').getByLabel('Choose a lesson')).toHaveValue('comfort');await expect(page.getByRole('dialog').getByRole('button',{name:'Next step',exact:true})).toBeInViewport();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).toHaveCount(0);await page.goto('/');await expect(sandbox).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('copy-text dialog provides a keyboard fallback when clipboard access is unavailable',async({page})=>{
  await register(page,'copyfallback');const room=await createRoom(page,unique('Copy_fallback'));const message=await sendMessage(page,room.id,'A thought that can be selected with a keyboard.');await openWorkspace(page,room.id);
  await page.evaluate(()=>{navigator.clipboard.writeText=async()=>{throw new DOMException('Denied','NotAllowedError');};});
  const row=page.locator('#message-'+message.id);await row.hover();await row.getByRole('button',{name:'Message actions',exact:true}).click();await page.getByRole('menuitem',{name:'Copy message text',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Take this thought with you'});await expect(dialog.getByLabel('Message text')).toHaveValue(message.content);await expect(dialog.getByLabel('Message text')).toHaveAttribute('readonly','');
  await dialog.getByRole('button',{name:'Copy text',exact:true}).click();await expect(dialog.getByRole('alert')).toContainText('Select the text');await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0);
});
