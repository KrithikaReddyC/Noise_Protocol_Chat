import { test, expect } from '@playwright/test';
test.use({serviceWorkers:'block'});
import { readFile } from 'node:fs/promises';
import { createCipheriv, createHash } from 'node:crypto';

// Serve the actual self-contained module under the application's same-origin CSP.
// No production test endpoint, fake crypto implementation, or inline script needed.
const moduleSource = await readFile(new URL('../src/crypto.js', import.meta.url), 'utf8');
const modulePath = '/static/build/crypto-test.js';
async function loadModule(page) {
  await page.evaluate(async (path) => {
    window.cryptoTest = await import(path);
  }, `${modulePath}?instance=${Date.now()}`);
}

test.beforeEach(async ({ page }) => {
  await page.route(`**${modulePath}*`, (route) =>
    route.fulfill({ contentType: 'application/javascript', body: moduleSource }),
  );
  await page.goto('/');
  await loadModule(page);
});

test('strict base64url and fingerprint helpers reject malformed keys', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const c = window.cryptoTest;
    const rejected = [];
    for (const value of ['A', 'AA=', 'AA+', 'AA/', 'AB', ' A A', '\nAA']) {
      try {
        c.b64urldecode(value);
        rejected.push(false);
      } catch {
        rejected.push(true);
      }
    }
    const created = await c.createRoomKey();
    return {
      encoded: c.b64urlencode(new TextEncoder().encode('hello')),
      decoded: new TextDecoder().decode(c.b64urldecode('aGVsbG8')),
      rejected,
      keyLength: c.b64urldecode(created.secret).length,
      fingerprint: c.keyFingerprint(created.key_id),
      keyId: created.key_id,
    };
  });
  expect(result.encoded).toBe('aGVsbG8');
  expect(result.decoded).toBe('hello');
  expect(result.rejected).toEqual(Array(7).fill(true));
  expect(result.keyLength).toBe(32);
  expect(result.keyId).toMatch(/^[a-f0-9]{64}$/);
  expect(result.fingerprint).toBe(result.keyId.toUpperCase().match(/.{4}/g).join(' '));
});

test('browser decrypts an independent AES-256-GCM vector with the agreed AAD', async ({ page }) => {
  const rawKey = Buffer.alloc(32);
  const kid = createHash('sha256').update(rawKey).digest('hex');
  const iv = Buffer.from('000102030405060708090a0b', 'hex');
  const context = {
    room_id: 'vector-room',
    kind: 'message',
    client_id: 'vector-request',
    sender_id: 'alice',
    parent_id: null,
    revision_id: 'e6063abe-a43c-4a3d-a3ed-d88888f9815e',
  };
  const payload = { content: 'Independent AES-GCM round trip ✓' };
  const aad = Buffer.from(
    JSON.stringify([
      'noise-e2ee',
      1,
      context.room_id,
      context.kind,
      context.client_id,
      context.sender_id,
      context.parent_id,
      context.revision_id,
      kid,
    ]),
  );
  const cipher = createCipheriv('aes-256-gcm', rawKey, iv, { authTagLength: 16 });
  cipher.setAAD(aad);
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(payload), 'utf8'),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
  const opened = await page.evaluate(
    async ({ secret, envelope }) => {
      await window.cryptoTest.storeRoomKey('alice', 'vector-room', secret, envelope.kid);
      return window.cryptoTest.openPayload('alice', envelope, {
        room_id: 'vector-room',
        sender_id: 'alice',
        client_id: 'vector-request',
        parent_id: null,
      });
    },
    {
      secret: rawKey.toString('base64url'),
      envelope: {
        v: 1,
        alg: 'A256GCM',
        kid,
        iv: iv.toString('base64url'),
        ct: ciphertext.toString('base64url'),
        context,
      },
    },
  );
  expect(opened).toEqual(payload);
});

