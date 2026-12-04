import { b64urlencode, b64urldecode, sealMessageForRetry } from './crypto';
const NAME = 'noise-offline-vault-v1',
  STORE = 'vaults',
  ITERATIONS = 600000,
  LIMIT = 20 * 1024 * 1024;
const encoder = new TextEncoder(),
  decoder = new TextDecoder('utf-8', { fatal: true });
const active = new Map(),
  mutations = new Map(),
  generations = new Map(),
  flushing = new Set();
let db;
function fail(message) {
  throw new Error(message);
}
function account(value) {
  const id = String(value);
  if (!/^[A-Za-z0-9_.-]{1,100}$/.test(id) || value == null) fail('Choose a valid saved account.');
  return id;
}
function generation(id) {
  return generations.get(id) || 0;
}
function assertGeneration(id, expected) {
  if (generation(id) !== expected) fail('The vault was locked or removed. Unlock it again.');
}
function serial(id, callback) {
  const next = (mutations.get(id) || Promise.resolve()).catch(() => {}).then(callback);
  mutations.set(id, next);
  next
    .finally(() => {
      if (mutations.get(id) === next) mutations.delete(id);
    })
    .catch(() => {});
  return next;
}
async function database() {
  if (!db)
    db = new Promise((resolve, reject) => {
      const request = indexedDB.open(NAME, 1);
      request.onupgradeneeded = () =>
        request.result.createObjectStore(STORE, { keyPath: 'user_id' });
      request.onsuccess = () => {
        const connection = request.result;
        connection.onversionchange = () => {
          connection.close();
          db = undefined;
        };
        resolve(connection);
      };
      request.onerror = () => reject(new Error('Offline storage is unavailable.'));
    }).catch((error) => {
      db = undefined;
      throw error;
    });
  return db;
}
async function operation(mode, callback) {
  const connection = await database();
  return new Promise((resolve, reject) => {
    const transaction = connection.transaction(STORE, mode);
    let value, reason;
    const abort = (error) => {
      reason = error;
      transaction.abort();
    };
    try {
      callback(transaction.objectStore(STORE), (result) => (value = result), abort);
    } catch (error) {
      reason = error;
      transaction.abort();
    }
    transaction.oncomplete = () => resolve(value);
    transaction.onerror = transaction.onabort = () =>
      reject(reason || new Error('Could not update offline storage. Free space and try again.'));
  });
}
export async function listOfflineVaults() {
  const values = await operation('readonly', (store, done) => {
    const request = store.getAll();
    request.onsuccess = () => done(request.result);
  });
  return values.map(({ user_id, expires_at, updated_at, room_count }) => ({
    user_id,
    expires_at,
    updated_at,
    room_count,
  }));
}
async function read(userId) {
  return operation('readonly', (store, done) => {
    const request = store.get(account(userId));
    request.onsuccess = () => done(request.result);
  });
}
async function derive(passphrase, salt) {
  if (typeof passphrase !== 'string' || passphrase.length < 12 || passphrase.length > 256)
    fail('Use a passphrase between 12 and 256 characters.');
  const material = await crypto.subtle.importKey(
    'raw',
    encoder.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITERATIONS },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}
