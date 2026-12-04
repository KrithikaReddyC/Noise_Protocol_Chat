import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
test.use({ serviceWorkers: 'block' });
const cryptoSource = await readFile(new URL('../src/crypto.js', import.meta.url), 'utf8');
const boardSource = (
  await readFile(new URL('../src/DecisionsCrypto.js', import.meta.url), 'utf8')
).replace("'./crypto'", "'/static/build/board-test-crypto.js'");
async function modules(page) {
  await page.route('**/static/build/board-test-crypto.js', (r) =>
    r.fulfill({ contentType: 'text/javascript', body: cryptoSource }),
  );
  await page.route('**/static/build/board-test.js', (r) =>
    r.fulfill({ contentType: 'text/javascript', body: boardSource }),
  );
  await page.goto('/');
  await page.evaluate(async () => {
    window.c = await import('/static/build/board-test-crypto.js');
    window.b = await import('/static/build/board-test.js');
  });
}
test('board ciphertext opens in a second browser with the room key and authenticates revision and origin', async ({
  page,
  browser,
}) => {
  await modules(page);
  const record = await page.evaluate(async () => {
    const created = await window.c.createRoomKey();
    const room = { id: 'board-room', key_id: created.key_id };
    await window.c.storeRoomKey(1, room.id, created.secret);
    const id = crypto.randomUUID();
    const e2ee = await window.b.sealDecision(1, room, id, 'original', 1, {
      title: 'Private approval',
      assignee: '2',
      due: '2027-01-10',
      status: 'open',
    });
    return {
      room,
      secret: created.secret,
      row: { id, editor_id: 1, source_message_id: 'original', revision: 1, e2ee },
    };
  });
  expect(JSON.stringify(record.row)).not.toContain('Private approval');
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const other = await context.newPage();
  await modules(other);
  const result = await other.evaluate(async ({ room, secret, row }) => {
    await window.c.storeRoomKey(2, room.id, secret);
    const opened = await window.b.openDecision(2, room, row);
    const rejected = [];
    for (const bad of [
      { ...row, revision: 2 },
      { ...row, source_message_id: 'other' },
      { ...row, editor_id: 3 },
    ]) {
      try {
        await window.b.openDecision(2, room, bad);
        rejected.push(false);
      } catch {
        rejected.push(true);
      }
    }
    return { opened, rejected };
  }, record);
  expect(result.opened.title).toBe('Private approval');
  expect(result.rejected).toEqual([true, true, true]);
  await context.close();
});

// Exercise the production React reader/provider independently from route placement.
const { build } = await import('esbuild');
const fixture = (
  await build({
    stdin: {
      contents: `import React from 'react';import {createRoot} from 'react-dom/client';import {ReaderDialog} from './src/Reader';import {I18nProvider,LanguageSelect} from './src/i18n';const host=document.createElement('div');document.body.append(host);createRoot(host).render(<I18nProvider><LanguageSelect/><ReaderDialog messages={[{id:'one',content:'First private message'},{id:'two',content:'Second private message'}]} initialMessageId="one" onClose={()=>{}}/></I18nProvider>);`,
      resolveDir: new URL('..', import.meta.url).pathname,
      loader: 'jsx',
    },
    bundle: true,
    write: false,
    outdir: 'reader-fixture',
    format: 'esm',
    minify: true,
  })
).outputFiles.find((f) => !f.path.endsWith('.css')).text;
async function readerFixture(page) {
  await page.route('**/static/build/reader-fixture.js', (r) =>
    r.fulfill({ contentType: 'text/javascript', body: fixture }),
  );
  await page.goto('/');
  await page.evaluate(() => import('/static/build/reader-fixture.js'));
}
test('reader navigates by keyboard and only offers local device voices', async ({ page }) => {
  await page.addInitScript(() => {
    const local = { name: 'Local test', voiceURI: 'local', lang: 'en-US', localService: true },
      remote = { name: 'Remote test', voiceURI: 'remote', lang: 'en-US', localService: false };
    window.voiceCalls = [];
    Object.defineProperty(window, 'speechSynthesis', {
      value: {
        getVoices: () => [remote, local],
        addEventListener: () => {},
        removeEventListener: () => {},
        cancel: () => window.voiceCalls.push('cancel'),
        speak: (u) => window.voiceCalls.push(u.voice.voiceURI),
      },
    });
    window.SpeechSynthesisUtterance = class {
      constructor(text) {
        this.text = text;
      }
    };
  });
  await readerFixture(page);
  const article = page.getByRole('article', { name: 'Message', exact: true });
  await expect(article).toHaveText('First private message');
  await article.focus();
  await page.keyboard.press('ArrowRight');
  await expect(article).toHaveText('Second private message');
  await expect(page.getByRole('option', { name: 'Remote test (en-US)', exact: true })).toHaveCount(
    0,
  );
  await page.getByRole('button', { name: 'Read aloud', exact: true }).click();
  expect(await page.evaluate(() => window.voiceCalls.filter((v) => v !== 'cancel'))).toEqual([
    'local',
  ]);
  await page.getByRole('button', { name: 'Stop reading', exact: true }).click();
  await page.getByLabel('Line spacing').fill('2.4');
  await expect(article).toHaveCSS('line-height', '46.08px');
});
test('Arabic locale changes actual reader labels and document direction', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('noise-locale', 'ar'));
  await readerFixture(page);
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  await expect(page.getByRole('dialog')).toContainText('القارئ الميسر');
  await expect(page.getByRole('button', { name: 'الرسالة التالية', exact: true })).toBeVisible();
  await expect(page.getByRole('article')).toHaveAttribute('dir', 'auto');
});

