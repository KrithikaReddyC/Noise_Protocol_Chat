import {readFile} from 'node:fs/promises';
import {test, expect} from '@playwright/test';
import {createRoom, openWorkspace, register, unique} from './helpers.js';

test('file upload recovers from invalid content and downloads the original bytes', async ({page}, testInfo) => {
  await register(page, 'files');
  const room = await createRoom(page, unique('Files_room'));
  await openWorkspace(page, room.id);
  const attachment = page.getByLabel('Choose an attachment');
  await attachment.setInputFiles({name: 'mislabelled.png', mimeType: 'image/png', buffer: Buffer.from('This is text, not a PNG.')});
  await expect(page.locator('.toast.error')).toContainText('does not match its extension');
  await expect(page.getByRole('button', {name: 'Attach a file'})).toBeEnabled();
  const bytes = Buffer.from('Synthetic capstone research notes.\nSecond line.\n');
  const filename = unique('research_notes') + '.txt';
  await attachment.setInputFiles({name: filename, mimeType: 'text/plain', buffer: bytes});
  const link = page.locator('.file-download').filter({hasText: filename});
  await expect(link).toBeVisible();
  const downloadEvent = page.waitForEvent('download');
  await link.click();
  const download = await downloadEvent;
  expect(download.suggestedFilename()).toBe(filename);
  const target = testInfo.outputPath(filename);
  await download.saveAs(target);
  expect(await readFile(target)).toEqual(bytes);
  await page.getByRole('button', {name: 'Shared files'}).click();
  await expect(page.getByRole('table')).toContainText(filename);
  await expect(page.getByRole('link', {name: `Download ${filename}`})).toBeVisible();
});