test('key vault separates accounts, verifies imports, and requires explicit replacement', async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    const c = window.cryptoTest;
    const first = await c.createRoomKey();
    const second = await c.createRoomKey();
    let changes = 0;
    window.addEventListener('noise-keys-changed', () => {
      changes += 1;
    });
    await c.storeRoomKey(1, 'private-room', first.secret, first.key_id);
    const otherAccount = await c.getRoomSecret(2, 'private-room');
    const exported = await c.exportRoomKey(1, 'private-room');
    const listed = await c.listRoomKeys(1);
    const errors = [];
    for (const operation of [
      () => c.storeRoomKey(1, 'another-room', first.secret, second.key_id),
      () => c.storeRoomKey(1, 'private-room', second.secret, second.key_id),
      () => c.importRoomKey(2, 'another-room', exported, first.key_id),
    ]) {
      try {
        await operation();
        errors.push(null);
      } catch (error) {
        errors.push(error.code);
      }
    }
    const preserved = (await c.getRoomSecret(1, 'private-room')) === first.secret;
    await c.importRoomKey(2, 'private-room', JSON.stringify(exported), first.key_id);
    await c.forgetRoomKey(1, 'private-room');
    const forgotten = await c.getRoomSecret(1, 'private-room');
    await c.storeRoomKey(1, 'private-room', second.secret, second.key_id);
    return {
      otherAccount,
      listed,
      exportedMatches: exported.secret === first.secret,
      errors,
      preserved,
      forgotten,
      replaced: (await c.getRoomSecret(1, 'private-room')) === second.secret,
      changes,
    };
  });
  expect(result.otherAccount).toBeNull();
  expect(result.listed).toHaveLength(1);
  expect(Object.keys(result.listed[0]).sort()).toEqual(['created_at', 'key_id', 'room_id']);
  expect(result.exportedMatches).toBeTruthy();
  expect(result.errors).toEqual(['key_mismatch', 'key_conflict', 'invalid_key']);
  expect(result.preserved).toBeTruthy();
  expect(result.forgotten).toBeNull();
  expect(result.replaced).toBeTruthy();
  expect(result.changes).toBe(4);
});

test('key vault survives module and page reload without crossing account boundaries', async ({
  page,
}) => {
  const key = await page.evaluate(async () => {
    const key = await window.cryptoTest.createRoomKey();
    await window.cryptoTest.storeRoomKey('researcher', 'reload-room', key.secret, key.key_id);
    return key;
  });
  await page.reload();
  await loadModule(page);
  expect(
    await page.evaluate(() => window.cryptoTest.getRoomSecret('researcher', 'reload-room')),
  ).toBe(key.secret);
  expect(
    await page.evaluate(() => window.cryptoTest.getRoomSecret('another-account', 'reload-room')),
  ).toBeNull();
});

test('envelopes conceal content and use a fresh IV and revision on every encryption', async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    const c = window.cryptoTest;
    const key = await c.createRoomKey();
    await c.storeRoomKey('alice', 'private-room', key.secret, key.key_id);
    const envelopes = await Promise.all(
      Array.from({ length: 64 }, () =>
        c.sealPayload('alice', 'private-room', 'same-request', null, {
          content: 'Private capstone conversation',
        }),
      ),
    );
    const message = await c.openPayload('alice', envelopes[0], {
      room_id: 'private-room',
      client_id: 'same-request',
      sender_id: 'alice',
      parent_id: null,
      key_id: key.key_id,
    });
    const reaction = await c.sealPayload(
      'alice',
      'private-room',
      'message-id',
      null,
      { emojis: ['🎉', '👍'] },
      'reaction',
    );
    const removed = await c.sealPayload(
      'alice',
      'private-room',
      'message-id',
      null,
      { emojis: [] },
      'reaction',
    );
    return {
      uniqueIVs: new Set(envelopes.map((item) => item.iv)).size,
      uniqueRevisions: new Set(envelopes.map((item) => item.context.revision_id)).size,
      envelope: envelopes[0],
      message,
      reaction: await c.openPayload('alice', reaction, { kind: 'reaction' }),
      removed: await c.openPayload('alice', removed),
      secret: key.secret,
    };
  });
  expect(result.uniqueIVs).toBe(64);
  expect(result.uniqueRevisions).toBe(64);
  expect(result.message).toEqual({ content: 'Private capstone conversation' });
  expect(JSON.stringify(result.envelope)).not.toContain('Private capstone conversation');
  expect(JSON.stringify(result.envelope)).not.toContain(result.secret);
  expect(Object.keys(result.envelope).sort()).toEqual(['alg', 'context', 'ct', 'iv', 'kid', 'v']);
  expect(result.reaction).toEqual({ emojis: ['🎉', '👍'] });
  expect(result.removed).toEqual({ emojis: [] });
});

