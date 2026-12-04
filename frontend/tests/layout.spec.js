import {test, expect} from '@playwright/test';
import {openWorkspace, register} from './helpers.js';

test('short landscape keeps the composer visible and mobile skip navigation reaches the visible pane', async ({page}) => {
  await register(page, 'layout');
  await page.setViewportSize({width:812,height:375});
  await openWorkspace(page);
  await page.getByRole('button',{name:/^Main Room/}).click();
  await expect(page.locator('#message-input')).toBeVisible();
  await expect(page.locator('.room-sidebar')).toBeHidden();
  const visibleFrame = () => page.evaluate(() => {
    const composer=document.querySelector('.composer').getBoundingClientRect();
    const profile=document.querySelector('.rail-profile').getBoundingClientRect();
    return {composerBottom:composer.bottom,profileBottom:profile.bottom,height:innerHeight,overflow:document.documentElement.scrollWidth>innerWidth,mainLeft:document.querySelector('.workspace-main').getBoundingClientRect().left,navHeight:document.querySelector('.nav-rail').getBoundingClientRect().height};
  });
  let frame=await visibleFrame();
  expect(frame.composerBottom).toBeLessThanOrEqual(frame.height);
  expect(frame.profileBottom).toBeLessThanOrEqual(frame.height);
  expect(frame.overflow).toBe(false);
  expect(frame.mainLeft).toBe(0);
  expect(frame.navHeight).toBeLessThanOrEqual(64);
  await page.setViewportSize({width:1440,height:1000});
  await page.evaluate(() => {document.documentElement.style.fontSize='200%';});
  frame=await visibleFrame();
  expect(frame.composerBottom).toBeLessThanOrEqual(frame.height);
  expect(frame.overflow).toBe(false);
  await page.evaluate(() => {document.documentElement.style.fontSize='';});
  await page.setViewportSize({width:375,height:812});
  await page.getByRole('button',{name:'Chats — conversations'}).click();
  await page.locator('.skip-link').focus();
  await page.locator('.skip-link').press('Enter');
  await expect(page.locator('#main-content')).toBeFocused();
  await expect(page.locator('#main-content')).toHaveClass('room-sidebar');
  await page.getByRole('button',{name:/^Main Room/}).click();
  frame=await visibleFrame();
  expect(frame.composerBottom).toBeLessThanOrEqual(frame.height);
  expect(frame.overflow).toBe(false);
  await expect(page.locator('#main-content')).toHaveClass('workspace-main');
});
