import {test,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {openWorkspace,register,unique} from './helpers.js';

async function audit(page,info,name){
  await expect(page.getByRole('dialog')).toHaveCSS('opacity','1');
  const result=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
  await info.attach(name+'-axe.json',{body:JSON.stringify(result),contentType:'application/json'});
  expect(result.violations.map(({id,nodes})=>({id,targets:nodes.map(node=>node.target)}))).toEqual([]);
}
for(const theme of ['light','dark']) test(`QR sharing, scanning, keys and enlarged high-contrast settings are accessible in ${theme}`,async({page},info)=>{
  await page.addInitScript(theme=>localStorage.setItem('noise_theme',theme),theme);
  await register(page,'shareaxe');await openWorkspace(page);
  await page.getByRole('button',{name:'Share app',exact:true}).click();
  await expect(page.getByRole('dialog').getByRole('img',{name:/QR code/})).toBeVisible();await audit(page,info,theme+'-qr');
  await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button',{name:'Scan invitation',exact:true}).click();await audit(page,info,theme+'-scan');
  await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button',{name:'Create a room',exact:true}).click();
  await page.getByLabel('Room name').fill(unique('Accessible_private'));
  await page.getByRole('button',{name:'Create room',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button',{name:'Room key and recovery',exact:true}).click();await audit(page,info,theme+'-key');
  await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button',{name:/profile and (settings|account)/i}).click();await page.getByRole('tab',{name:'Appearance',exact:true}).click();
  await page.getByLabel('Reading size').selectOption('130');await page.getByRole('checkbox',{name:/^High contrast/}).check();
  await audit(page,info,theme+'-large-contrast');
  await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.reload();await expect(page.locator('html')).toHaveAttribute('data-reading-size','130');await expect(page.locator('html')).toHaveAttribute('data-contrast','high');
  await expect(page.locator('#message-input')).toHaveCSS('font-size','18.2px');
  await page.setViewportSize({width:375,height:812});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('scanner handles denied camera, rejects unsafe links and stops acquired tracks when closed',async({page})=>{
  await register(page,'scanner');await openWorkspace(page);
  await page.evaluate(()=>{navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException('Permission denied','NotAllowedError');};});
  await page.getByRole('button',{name:'Scan invitation',exact:true}).click();
  await page.getByRole('button',{name:'Start camera',exact:true}).click();
  await expect(page.getByRole('alert')).toContainText('camera could not be opened');
  for(const bad of ['javascript:alert(1)','https://untrusted.example/app?room=abc']){
    await page.getByLabel('Or paste a Noise link').fill(bad);await page.getByRole('button',{name:'Check link',exact:true}).click();
    await expect(page.getByRole('alert')).toContainText('Use a Noise');await expect(page.getByRole('button',{name:'Open room',exact:true})).toHaveCount(0);
  }
  await page.evaluate(()=>{navigator.mediaDevices.getUserMedia=async()=>{const canvas=document.createElement('canvas');canvas.width=320;canvas.height=240;canvas.getContext('2d').fillRect(0,0,320,240);window.__qrTestStream=canvas.captureStream(1);return window.__qrTestStream;};});
  await page.getByRole('button',{name:'Start camera',exact:true}).click();
  await expect(page.getByRole('button',{name:'Stop camera',exact:true})).toBeVisible();
  await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await page.evaluate(()=>window.__qrTestStream.getTracks().every(track=>track.readyState==='ended'))).toBe(true);
});