test('wrong keys, modified ciphertext, header changes, and context substitution fail closed', async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    const c = window.cryptoTest;
    const key = await c.createRoomKey();
    const wrong = await c.createRoomKey();
    await c.storeRoomKey('alice', 'private-room', key.secret);
    await c.storeRoomKey('bob', 'private-room', wrong.secret);
    const envelope = await c.sealPayload('alice', 'private-room', 'request-id', 'parent-id', {
      content: 'Confidential',
    });
    const copy = () => structuredClone(envelope);
    const flipped = (field) => {
      const item = copy();
      const bytes = c.b64urldecode(item[field]);
      bytes[0] ^= 1;
      item[field] = c.b64urlencode(bytes);
      return item;
    };
    const errors = [];
    const operations = [
      () => c.openPayload('bob', envelope),
      () => c.openPayload('no-key-account', envelope),
      () => c.openPayload('alice', flipped('ct')),
      () => c.openPayload('alice', flipped('iv')),
      () => {
        const item = copy();
        item.context.sender_id = 'bob';
        return c.openPayload('alice', item);
      },
      () => {
        const item = copy();
        item.context.parent_id = 'other-parent';
        return c.openPayload('alice', item);
      },
      () => c.openPayload('alice', envelope, { client_id: 'other-request' }),
      () => c.openPayload('alice', envelope, { room_id: 'other-room' }),
      () => c.openPayload('alice', envelope, { parent_id: null }),
      () => c.openPayload('alice', envelope, { key_id: wrong.key_id }),
      () => {
        const item = copy();
        item.alg = 'none';
        return c.openPayload('alice', item);
      },
      () => c.openPayload('alice', { content: 'Do not fall back to this plaintext' }),
      () => {
        const item = copy();
        item.ct = 'A'.repeat(90000);
        return c.openPayload('alice', item);
      },
    ];
    for (const operation of operations) {
      try {
        await operation();
        errors.push(null);
      } catch (error) {
        errors.push(error.code);
      }
    }
    return errors;
  });
  expect(result).toEqual([
    'key_mismatch',
    'key_missing',
    'decrypt_failed',
    'decrypt_failed',
    'decrypt_failed',
    'decrypt_failed',
    'context_mismatch',
    'context_mismatch',
    'context_mismatch',
    'context_mismatch',
    'invalid_envelope',
    'invalid_envelope',
    'invalid_envelope',
  ]);
});

test('payload validation rejects empty/oversized messages and invalid reaction sets', async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    const c = window.cryptoTest;
    const key = await c.createRoomKey();
    await c.storeRoomKey(1, 'private-room', key.secret);
    const errors = [];
    for (const [payload, kind] of [
      [{ content: '' }, 'message'],
      [{ content: 'x'.repeat(8001) }, 'message'],
      [{ content: 'visible', hidden: 'extra' }, 'message'],
      [{ emojis: ['🎉', '🎉'] }, 'reaction'],
      [{ emojis: ['💩'] }, 'reaction'],
    ]) {
      try {
        await c.sealPayload(1, 'private-room', 'request', null, payload, kind);
        errors.push(null);
      } catch (error) {
        errors.push(error.code);
      }
    }
    return errors;
  });
  expect(result).toEqual(Array(5).fill('invalid_payload'));
});

