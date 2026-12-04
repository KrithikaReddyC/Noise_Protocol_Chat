import { test, expect } from '@playwright/test';
test.use({ serviceWorkers: 'block' });
import { readFile } from 'node:fs/promises';
const sources = Object.fromEntries(
  await Promise.all(
    ['crypto', 'api', 'Journey', 'Uploads', 'RecoveryCrypto'].map(async (name) => [
      name,
      (await readFile(new URL('../src/' + name + '.js', import.meta.url), 'utf8'))
        .replaceAll("'./crypto'", "'./crypto.js'")
        .replaceAll("'./api'", "'./api.js'")
        .replaceAll("'./Journey'", "'./Journey.js'")
        .replaceAll("'./Uploads'", "'./Uploads.js'"),
    ]),
  ),
);
async function modules(page) {
  await page.route('**/static/build/recovery-test/*.js', (route) => {
    const name = new URL(route.request().url()).pathname.split('/').at(-1).replace('.js', '');
    return route.fulfill({ contentType: 'application/javascript', body: sources[name] });
  });
  await page.goto('/');
  await page.evaluate(async () => {
    window.recovery = await import('/static/build/recovery-test/RecoveryCrypto.js');
    window.vault = await import('/static/build/recovery-test/crypto.js');
    window.net = await import('/static/build/recovery-test/api.js');
    await window.net.api('/api/session');
  });
}
async function auth(page, username, signup) {
  return page.evaluate(
    async ({ username, signup }) =>
      (
        await window.net.api('/api/auth/' + (signup ? 'signup' : 'login'), {
          method: 'POST',
          data: { username, password: 'Pairing-password-strong-123!' },
        })
      ).user,
    { username, signup },
  );
}
async function room(page, user) {
  return page.evaluate(async (user) => {
    const key = await window.vault.createRoomKey();
    const { room } = await window.net.api('/api/rooms', {
      method: 'POST',
      data: {
        name: 'Passport room',
        visibility: 'private',
        encryption_mode: 'browser-aesgcm-v1',
        key_id: key.key_id,
      },
    });
    await window.vault.storeRoomKey(user.id, room.id, key.secret, room.key_id);
    return room;
  }, user);
}

test('encrypted passport authenticates, previews membership and restores only selected rooms', async ({
  page,
  browser,
}) => {
  await modules(page);
  const name = 'passport' + Date.now();
  const user = await auth(page, name, true);
  const first = await room(page, user);
  const second = await room(page, user);
  const exported = await page.evaluate(
    async ({ user, first, second }) => {
      const passport = await window.recovery.encryptPassport(
        user.id,
        [first.id, second.id],
        'Long private passphrase!',
      );
      const raw = await window.vault.getRoomSecret(user.id, first.id);
      return { passport, leaked: passport.includes(raw) };
    },
    { user, first, second },
  );
  expect(exported.leaked).toBe(false);
  expect(JSON.parse(exported.passport).iterations).toBe(600000);
  const context = await browser.newContext();
  const target = await context.newPage();
  await modules(target);
  await auth(target, name, false);
  const result = await target.evaluate(
    async ({ user, first, second, passport }) => {
      let wrong = false,
        tampered = false;
      try {
        await window.recovery.decryptPassport(passport, 'Incorrect passphrase!');
      } catch {
        wrong = true;
      }
      const changed = JSON.parse(passport);
      changed.ct = (changed.ct[0] === 'A' ? 'B' : 'A') + changed.ct.slice(1);
      try {
        await window.recovery.decryptPassport(JSON.stringify(changed), 'Long private passphrase!');
      } catch {
        tampered = true;
      }
      const payload = await window.recovery.decryptPassport(passport, 'Long private passphrase!');
      const preview = await window.recovery.previewRecovery(user.id, payload);
      await window.recovery.adoptRecovery(user.id, payload, [first.id]);
      return {
        wrong,
        tampered,
        allowed: preview.map((r) => r.allowed),
        restored: !!(await window.vault.getRoomSecret(user.id, first.id)),
        secondAbsent: !(await window.vault.getRoomSecret(user.id, second.id)),
      };
    },
    { user, first, second, passport: exported.passport },
  );
  expect(result).toEqual({
    wrong: true,
    tampered: true,
    allowed: [true, true],
    restored: true,
    secondAbsent: true,
  });
  const other = await browser.newContext();
  const stranger = await other.newPage();
  await modules(stranger);
  const otherUser = await auth(stranger, name + 'other', true);
  expect(
    await stranger.evaluate(
      async ({ passport, user }) => {
        const content = await window.recovery.decryptPassport(passport, 'Long private passphrase!');
        return (await window.recovery.previewRecovery(user.id, content)).every((r) => !r.allowed);
      },
      { passport: exported.passport, user: otherUser },
    ),
  ).toBe(true);
  await context.close();
  await other.close();
});

