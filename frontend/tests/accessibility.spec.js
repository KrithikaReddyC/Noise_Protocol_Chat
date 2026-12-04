import AxeBuilder from '@axe-core/playwright';
import {test, expect} from '@playwright/test';
import {openWorkspace, register} from './helpers.js';

async function audit(page, testInfo, name) {
  await page.evaluate(() => document.fonts.ready);
  // Axe reads styles over multiple frames; begin only once the rendered palette settles.
  await expect.poll(() => page.evaluate(() => document.getAnimations().filter(animation => animation.playState === 'running' && animation.effect?.getTiming().iterations !== Infinity).length)).toBe(0);
  for(const selector of ['.hero-copy','.hero-preview','.auth-editorial','.auth-form-wrap']){
    const entering=page.locator(selector);if(await entering.count())await expect(entering).toHaveCSS('opacity','1');
  }
  const dialog = page.getByRole('dialog');
  if (await dialog.count()) await expect(dialog).toHaveCSS('opacity', '1');
  const view = page.locator('.workspace-view');
  if (await view.count()) await expect(view).toHaveCSS('opacity','1');
  const results = await new AxeBuilder({page}).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  await testInfo.attach(name + '-axe.json', {body: JSON.stringify(results, null, 2), contentType: 'application/json'});
  expect.soft(results.violations.map(({id, impact, nodes}) => ({id, impact, targets: nodes.map(node => node.target)})), name).toEqual([]);
}

for (const viewport of [{name: 'desktop', width: 1440, height: 1000}, {name: 'mobile', width: 375, height: 812}]) {
  test(`${viewport.name} landing, auth, workspace and settings meet automated WCAG checks`, async ({page}, testInfo) => {
    await page.addInitScript(() => localStorage.setItem('noise_theme', 'light'));
    await page.setViewportSize(viewport);
    await page.goto('/');
    await expect(page.getByRole('heading', {level: 1})).toBeVisible();
    await audit(page, testInfo, viewport.name + '-landing');
    await page.goto('/signup');
    await expect(page.getByRole('form', {name: 'Create account'})).toBeVisible();
    await audit(page, testInfo, viewport.name + '-signup');
    await register(page, 'axe');
    await openWorkspace(page);
    if (viewport.name === 'mobile') await page.getByRole('button', {name: /^Main Room/}).click();
    await expect(page.locator('#message-input')).toBeVisible();
    await audit(page, testInfo, viewport.name + '-workspace');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
    await page.getByRole('button', {name: /profile and (settings|account)/i}).click();
    await expect(page.getByRole('dialog').getByLabel('Display name')).toBeEnabled();
    await audit(page, testInfo, viewport.name + '-settings');
    await page.getByRole('tab',{name:'Appearance',exact:true}).click();
    await page.getByRole('button',{name:'Dark',exact:true}).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
    await audit(page,testInfo,viewport.name+'-settings-dark');
    await page.getByRole('button',{name:'Close dialog',exact:true}).click();
    await expect(page.getByRole('dialog')).toBeHidden();
    await audit(page,testInfo,viewport.name+'-workspace-dark');
    await page.getByRole('button',{name:'Enter focus mode',exact:true}).click();
    await audit(page,testInfo,viewport.name+'-focus-dark');
    await page.getByRole('button',{name:'Exit focus mode',exact:true}).click();
  });
}