test('invite fragments disappear immediately and pending keys survive authentication navigation', async ({
  page,
}) => {
  const captured = await page.evaluate(async () => {
    const c = window.cryptoTest;
    const key = await c.createRoomKey();
    history.replaceState(
      null,
      '',
      '/login?room=invited-room&invite=opaque-membership#key=' + key.secret + '&room=invited-room',
    );
    const result = c.captureRoomKeyFragment();
    return {
      key,
      result,
      hash: location.hash,
      pending: Object.keys(sessionStorage).filter((key) =>
        key.startsWith('noise-e2ee-pending-room-v1:'),
      ).length,
    };
  });
  expect(captured.hash).toBe('');
  expect(captured.result).toEqual({ room_id: 'invited-room' });
  expect(captured.pending).toBe(1);
  // Simulate signup navigation; only verified membership calls adopt below.
  await page.goto('/register?room=invited-room&invite=opaque-membership');
  await loadModule(page);
  const adopted = await page.evaluate(async (key) => {
    const c = window.cryptoTest;
    const before = await c.getRoomSecret(20, 'invited-room');
    const adopted = await c.adoptPendingRoomKey(20, 'invited-room', key.key_id);
    return {
      before,
      adopted,
      secret: await c.getRoomSecret(20, 'invited-room'),
      pending: Object.keys(sessionStorage).filter((key) =>
        key.startsWith('noise-e2ee-pending-room-v1:'),
      ).length,
    };
  }, captured.key);
  expect(adopted).toEqual({ before: null, adopted: true, secret: captured.key.secret, pending: 0 });
});

test('invalid invite keys are stripped and mismatching keys cannot replace saved keys', async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    const c = window.cryptoTest;
    history.replaceState(null, '', '/login#key=not-a-room-secret&room=invited-room');
    let invalid;
    try {
      c.captureRoomKeyFragment();
    } catch (error) {
      invalid = Boolean(error.code);
    }
    const stripped = location.hash === '';
    const existing = await c.createRoomKey();
    const invitation = await c.createRoomKey();
    await c.storeRoomKey(1, 'invited-room', existing.secret);
    history.replaceState(null, '', '/login#key=' + invitation.secret + '&room=invited-room');
    c.captureRoomKeyFragment();
    const failures = [];
    for (const expected of [existing.key_id, invitation.key_id]) {
      try {
        await c.adoptPendingRoomKey(1, 'invited-room', expected);
        failures.push(null);
      } catch (error) {
        failures.push(error.code);
      }
    }
    return {
      invalid,
      stripped,
      failures,
      preserved: (await c.getRoomSecret(1, 'invited-room')) === existing.secret,
    };
  });
  expect(result).toEqual({
    invalid: true,
    stripped: true,
    failures: ['key_mismatch', 'key_conflict'],
    preserved: true,
  });
});

test('uncertain message retries reuse the exact encrypted request after reload', async ({
  page,
}) => {
  const first = await page.evaluate(async () => {
    const c = window.cryptoTest;
    const key = await c.createRoomKey();
    await c.storeRoomKey('alice', 'retry-room', key.secret);
    const [a, b] = await Promise.all([
      c.sealMessageForRetry('alice', 'retry-room', 'stable-request', null, 'One private delivery'),
      c.sealMessageForRetry('alice', 'retry-room', 'stable-request', null, 'One private delivery'),
    ]);
    return {
      a,
      b,
      cached: Object.keys(sessionStorage)
        .filter((key) => key.startsWith('noise-e2ee-retry-v1:'))
        .map((key) => sessionStorage.getItem(key)),
      secret: key.secret,
    };
  });
  expect(first.a).toEqual(first.b);
  expect(first.cached).toHaveLength(1);
  expect(first.cached[0]).not.toContain('One private delivery');
  expect(first.cached[0]).not.toContain(first.secret);
  await page.reload();
  await loadModule(page);
  const retry = await page.evaluate(async () => {
    const c = window.cryptoTest;
    const envelope = await c.sealMessageForRetry(
      'alice',
      'retry-room',
      'stable-request',
      null,
      'One private delivery',
    );
    const conflicts = [];
    for (const args of [
      ['retry-room', null, 'Different message'],
      ['retry-room', 'different-parent', 'One private delivery'],
      ['different-room', null, 'One private delivery'],
    ]) {
      try {
        await c.sealMessageForRetry('alice', args[0], 'stable-request', args[1], args[2]);
        conflicts.push(null);
      } catch (error) {
        conflicts.push(error.code);
      }
    }
    return { envelope, conflicts };
  });
  expect(retry.envelope).toEqual(first.a);
  expect(retry.conflicts).toEqual(Array(3).fill('retry_conflict'));
});

