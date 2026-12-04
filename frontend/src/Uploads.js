import { encryptAttachment, openPayload } from './crypto';
import { api, currentAccount, uploadChunk } from './api';
const DB = 'noise-resumable-v1';
let promise;
const active = new Map();
async function db() {
  if (!promise)
    promise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB, 1);
      request.onupgradeneeded = () =>
        request.result.createObjectStore('transfers', { keyPath: 'client_id' });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () =>
        reject(new Error('Cannot save encrypted transfer. Check browser storage.'));
    });
  return promise;
}
async function store(mode, fn) {
  const database = await db();
  return new Promise((resolve, reject) => {
    const tx = database.transaction('transfers', mode);
    let value;
    fn(tx.objectStore('transfers'), (result) => (value = result));
    tx.oncomplete = () => resolve(value);
    tx.onerror = tx.onabort = () => reject(new Error('Cannot update encrypted transfer storage.'));
  });
}
const put = (record) => store('readwrite', (s) => s.put(record));
const remove = (id) => store('readwrite', (s) => s.delete(id));
function changed() {
  window.dispatchEvent(new CustomEvent('noise-transfers-changed'));
}
async function all() {
  return store('readonly', (s, done) => {
    const request = s.getAll();
    request.onsuccess = () => done(request.result);
  });
}
async function digest(blob) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}
export async function listTransfers(userId) {
  const rows = (await all()).filter((row) => String(row.user_id) === String(userId));
  return Promise.all(
    rows.map(async (row) => {
      let filename = 'Encrypted attachment';
      try {
        filename = (await openPayload(userId, row.e2ee, row.e2ee.context)).file.filename;
      } catch {}
      return {
        client_id: row.client_id,
        room_id: row.room_id,
        filename,
        size: row.total_bytes,
        created_at: row.created_at,
        active: active.has(row.client_id),
      };
    }),
  );
}
export function pauseTransfer(id) {
  const controller = active.get(id);
  if (controller) {
    controller.paused = true;
    controller.abort();
  }
  changed();
}
export async function startResumableUpload(user, room, file, onProgress) {
  const encrypted = await encryptAttachment(user.id, room, file, crypto.randomUUID()),
    record = {
      user_id: String(user.id),
      room_id: room.id,
      client_id: encrypted.client_id,
      e2ee: encrypted.e2ee,
      blob: encrypted.blob,
      total_bytes: encrypted.blob.size,
      sha256: await digest(encrypted.blob),
      upload_id: null,
      created_at: new Date().toISOString(),
    };
  await put(record);
  changed();
  return resumeTransfer(user.id, record.client_id, onProgress);
}
export async function resumeTransfer(userId, id, onProgress = () => {}) {
  if (String(currentAccount()?.id) !== String(userId))
    throw new Error('Sign in to this transfer’s account.');
  if (active.has(id)) throw new Error('This transfer is already running.');
  const controller = new AbortController();
  controller.finished = new Promise((resolve) => (controller.finish = resolve));
  active.set(id, controller);
  changed();
  try {
    const record = (await all()).find(
      (row) => row.client_id === id && String(row.user_id) === String(userId),
    );
    if (!record) throw new Error('This saved transfer is unavailable.');
    const check = () => {
      if (controller.signal.aborted || String(currentAccount()?.id) !== String(userId))
        throw new DOMException('Transfer stopped', 'AbortError');
    };
    check();
    let state;
    if (record.upload_id) {
      try {
        state = (
          await api('/api/uploads/' + encodeURIComponent(record.upload_id), {
            signal: controller.signal,
          })
        ).upload;
      } catch (error) {
        if (error.status === 410)
          throw Object.assign(
            new Error(
              'This transfer expired or was cancelled. Remove it, then choose the file again to start a new transfer.',
            ),
            { expired: true },
          );
        if (error.status !== 404) throw error;
        record.upload_id = null;
      }
    }
    if (!record.upload_id) {
      state = (
        await api(`/api/rooms/${encodeURIComponent(record.room_id)}/uploads`, {
          method: 'POST',
          data: {
            client_id: record.client_id,
            e2ee: record.e2ee,
            total_bytes: record.total_bytes,
            sha256: record.sha256,
          },
          signal: controller.signal,
        })
      ).upload;
      record.upload_id = state.id;
      check();
      await put(record);
      check();
    }
    const count = Math.ceil(record.total_bytes / state.chunk_size),
      received = new Set(state.received || []);
    onProgress(Math.round((received.size / count) * 95));
    for (let index = 0; index < count; index++) {
      check();
      if (received.has(index)) continue;
      const chunk = record.blob.slice(
        index * state.chunk_size,
        Math.min((index + 1) * state.chunk_size, record.total_bytes),
      );
      await uploadChunk(
        `/api/uploads/${encodeURIComponent(record.upload_id)}/chunks/${index}`,
        chunk,
        await digest(chunk),
        controller.signal,
      );
      received.add(index);
      onProgress(Math.round((received.size / count) * 95));
    }
    check();
    const result = await api(`/api/uploads/${encodeURIComponent(record.upload_id)}/complete`, {
      method: 'POST',
      data: {},
      signal: controller.signal,
      timeout: 120000,
    });
    await remove(id);
    onProgress(100);
    return result;
  } catch (error) {
    if (controller.paused)
      throw Object.assign(
        new Error('Transfer paused. Resume it from Transfers; the original file is not needed.'),
        { paused: true },
      );
    throw error;
  } finally {
    if (active.get(id) === controller) active.delete(id);
    controller.finish();
    changed();
  }
}
export async function cancelTransfer(userId, id) {
  const running = active.get(id);
  if (running) {
    running.cancelled = true;
    running.abort();
    await running.finished;
  }
  const record = (await all()).find(
    (row) => row.client_id === id && String(row.user_id) === String(userId),
  );
  if (!record) return;
  if (record.upload_id) {
    try {
      await api('/api/uploads/' + encodeURIComponent(record.upload_id), { method: 'DELETE' });
    } catch (error) {
      if (error.status === 409) {
        const status = (await api('/api/uploads/' + encodeURIComponent(record.upload_id))).upload;
        if (status.status !== 'complete') throw error;
      } else if (![404, 410].includes(error.status)) throw error;
    }
  }
  await remove(id);
  changed();
}
export function pauseAccountTransfers(userId) {
  listTransfers(userId)
    .then((rows) => rows.forEach((row) => pauseTransfer(row.client_id)))
    .catch(() => {});
}
