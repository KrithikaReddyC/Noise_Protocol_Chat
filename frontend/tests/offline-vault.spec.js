import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { register, openWorkspace, sendMessage } from './helpers.js';
const sources = Object.fromEntries(
  await Promise.all(
    ['crypto', 'offline'].map(async (name) => [
      name,
      (await readFile(new URL('../src/' + name + '.js', import.meta.url), 'utf8')).replaceAll(
        "'./crypto'",
        "'./crypto.js'",
      ),
    ]),
  ),
);
async function load(page) {
  await page.route('**/static/build/offline-test/*.js', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: sources[new URL(route.request().url()).pathname.split('/').at(-1).replace('.js', '')],
    }),
  );
  await page.goto('/');
  await page.evaluate(async () => {
    window.offline = await import('/static/build/offline-test/offline.js');
    window.keys = await import('/static/build/offline-test/crypto.js');
    window.sample = {
      rooms: [{ id: 'saved-room', name: 'Private saved room', encryption_mode: 'server-readable' }],
      messages: [
        {
          id: 'message',
          room_id: 'saved-room',
          content: 'Secret snapshot content',
          sender: 'Private sender',
        },
      ],
      saved_at: new Date().toISOString(),
    };
    window.vaultRecord = async (change) => {
      const db = await new Promise((resolve, reject) => {
        const r = indexedDB.open('noise-offline-vault-v1', 1);
        r.onsuccess = () => resolve(r.result);
        r.onerror = reject;
      });
      return new Promise((resolve, reject) => {
        const tx = db.transaction('vaults', change ? 'readwrite' : 'readonly'),
          store = tx.objectStore('vaults'),
          r = store.get('7');
        let record;
        r.onsuccess = () => {
          record = r.result;
          if (change) {
            change(record);
            store.put(record);
          }
        };
        tx.oncomplete = () => {
          db.close();
          resolve(record);
        };
        tx.onerror = reject;
      });
    };
  });
}