test('two signed-in browsers compare SAS and both approve before encrypted key transfer', async ({
  page,
  browser,
}) => {
  await modules(page);
  const name = 'pairing' + Date.now();
  const user = await auth(page, name, true);
  const protectedRoom = await room(page, user);
  const context = await browser.newContext();
  const target = await context.newPage();
  await modules(target);
  await auth(target, name, false);
  const id = await page.evaluate(async () => {
    window.identity = await window.recovery.pairingIdentity();
    const created = await window.net.api('/api/pairing', {
      method: 'POST',
      data: { public_key: window.identity.publicKey },
    });
    window.pairId = created.pairing_id;
    return window.pairId;
  });
  await target.evaluate(async (id) => {
    window.pairId = id;
    window.identity = await window.recovery.pairingIdentity();
    await window.net.api('/api/pairing/' + id + '/join', {
      method: 'POST',
      data: { public_key: window.identity.publicKey },
    });
  }, id);
  const channel = async (page) =>
    page.evaluate(async () => {
      const status = await window.net.api('/api/pairing/' + window.pairId);
      window.channel = await window.recovery.pairingChannel(
        window.identity,
        window.pairId,
        status.source_key,
        status.target_key,
      );
      return window.channel.sas;
    });
  expect(await channel(page)).toBe(await channel(target));
  const before = await page.evaluate(
    async ({ user, room }) => {
      window.envelope = await window.channel.seal(
        await window.recovery.collectRecovery(user.id, [room.id]),
      );
      try {
        await window.net.api('/api/pairing/' + window.pairId + '/payload', {
          method: 'POST',
          data: window.envelope,
        });
        return false;
      } catch (error) {
        return error.status === 409;
      }
    },
    { user, room: protectedRoom },
  );
  expect(before).toBe(true);
  await page.evaluate(() =>
    window.net.api('/api/pairing/' + window.pairId + '/approve', { method: 'POST', data: {} }),
  );
  expect(
    await target.evaluate(
      async () => !(await window.net.api('/api/pairing/' + window.pairId)).payload,
    ),
  ).toBe(true);
  await target.evaluate(() =>
    window.net.api('/api/pairing/' + window.pairId + '/approve', { method: 'POST', data: {} }),
  );
  const requests = [];
  page.on('request', (request) => {
    if (request.url().endsWith('/payload')) requests.push(request.postDataJSON());
  });
  await page.evaluate(() =>
    window.net.api('/api/pairing/' + window.pairId + '/payload', {
      method: 'POST',
      data: window.envelope,
    }),
  );
  expect(Object.keys(requests[0]).sort()).toEqual(['ct', 'iv']);
  expect(
    await target.evaluate(
      async ({ user, room }) => {
        const status = await window.net.api('/api/pairing/' + window.pairId);
        const content = await window.channel.open(status.payload);
        const preview = await window.recovery.previewRecovery(user.id, content);
        if (!preview[0].allowed) return false;
        await window.recovery.adoptRecovery(user.id, content, [room.id]);
        await window.net.api('/api/pairing/' + window.pairId, { method: 'DELETE' });
        return !!(await window.vault.getRoomSecret(user.id, room.id));
      },
      { user, room: protectedRoom },
    ),
  ).toBe(true);
  expect(
    await page.evaluate(async () => {
      try {
        await window.net.api('/api/pairing/' + window.pairId);
        return false;
      } catch (error) {
        return error.status === 404;
      }
    }),
  ).toBe(true);
  await context.close();
});