import AxeBuilder from '@axe-core/playwright';
import { register, openWorkspace, unique } from './helpers.js';
async function messageAction(page, row, label) {
  await row.hover();
  await row.getByRole('button', { name: 'Message actions', exact: true }).click();
  await page.getByRole('menuitem', { name: label, exact: true }).click();
}
test('integrated protected board shares edits between browsers, navigates origin and exposes real journey and reader', async ({
  page,
  browser,
}) => {
  await register(page, 'boardowner');
  await openWorkspace(page);
  await page.getByRole('button', { name: 'Create a room', exact: true }).click();
  await page.getByLabel('Room name').fill(unique('Board'));
  await page.getByRole('button', { name: 'Create room', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const text = unique('Private_decision');
  await page.locator('#message-input').fill(text);
  await page.getByRole('button', { name: 'Send message', exact: true }).click();
  const row = page.locator('.message-row').filter({ hasText: text });
  await expect(row).toBeVisible();
  await page.getByRole('button', { name: 'Invite to room', exact: true }).click();
  const link = await page.getByLabel('Invitation link').inputValue();
  await page.keyboard.press('Escape');
  const peerContext = await browser.newContext({
    baseURL: test.info().project.use.baseURL,
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  });
  const peer = await peerContext.newPage();
  await register(peer, 'boardpeer');
  await peer.goto(link);
  await peer.getByRole('button', { name: 'Join room', exact: true }).click();
  await expect(peer.getByRole('dialog')).toHaveCount(0);
  await messageAction(page, row, 'Create decision');
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue(text);
  await page.getByLabel('Due date').fill('2027-01-10');
  const response = page.waitForResponse(
    (r) => r.request().method() === 'POST' && /\/decisions$/.test(new URL(r.url()).pathname),
  );
  await page.getByRole('button', { name: 'Save decision', exact: true }).click();
  const result = await response;
  expect(result.ok(), await result.text()).toBeTruthy();
  expect(result.request().postData()).not.toContain(text);
  await expect(page.locator('.decision-list')).toContainText(text);
  await peer.getByRole('button', { name: 'Shared decisions', exact: true }).click();
  await expect(peer.locator('.decision-list')).toContainText(text);
  await peer.getByRole('button', { name: 'Edit', exact: true }).click();
  await peer.getByLabel('Status', { exact: true }).selectOption('done');
  await peer.getByRole('button', { name: 'Save decision', exact: true }).click();
  await expect(peer.locator('.decision-list')).toContainText('Done');
  await page
    .locator('.decisions-board')
    .getByRole('button', { name: 'Refresh', exact: true })
    .click();
  await expect(page.locator('.decision-list')).toContainText('Done');
  await page.getByRole('button', { name: 'View original message', exact: true }).click();
  await expect(page.locator('#message-input')).toBeVisible();
  await messageAction(
    page,
    page.locator('.message-row').filter({ hasText: text }),
    'Message journey',
  );
  await expect(page.getByRole('dialog')).toContainText('Server observations');
  await expect(page.getByRole('dialog')).toContainText('database_committed');
  await page.keyboard.press('Escape');
  await messageAction(
    page,
    page.locator('.message-row').filter({ hasText: text }),
    'Accessible reader',
  );
  await expect(page.getByRole('article', { name: 'Message', exact: true })).toHaveText(text);
  const results = await new AxeBuilder({ page })
    .include('[role="dialog"]')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(
    results.violations.map((v) => ({ id: v.id, targets: v.nodes.map((n) => n.target) })),
  ).toEqual([]);
  await peerContext.close();
});

for (const width of [1440, 375])
  test(`integrated Arabic navigation and reader fit ${width}px`, async ({ page }) => {
    await register(page, 'arabic');
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(() => localStorage.setItem('noise-locale', 'ar'));
    await page.goto('/app');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(
      page.getByRole('button', { name: 'أدوات مساحة العمل', exact: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    ).toBeTruthy();
    await page.getByRole('button', { name: 'أدوات مساحة العمل', exact: true }).click();
    await expect(page.getByRole('dialog')).toContainText('القارئ الميسر');
    await page.getByRole('button', { name: 'القارئ الميسر', exact: true }).click();
    await expect(page.getByRole('dialog')).toContainText('تباعد الأسطر');
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    ).toBeTruthy();
    const results = await new AxeBuilder({ page })
      .include('[role="dialog"]')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();
    expect(results.violations.map((v) => v.id)).toEqual([]);
    await page.keyboard.press('Escape');
    await page.goto('/app?view=decisions');
    await expect(page.locator('.decisions-board')).toBeVisible();
    await page.reload();
    await expect(page.locator('.decisions-board')).toBeVisible();
  });