test.describe('offline cryptography', () => {
  test.use({ serviceWorkers: 'block' });
  test('vault encrypts snapshot/drafts/outbox at rest and rejects wrong passphrases, tampering and invalid expiry', async ({
    page,
  }) => {
    await load(page);
    const result = await page.evaluate(async () => {
      const o = window.offline;
      await o.createOfflineVault(
        { id: 7, username: 'private-user' },
        window.sample,
        'A private passphrase!',
      );
      await o.saveOfflineDraft(7, 'saved-room', 'Private draft');
      await o.queueOfflineMessage(7, 'saved-room', 'Private queued message');
      const original = await window.vaultRecord(),
        raw = JSON.stringify(original);
      o.lockOfflineVault(7);
      let wrong = false,
        tamper = false,
        expiry = false;
      try {
        await o.unlockOfflineVault(7, 'The wrong passphrase!');
      } catch {
        wrong = true;
      }
      const unlocked = await o.unlockOfflineVault(7, 'A private passphrase!');
      o.lockOfflineVault(7);
      await window.vaultRecord((record) => {
        record.ct = (record.ct[0] === 'A' ? 'B' : 'A') + record.ct.slice(1);
      });
      try {
        await o.unlockOfflineVault(7, 'A private passphrase!');
      } catch {
        tamper = true;
      }
      await window.vaultRecord((record) =>
        Object.assign(record, original, { expires_at: 'not-a-date' }),
      );
      try {
        await o.unlockOfflineVault(7, 'A private passphrase!');
      } catch {
        expiry = true;
      }
      await window.vaultRecord((record) =>
        Object.assign(record, original, { expires_at: '2000-01-01T00:00:00.000Z' }),
      );
      let expired = false;
      try {
        await o.unlockOfflineVault(7, 'A private passphrase!');
      } catch {
        expired = !(await o.listOfflineVaults()).length;
      }
      return {
        plaintext: [
          'Secret snapshot content',
          'Private draft',
          'Private queued message',
          'private-user',
        ].some((text) => raw.includes(text)),
        wrong,
        tamper,
        expiry,
        expired,
        restored: unlocked.outbox[0].display === 'Private queued message',
        locked: o.offlineData(7) === null,
      };
    });
    expect(result).toEqual({
      plaintext: false,
      wrong: true,
      tamper: true,
      expiry: true,
      expired: true,
      restored: true,
      locked: true,
    });
  });

  test('concurrent creates cannot overwrite and pending writes cannot resurrect removed or locked vaults', async ({
    page,
  }) => {
    await load(page);
    const result = await page.evaluate(async () => {
      const o = window.offline;
      const creates = await Promise.allSettled([
        o.createOfflineVault({ id: 7 }, window.sample, 'Original passphrase!'),
        o.createOfflineVault({ id: 7 }, window.sample, 'Replacement passphrase!'),
      ]);
      const draft = o.saveOfflineDraft(7, 'saved-room', 'Pending secret');
      const deletion = o.deleteOfflineVault(7);
      await Promise.allSettled([draft, deletion]);
      const absent = !(await o.listOfflineVaults()).length;
      const creating = o.createOfflineVault({ id: 7 }, window.sample, 'Original passphrase!');
      o.lockAllOfflineVaults();
      const cancelled = await creating.then(
        () => false,
        () => true,
      );
      return {
        creates: creates.map((r) => r.status),
        absent,
        cancelled,
        inactive: o.offlineData(7) === null,
      };
    });
    expect(result).toEqual({
      creates: ['fulfilled', 'rejected'],
      absent: true,
      cancelled: true,
      inactive: true,
    });
  });

  test('outbox retries preserve request identity and reject account mismatch or lost membership', async ({
    page,
  }) => {
    await load(page);
    const result = await page.evaluate(async () => {
      const o = window.offline;
      await o.createOfflineVault({ id: 7 }, window.sample, 'A private passphrase!');
      const item = await o.queueOfflineMessage(7, 'saved-room', 'Retry me once');
      const sent = [],
        accepted = new Set();
      let interrupted = true,
        current = 7,
        member = true;
      const api = async (path, options) => {
        if (path === '/api/session') return { user: { id: current } };
        if (path === '/api/rooms')
          return { rooms: member ? [{ ...window.sample.rooms[0], is_member: true }] : [] };
        sent.push(options.data.client_id);
        accepted.add(options.data.client_id);
        if (interrupted) {
          interrupted = false;
          throw new Error('Connection lost after server commit');
        }
        return { success: true };
      };
      await o.flushOfflineOutbox(7, api).catch(() => {});
      const retained = o.offlineData(7).outbox.length === 1;
      current = 8;
      let mismatch = false;
      try {
        await o.flushOfflineOutbox(7, api);
      } catch {
        mismatch = true;
      }
      current = 7;
      member = false;
      let revoked = false;
      try {
        await o.flushOfflineOutbox(7, api);
      } catch {
        revoked = true;
      }
      member = true;
      const count = await o.flushOfflineOutbox(7, api);
      return {
        retained,
        mismatch,
        revoked,
        count,
        ids: sent,
        expected: item.client_id,
        unique: accepted.size,
        empty: !o.offlineData(7).outbox.length,
      };
    });
    expect(result.retained && result.mismatch && result.revoked && result.empty).toBe(true);
    expect(result.count).toBe(1);
    expect(result.ids).toEqual([result.expected, result.expected]);
    expect(result.unique).toBe(1);
  });
});
test('opt-in shell reloads offline and unlocks an encrypted local conversation without caching API data', async ({
  page,
  context,
}) => {
  await register(page, 'offline');
  await sendMessage(page, 'main', 'Saved conversation available offline');
  await openWorkspace(page);
  await page.getByRole('button', { name: 'Workspace tools', exact: true }).click();
  await page.getByRole('button', { name: 'Offline vault', exact: true }).click();
  await page
    .getByRole('checkbox', { name: /^Main Room/ })
    .first()
    .check();
  await page.getByLabel('Vault passphrase', { exact: true }).fill('Offline private passphrase!');
  await page.getByLabel('Confirm passphrase').fill('Offline private passphrase!');
  await page.getByRole('checkbox', { name: /This is a trusted device/ }).check();
  await page.getByRole('button', { name: 'Prepare offline vault' }).click();
  await expect(page.getByText('Offline snapshot saved.', { exact: false })).toBeVisible();
  const cacheKeys = await page.evaluate(async () => {
    const result = [];
    for (const name of await caches.keys())
      for (const req of await (await caches.open(name)).keys())
        result.push(new URL(req.url).pathname);
    return result;
  });
  expect(cacheKeys.some((path) => path.startsWith('/api/') || path.startsWith('/files/'))).toBe(
    false,
  );
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Your offline workspace' })).toBeVisible();
  await page.getByLabel('Vault passphrase', { exact: true }).fill('Offline private passphrase!');
  await page.getByRole('button', { name: 'Unlock offline vault' }).click();
  await expect(page.getByLabel('Saved conversation')).toContainText(
    'Saved conversation available offline',
  );
  await context.setOffline(false);
});