test('retry cache is bounded and clearing one account preserves another account', async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    const c = window.cryptoTest;
    const key = await c.createRoomKey();
    await c.storeRoomKey(1, 'retry-room', key.secret);
    await c.storeRoomKey(2, 'retry-room', key.secret);
    for (let index = 0; index < 200; index += 1)
      sessionStorage.setItem(
        'noise-e2ee-retry-v1:' + JSON.stringify(['1', 'old-' + index]),
        JSON.stringify({ created_at: index }),
      );
    await c.sealMessageForRetry(
      2,
      'retry-room',
      'user-two-request',
      null,
      'Private second account',
    );
    await c.sealMessageForRetry(1, 'retry-room', 'user-one-request', null, 'Private first account');
    const bounded = Object.keys(sessionStorage).filter(
      (key) =>
        key.startsWith('noise-e2ee-retry-v1:') &&
        JSON.parse(key.slice('noise-e2ee-retry-v1:'.length))[0] === '1',
    ).length;
    c.clearRetryCache(1);
    return {
      bounded,
      retained: Object.keys(sessionStorage).filter((key) => key.startsWith('noise-e2ee-retry-v1:')),
    };
  });
  expect(result.bounded).toBe(200);
  expect(result.retained).toEqual(['noise-e2ee-retry-v1:["2","user-two-request"]']);
});

async function prepareAttachment(
  page,
  filename = '私密 research.txt',
  text = 'Private attachment bytes — not readable on the server',
) {
  return page.evaluate(
    async ({ filename, text }) => {
      const c = window.cryptoTest;
      const key = await c.createRoomKey();
      const room = { id: 'file-room', key_id: key.key_id, encryption_mode: 'browser-aesgcm-v1' };
      await c.storeRoomKey('alice', room.id, key.secret, key.key_id);
      const upload = await c.encryptAttachment(
        'alice',
        room,
        new File([text], filename, { type: 'text/plain' }),
        'file-request',
      );
      const manifest = await c.openPayload('alice', upload.e2ee, {
        room_id: room.id,
        kind: 'file',
        client_id: 'file-request',
        sender_id: 'alice',
        parent_id: null,
        key_id: room.key_id,
      });
      return {
        ciphertext: [...new Uint8Array(await upload.blob.arrayBuffer())],
        e2ee: upload.e2ee,
        manifest,
        clientId: upload.client_id,
        type: upload.blob.type,
        original: text,
      };
    },
    { filename, text },
  );
}

test('file bytes and names travel encrypted and decrypt to the original verified Blob', async ({
  page,
}) => {
  const upload = await prepareAttachment(page);
  expect(upload.type).toBe('application/octet-stream');
  expect(upload.clientId).toBe('file-request');
  expect(JSON.stringify(upload.e2ee)).not.toContain('私密 research.txt');
  expect(JSON.stringify(upload.e2ee)).not.toContain(upload.manifest.file.key);
  expect(Buffer.from(upload.ciphertext).includes(Buffer.from(upload.original))).toBeFalsy();
  expect(upload.ciphertext).toHaveLength(Buffer.byteLength(upload.original) + 16);
  await page.route('**/api/files/encrypted-file', (route) =>
    route.fulfill({
      contentType: 'application/octet-stream',
      body: Buffer.from(upload.ciphertext),
    }),
  );
  const downloaded = await page.evaluate(async (upload) => {
    const blob = await window.cryptoTest.decryptAttachment({
      url: '/api/files/encrypted-file',
      decrypt_info: { manifest: upload.manifest, context: upload.e2ee.context },
    });
    return { text: await blob.text(), type: blob.type, size: blob.size };
  }, upload);
  expect(downloaded).toEqual({
    text: upload.original,
    type: 'text/plain',
    size: Buffer.byteLength(upload.original),
  });
});

