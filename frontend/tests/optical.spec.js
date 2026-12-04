import {test,expect} from '@playwright/test';
import {openWorkspace,register} from './helpers.js';

test.describe('optical interaction and preferences',()=>{
  test.use({reducedMotion:'no-preference'});
  test('pointer depth responds on capable devices and resets immediately for reduced motion',async({page})=>{
    await page.addInitScript(()=>Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>8}));
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-theme','light');
    const stage=page.locator('.hero-optical-stage'),plane=stage.locator('.optical-plane');
    await expect(stage).toHaveAttribute('data-depth-enabled','true');
    const bounds=await stage.boundingBox();
    await page.mouse.move(bounds.x+bounds.width*.7,bounds.y+bounds.height*.25);
    const rotation=()=>plane.evaluate(el=>{const raw=getComputedStyle(el).transform;if(raw==='none')return 0;const matrix=new DOMMatrix(raw);return Math.abs(matrix.m13)+Math.abs(matrix.m23);});
    await expect.poll(rotation).toBeGreaterThan(.005);
    await page.emulateMedia({reducedMotion:'reduce'});
    await expect(stage).toHaveAttribute('data-depth-enabled','false');
    await expect.poll(rotation).toBe(0);
    await page.getByRole('button',{name:'Switch to dark theme',exact:true}).click();
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
  });
  test('focus mode preserves draft, keeps dialog Escape scoped, and reduced glass survives reload',async({page})=>{
    await register(page,'optical');await openWorkspace(page);
    const input=page.locator('#message-input');await input.fill('Presentation draft stays safe.');
    await page.getByRole('button',{name:'Enter focus mode',exact:true}).click();
    await expect(page.locator('.workspace')).toHaveClass(/focus-mode/);
    await expect(page.locator('.nav-rail')).toBeHidden();
    await expect(input).toHaveValue('Presentation draft stays safe.');
    await page.getByRole('button',{name:'About privacy',exact:true}).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    const exiting = page.waitForFunction(() => document.querySelector('.dialog[data-presence=exiting]'));
    await page.keyboard.press('Escape');
    await exiting;
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(page.locator('.workspace')).toHaveClass(/focus-mode/);
    await page.keyboard.press('Escape');
    await expect(page.locator('.workspace')).not.toHaveClass(/focus-mode/);
    await expect(page.locator('.nav-rail')).toBeVisible();
    await expect(input).toHaveValue('Presentation draft stays safe.');
    await page.getByRole('button',{name:/profile and account/i}).click();
    await page.getByRole('tab',{name:'Appearance',exact:true}).click();
    await page.getByRole('checkbox',{name:/Reduce visual effects/i}).check();
    await expect(page.locator('html')).toHaveAttribute('data-effects','reduced');
    await page.getByRole('button',{name:'Close dialog',exact:true}).click();
    await expect(page.locator('.composer')).toHaveCSS('backdrop-filter','none');
    await page.goto('/');
    await expect(page.locator('.hero-optical-stage')).toHaveAttribute('data-depth-enabled','false');
    await expect(page.locator('.product-preview')).toHaveCSS('backdrop-filter','none');
  });
});

test('touch devices keep a stable scene and a visible focus-mode exit',async({browser,baseURL})=>{
  const context=await browser.newContext({baseURL,viewport:{width:375,height:812},isMobile:true,hasTouch:true,reducedMotion:'no-preference'});
  try{
    const page=await context.newPage();await page.goto('/');
    await expect(page.locator('.hero-optical-stage')).toHaveAttribute('data-depth-enabled','false');
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await register(page,'touch');await openWorkspace(page);await page.getByRole('button',{name:/^Main Room/}).click();
    await page.getByRole('button',{name:'Enter focus mode',exact:true}).click();
    await expect(page.locator('#message-input')).toBeVisible();
    const exit=page.getByRole('button',{name:'Exit focus mode',exact:true});await expect(exit).toBeVisible();
    const rect=await exit.boundingBox();expect(rect.x).toBeGreaterThanOrEqual(0);expect(rect.x+rect.width).toBeLessThanOrEqual(375);
    await exit.click();await expect(page.locator('.nav-rail')).toBeVisible();
  }finally{await context.close();}
});