test('device channels reject substituted transcripts and passport KDF abuse', async ({ page }) => {
  await modules(page);
  const result = await page.evaluate(async () => {
    const source = await window.recovery.pairingIdentity(),
      target = await window.recovery.pairingIdentity();
    const one = await window.recovery.pairingChannel(
      source,
      'first-transfer',
      source.publicKey,
      target.publicKey,
    );
    const same = await window.recovery.pairingChannel(
      target,
      'first-transfer',
      source.publicKey,
      target.publicKey,
    );
    const other = await window.recovery.pairingChannel(
      target,
      'substituted-transfer',
      source.publicKey,
      target.publicKey,
    );
    const envelope = await one.seal({ v: 1, harmless: true });
    let bound = false,
      kdfBound = false,
      weak = false;
    try {
      await other.open(envelope);
    } catch {
      bound = true;
    }
    try {
      await window.recovery.decryptPassport(
        JSON.stringify({
          v: 1,
          type: 'noise-room-passport',
          kdf: 'PBKDF2-SHA256',
          iterations: 99999999999,
          alg: 'A256GCM',
        }),
        'Strong passphrase here!',
      );
    } catch {
      kdfBound = true;
    }
    try {
      await window.recovery.decryptPassport(
        JSON.stringify({
          v: 1,
          type: 'noise-room-passport',
          kdf: 'PBKDF2-SHA256',
          iterations: 600000,
          alg: 'A256GCM',
          salt: 'AAAAAAAAAAAAAAAAAAAAAA',
        }),
        'short',
      );
    } catch {
      weak = true;
    }
    return { same: one.sas === same.sas, different: one.sas !== other.sas, bound, kdfBound, weak };
  });
  expect(result).toEqual({ same: true, different: true, bound: true, kdfBound: true, weak: true });
});

test('device transfer dialogs require comparison and restore in two signed-in browser sessions', async ({
  page,
  browser,
}) => {
  await modules(page);
  const name = 'pairui' + Date.now();
  const user = await auth(page, name, true);
  const protectedRoom = await room(page, user);
  await page.goto('/app?room=' + protectedRoom.id);
  await expect(page.locator('#message-input')).toBeEnabled();
  await page.getByRole('button', { name: 'Workspace tools', exact: true }).click();
  await page.getByRole('button', { name: 'Room passport & devices', exact: true }).click();
  await page.getByRole('checkbox', { name: /Passport room/ }).check();
  await page.getByRole('button', { name: 'Trusted device transfer', exact: true }).click();
  await page.getByRole('button', { name: 'Create device transfer', exact: true }).click();
  const transferLink = await page.getByLabel('Open on your other signed-in device').inputValue();
  const context = await browser.newContext();
  const target = await context.newPage();
  await modules(target);
  await auth(target, name, false);
  await target.goto(transferLink);
  await expect(target.getByRole('dialog', { name: 'Room passport & devices' })).toBeVisible();
  await target.getByRole('button', { name: 'Connect receiving device', exact: true }).click();
  const sourceCode = page.getByLabel('Device comparison code'),
    targetCode = target.getByLabel('Device comparison code');
  await expect(sourceCode).toHaveText(/[0-9A-F]{4}( [0-9A-F]{4}){3}/);
  await expect(targetCode).toHaveText(await sourceCode.textContent());
  await expect(target.getByRole('button', { name: 'Restore selected room keys' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Codes match — approve this device' }).click();
  await expect(target.getByRole('button', { name: 'Restore selected room keys' })).toHaveCount(0);
  await target.getByRole('button', { name: 'Codes match — approve this device' }).click();
  await expect(target.getByRole('button', { name: 'Restore selected room keys' })).toBeEnabled();
  await target.getByRole('button', { name: 'Restore selected room keys' }).click();
  await expect(
    target.getByText('Verified room keys restored on this device.', { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText('The receiving device restored its selected room keys. Transfer complete.', {
      exact: true,
    }),
  ).toBeVisible();
  await target.getByRole('button', { name: 'Close dialog', exact: true }).click();
  await target.goto('/app?room=' + protectedRoom.id);
  await expect(target.locator('#message-input')).toBeEnabled();
  await context.close();
});
