import {test,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {register,openWorkspace} from './helpers.js';

test('installable shell provides public offline recovery without caching private responses',async({page,context},testInfo)=>{
  async function audit(name){const result=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();await testInfo.attach(name+'-axe.json',{body:JSON.stringify(result,null,2),contentType:'application/json'});expect(result.violations.map(({id,nodes})=>({id,targets:nodes.map(node=>node.target)}))).toEqual([]);}
  const manifestResponse=await page.request.get('/manifest.webmanifest');
  expect(manifestResponse.ok()).toBeTruthy();
  const manifest=await manifestResponse.json();
  expect(manifest.start_url).toBe('/app');expect(manifest.display).toBe('standalone');
  for(const icon of manifest.icons){const response=await page.request.get(icon.src);expect(response.ok(),icon.src).toBeTruthy();}
  const worker=await page.request.get('/service-worker.js');expect(worker.headers()['service-worker-allowed']).toBe('/');
  expect(worker.headers()['cache-control']).toBe('no-cache');
  await register(page,'portable');await openWorkspace(page);
  await page.evaluate(()=>navigator.serviceWorker.ready);
  await expect.poll(()=>page.evaluate(()=>Boolean(navigator.serviceWorker.controller))).toBe(true);
  await page.evaluate(async()=>{await fetch('/api/session');await fetch('/api/rooms');await fetch('/api/saved');});
  const cached=await page.evaluate(async()=>{const keys=await caches.keys();const entries=await Promise.all(keys.filter(key=>key.startsWith('noise-')).map(async key=>(await(await caches.open(key)).keys()).map(request=>new URL(request.url).pathname)));return entries.flat().sort();});
  expect(cached).toEqual(['/offline','/static/icons/icon-192.png','/static/icons/icon-512.png']);
  await page.keyboard.press('Control+k');await expect(page.getByRole('dialog',{name:'Go anywhere'})).toBeVisible();
  await page.getByRole('option',{name:'Install Noise'}).click();
  await expect(page.getByRole('dialog',{name:'A place on your device'})).toBeVisible();
  await expect(page.getByText('Offline recovery is ready.',{exact:true})).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCSS('opacity','1');await audit('install-guide');
  await page.getByRole('button',{name:'Close dialog',exact:true}).click();
  await context.setOffline(true);
  await page.goto('/app?view=saved');
  await expect(page.getByRole('heading',{name:'A little quiet. You’re offline.'})).toBeVisible();
  await expect(page.locator('body')).not.toContainText('Main Room');
  await audit('public-offline-page');
  const privateFetch=await page.evaluate(async()=>{try{await fetch('/api/session');return 'unexpected response';}catch{return 'network unavailable';}});
  expect(privateFetch).toBe('network unavailable');
  await context.setOffline(false);
  await page.getByRole('link',{name:'Try the workspace again'}).click();
  await expect(page.locator('#message-input')).toBeEnabled();
});