function aad(meta) {
  return encoder.encode(
    JSON.stringify(['noise-offline-vault', 1, meta.user_id, meta.expires_at, ITERATIONS]),
  );
}
function validExpiry(value) {
  return (
    typeof value === 'string' &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString() === value
  );
}
function validate(data, userId) {
  if (
    !data ||
    data.v !== 1 ||
    String(data.user?.id) !== userId ||
    !Array.isArray(data.rooms) ||
    data.rooms.length > 10 ||
    !Array.isArray(data.outbox) ||
    data.outbox.length > 100 ||
    !Array.isArray(data.messages) ||
    data.messages.length > 1000 ||
    !data.drafts ||
    typeof data.drafts !== 'object' ||
    Array.isArray(data.drafts)
  )
    fail('This offline vault is invalid.');
  const rooms = new Set();
  for (const room of data.rooms) {
    if (
      !room ||
      typeof room.id !== 'string' ||
      !/^[A-Za-z0-9_.-]{1,100}$/.test(room.id) ||
      rooms.has(room.id) ||
      typeof room.name !== 'string' ||
      !['server-readable', 'browser-aesgcm-v1'].includes(room.encryption_mode) ||
      (room.encryption_mode === 'browser-aesgcm-v1' && !/^[a-f0-9]{64}$/.test(room.key_id))
    )
      fail('This offline vault contains invalid rooms.');
    rooms.add(room.id);
  }
  const requests = new Set();
  for (const item of data.outbox) {
    if (
      !item ||
      typeof item.client_id !== 'string' ||
      !/^[a-f0-9-]{36}$/i.test(item.client_id) ||
      requests.has(item.client_id) ||
      typeof item.room_id !== 'string' ||
      typeof item.display !== 'string' ||
      item.display.length > 8000 ||
      (item.e2ee
        ? item.content !== undefined
        : typeof item.content !== 'string' || item.content.length > 8000)
    )
      fail('This offline vault contains invalid queued messages.');
    requests.add(item.client_id);
  }
  return data;
}
function assertState(state) {
  assertGeneration(state.meta.user_id, state.generation);
  if (!validExpiry(state.meta.expires_at) || Date.parse(state.meta.expires_at) <= Date.now())
    fail('The vault has expired. Connect to refresh it.');
}
async function writeVault(state, creating = false) {
  assertState(state);
  const plaintext = encoder.encode(JSON.stringify(validate(state.data, state.meta.user_id)));
  if (plaintext.length > LIMIT) {
    plaintext.fill(0);
    fail('The vault is full. Refresh with fewer rooms or clear queued messages.');
  }
  const iv = crypto.getRandomValues(new Uint8Array(12));
  let ct;
  try {
    ct = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: aad(state.meta) },
      state.key,
      plaintext,
    );
  } finally {
    plaintext.fill(0);
  }
  assertState(state);
  const previousIv = state.meta.iv;
  const record = {
    ...state.meta,
    iv: b64urlencode(iv),
    ct: b64urlencode(ct),
    updated_at: new Date().toISOString(),
    room_count: state.data.rooms.length,
  };
  await operation('readwrite', (store, _, abort) => {
    try {
      assertState(state);
    } catch (error) {
      abort(error);
      return;
    }
    const request = store.get(record.user_id);
    request.onsuccess = () => {
      try {
        assertState(state);
      } catch (error) {
        abort(error);
        return;
      }
      if (creating ? !!request.result : !request.result || request.result.iv !== previousIv) {
        abort(
          new Error('This vault changed in another tab. Lock and unlock it before continuing.'),
        );
        return;
      }
      store.put(record);
    };
  });
  state.meta = record;
  return record;
}
export async function createOfflineVault(user, snapshot, passphrase, days = 7) {
  const id = account(user?.id),
    expected = generation(id);
  return serial(id, async () => {
    assertGeneration(id, expected);
    if (![1, 7, 30].includes(Number(days))) fail('Choose a supported retention period.');
    if (await read(id))
      fail('A vault already exists. Unlock and refresh it, or explicitly remove it first.');
    const salt = crypto.getRandomValues(new Uint8Array(16)),
      key = await derive(passphrase, salt);
    assertGeneration(id, expected);
    const meta = {
      v: 1,
      type: 'noise-offline-vault',
      user_id: id,
      salt: b64urlencode(salt),
      iterations: ITERATIONS,
      expires_at: new Date(Date.now() + Number(days) * 86400000).toISOString(),
    };
    const data = validate(
      {
        v: 1,
        user: { id: user.id, username: user.username, display_name: user.display_name },
        rooms: snapshot.rooms,
        messages: snapshot.messages,
        saved_at: snapshot.saved_at,
        outbox: [],
        drafts: {},
      },
      id,
    );
    const state = { key, meta, data, generation: expected };
    await writeVault(state, true);
    assertState(state);
    active.set(id, state);
    return data;
  });
}
export async function unlockOfflineVault(userId, passphrase) {
  const id = account(userId),
    expected = generation(id);
  return serial(id, async () => {
    assertGeneration(id, expected);
    const meta = await read(id);
    if (!meta) fail('No offline vault is saved for this account.');
    if (
      meta.v !== 1 ||
      meta.type !== 'noise-offline-vault' ||
      meta.user_id !== id ||
      meta.iterations !== ITERATIONS ||
      !validExpiry(meta.expires_at) ||
      typeof meta.ct !== 'string' ||
      meta.ct.length > Math.ceil((LIMIT * 4) / 3) + 100
    )
      fail('This offline vault is invalid.');
    if (Date.parse(meta.expires_at) <= Date.now()) {
      await operation('readwrite', (store) => store.delete(id));
      lockOfflineVault(id);
      fail('This vault expired and has been removed. Connect to save a fresh snapshot.');
    }
    const key = await derive(passphrase, b64urldecode(meta.salt, 16));
    let data, clear;
    try {
      clear = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: b64urldecode(meta.iv, 12), additionalData: aad(meta) },
        key,
        b64urldecode(meta.ct),
      );
      data = validate(JSON.parse(decoder.decode(clear)), id);
    } catch {
      fail('The passphrase is incorrect or the vault is damaged.');
    } finally {
      if (clear) new Uint8Array(clear).fill(0);
    }
    assertGeneration(id, expected);
    const state = { key, meta, data, generation: expected };
    assertState(state);
    active.set(id, state);
    return data;
  });
}
export function offlineData(userId) {
  const state = active.get(String(userId));
  if (!state) return null;
  try {
    assertState(state);
    return state.data;
  } catch {
    lockOfflineVault(userId);
    return null;
  }
}
function unlocked(userId) {
  const state = active.get(account(userId));
  if (!state) fail('Unlock your offline vault first.');
  assertState(state);
  return state;
}
export function lockOfflineVault(userId) {
  const id = String(userId);
  active.delete(id);
  generations.set(id, generation(id) + 1);
}
export function lockAllOfflineVaults() {
  for (const id of new Set([...active.keys(), ...mutations.keys()])) lockOfflineVault(id);
}
export async function deleteOfflineVault(userId) {
  const id = account(userId);
  lockOfflineVault(id);
  await serial(id, () => operation('readwrite', (store) => store.delete(id)));
  if (!(await listOfflineVaults()).length) await configureOfflineShell(false).catch(() => {});
}
async function change(userId, callback) {
  const state = unlocked(userId);
  return serial(state.meta.user_id, async () => {
    assertState(state);
    const next = await callback(structuredClone(state.data));
    assertState(state);
    validate(next, state.meta.user_id);
    const old = state.data;
    state.data = next;
    try {
      await writeVault(state);
    } catch (error) {
      state.data = old;
      throw error;
    }
    return state.data;
  });
}
export async function refreshOfflineVault(userId, snapshot) {
  return change(userId, (data) => ({
    ...data,
    rooms: snapshot.rooms,
    messages: snapshot.messages,
    saved_at: snapshot.saved_at,
  }));
}
export async function saveOfflineDraft(userId, roomId, text) {
  if (typeof text !== 'string' || text.length > 16000) fail('Keep drafts under 16,000 characters.');
  await change(userId, (data) => {
    if (!data.rooms.some((room) => room.id === roomId)) fail('Choose a saved room.');
    data.drafts[roomId] = text;
    return data;
  });
}
export async function queueOfflineMessage(userId, roomId, text) {
  let item;
  await change(userId, async (data) => {
    const room = data.rooms.find((room) => room.id === roomId);
    if (!room || typeof text !== 'string' || !text.trim() || text.trim().length > 8000)
      fail('Choose a saved room and a message under 8,000 characters.');
    if (data.outbox.length >= 100)
      fail('The outbox is full. Reconnect and send or remove queued messages.');
    const client_id = crypto.randomUUID(),
      content = text.trim(),
      packet = { client_id, room_id: roomId, parent_id: null };
    if (room.encryption_mode === 'browser-aesgcm-v1')
      packet.e2ee = await sealMessageForRetry(userId, roomId, client_id, null, content);
    else packet.content = content;
    item = {
      ...packet,
      display: content,
      created_at: new Date().toISOString(),
      key_id: room.key_id || null,
    };
    data.outbox.push(item);
    data.drafts[roomId] = '';
    return data;
  });
  return item;
}
export async function removeOfflineMessage(userId, clientId) {
  await change(userId, (data) => {
    data.outbox = data.outbox.filter((item) => item.client_id !== clientId);
    return data;
  });
}
export async function flushOfflineOutbox(userId, api) {
  const state = unlocked(userId),
    id = state.meta.user_id;
  if (flushing.has(id)) fail('This outbox is already sending.');
  flushing.add(id);
  try {
    const result = await api('/api/rooms'),
      rooms = new Map(result.rooms.filter((room) => room.is_member).map((room) => [room.id, room]));
    let sent = 0;
    for (const item of [...state.data.outbox]) {
      const session = await api('/api/session');
      assertState(state);
      if (active.get(id) !== state || String(session.user?.id) !== id)
        fail('Sign in to this vault’s account before sending.');
      const room = rooms.get(item.room_id);
      if (!room)
        fail('A queued room is no longer available. Remove its queued message to continue.');
      if (
        (room.key_id || null) !== item.key_id ||
        Boolean(item.e2ee) !== (room.encryption_mode === 'browser-aesgcm-v1')
      )
        fail('The room encryption changed. Remove this queued message and compose again.');
      if (!state.data.outbox.some((queued) => queued.client_id === item.client_id)) continue;
      await api(`/api/rooms/${encodeURIComponent(item.room_id)}/messages`, {
        method: 'POST',
        data: {
          client_id: item.client_id,
          parent_id: null,
          ...(item.e2ee ? { e2ee: item.e2ee } : { content: item.content }),
        },
      });
      await removeOfflineMessage(id, item.client_id);
      sent++;
    }
    return sent;
  } finally {
    flushing.delete(id);
  }
}
export async function configureOfflineShell(enabled) {
  if (!('serviceWorker' in navigator)) fail('This browser cannot prepare the offline workspace.');
  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration) {
    if (!enabled) return true;
    fail('Reload Noise to finish installing offline support.');
  }
  const worker = registration.active || navigator.serviceWorker.controller;
  if (!worker) fail('Reload Noise to finish installing offline support.');
  return new Promise((resolve, reject) => {
    const channel = new MessageChannel(),
      timer = setTimeout(() => {
        channel.port1.close();
        reject(new Error('Offline preparation took too long. Retry while connected.'));
      }, 30000);
    channel.port1.onmessage = (event) => {
      clearTimeout(timer);
      channel.port1.close();
      event.data?.ok
        ? resolve(true)
        : reject(new Error(event.data?.error || 'Could not prepare the offline workspace.'));
    };
    worker.postMessage({ type: enabled ? 'ENABLE_OFFLINE_SHELL' : 'DISABLE_OFFLINE_SHELL' }, [
      channel.port2,
    ]);
  });
}
if (typeof window !== 'undefined') window.addEventListener('pagehide', lockAllOfflineVaults);