test('file authentication, context, hash, length, and source checks reject corruption', async ({
  page,
}) => {
  const upload = await prepareAttachment(page);
  const corrupted = Buffer.from(upload.ciphertext);
  corrupted[0] ^= 1;
  await page.route('**/api/files/corrupted-file', (route) => route.fulfill({ body: corrupted }));
  await page.route('**/api/files/valid-file', (route) =>
    route.fulfill({ body: Buffer.from(upload.ciphertext) }),
  );
  await page.route('**/api/files/truncated-file', (route) =>
    route.fulfill({ body: Buffer.from(upload.ciphertext).subarray(0, 20) }),
  );
  const result = await page.evaluate(async (upload) => {
    const c = window.cryptoTest;
    const original = {
      url: '/api/files/valid-file',
      decrypt_info: { manifest: upload.manifest, context: upload.e2ee.context },
    };
    const copy = () => structuredClone(original);
    const operations = [
      () => c.decryptAttachment({ ...copy(), url: '/api/files/corrupted-file' }),
      () => {
        const item = copy();
        item.decrypt_info.context.sender_id = 'another-sender';
        return c.decryptAttachment(item);
      },
      () => {
        const item = copy();
        item.decrypt_info.context.client_id = 'another-upload';
        return c.decryptAttachment(item);
      },
      () => {
        const item = copy();
        item.decrypt_info.manifest.file.sha256 = '0'.repeat(64);
        return c.decryptAttachment(item);
      },
      () => c.decryptAttachment({ ...copy(), url: '/api/files/truncated-file' }),
      () => c.decryptAttachment({ ...copy(), url: 'https://example.com/api/files/foreign-file' }),
      () => c.decryptAttachment({ url: '/api/files/valid-file' }),
    ];
    const errors = [];
    for (const operation of operations) {
      try {
        await operation();
        errors.push(null);
      } catch (error) {
        errors.push(error.code);
      }
    }
    return errors;
  }, upload);
  expect(result).toEqual([
    'file_integrity_failed',
    'file_integrity_failed',
    'file_integrity_failed',
    'file_integrity_failed',
    'file_integrity_failed',
    'download_failed',
    'key_missing',
  ]);
});

test('encrypted uploads validate supported names, magic bytes, UTF-8, JSON, size, and key', async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    const c = window.cryptoTest;
    const key = await c.createRoomKey();
    const wrong = await c.createRoomKey();
    await c.storeRoomKey(1, 'file-room', key.secret);
    const room = { id: 'file-room', key_id: key.key_id, encryption_mode: 'browser-aesgcm-v1' };
    const inputs = [
      new File(['<script>alert(1)</script>'], 'unsafe.html'),
      new File(['not an image'], 'pretend.png'),
      new File(['not a pdf'], 'pretend.pdf'),
      new File(['path'], '../nested.txt'),
      new File(['control'], 'hidden\u202efile.txt'),
      new File([], 'empty.txt'),
      new File([new Uint8Array([0xff, 0xfe])], 'invalid-encoding.txt'),
      new File(['not-json'], 'invalid.json'),
      new File([new Uint8Array(20 * 1024 * 1024 + 1)], 'large.zip'),
    ];
    const errors = [];
    for (const file of inputs) {
      try {
        await c.encryptAttachment(1, room, file, 'upload-request');
        errors.push(null);
      } catch (error) {
        errors.push(error.code);
      }
    }
    try {
      await c.encryptAttachment(
        1,
        { ...room, key_id: wrong.key_id },
        new File(['safe'], 'safe.txt'),
        'upload-request',
      );
      errors.push(null);
    } catch (error) {
      errors.push(error.code);
    }
    return errors;
  });
  expect(result).toEqual([...Array(8).fill('file_invalid'), 'file_too_large', 'key_mismatch']);
});
