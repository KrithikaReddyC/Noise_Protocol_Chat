import { recordJourneyEvent } from './Journey';
import { startResumableUpload } from './Uploads';
import {
  adoptPendingRoomKey,
  sealPayload,
  sealMessageForRetry,
  openPayload,
  decryptAttachment,
} from './crypto';
const decryptedReceipts = new Set();
let csrf = '';
let account = null;
const rooms = new Map(),
  messages = new Map();
export const isEncryptedRoom = (room) => room?.encryption_mode === 'browser-aesgcm-v1';
export function setCsrf(value) {
  csrf = value || '';
}
export class ApiError extends Error {
  constructor(message, status = 0, errors = {}) {
    super(message);
    this.status = status;
    this.errors = errors;
  }
}
export function currentAccount() {
  return account;
}
function contextFor(message) {
  return {
    room_id: message.room_id,
    kind: message.type === 'file' ? 'file' : 'message',
    client_id: message.client_id,
    sender_id: String(message.sender_id),
    parent_id: message.parent_id || null,
    ...(message.key_id || rooms.get(message.room_id)?.key_id
      ? { key_id: message.key_id || rooms.get(message.room_id)?.key_id }
      : {}),
  };
}
async function registerRoom(room) {
  rooms.set(room.id, room);
  if (account && room.is_member && isEncryptedRoom(room)) {
    try {
      await adoptPendingRoomKey(account.id, room.id, room.key_id);
    } catch (error) {
      room.key_error = error.message;
      try {
        sessionStorage.removeItem('noise-e2ee-pending-room-v1:' + room.id);
      } catch {}
    }
  }
}
export async function decodeMessage(raw, { strict = false, cache = true } = {}) {
  if (!raw || typeof raw !== 'object') return raw;
  const message = { ...raw };
  if (isEncryptedRoom(raw) && !raw.e2ee && !raw.deleted) {
    if (strict)
      throw new ApiError('An encrypted message is missing its envelope. No export was downloaded.');
    message.content = 'Encrypted message · verification unavailable';
    message.locked = true;
    if (message.file_info)
      message.file_info = {
        ...message.file_info,
        filename: 'Encrypted attachment',
        encrypted: true,
        locked: true,
      };
  }
  if (raw.e2ee && !raw.deleted) {
    try {
      if (!account) throw new Error('Sign in to unlock this room.');
      const decryptStart = performance.now();
      const payload = await openPayload(account.id, raw.e2ee, contextFor(raw));
      const receiptKey = [account.id, raw.id || raw.message_id, raw.e2ee.context.revision_id].join(
        ':',
      );
      if (!decryptedReceipts.has(receiptKey)) {
        decryptedReceipts.add(receiptKey);
        if (decryptedReceipts.size > 6000)
          decryptedReceipts.delete(decryptedReceipts.values().next().value);
        recordJourneyEvent({
          message_id: raw.id || raw.message_id,
          client_id: raw.client_id,
          room_id: raw.room_id,
          stage: 'browser_decrypted',
          duration_ms: performance.now() - decryptStart,
        });
        let device;
        try {
          device = sessionStorage.getItem('noise-journey-device');
          if (!device) {
            device = crypto.randomUUID();
            sessionStorage.setItem('noise-journey-device', device);
          }
        } catch {}
        if (device && csrf && (raw.id || raw.message_id))
          fetch(
            '/api/messages/' + encodeURIComponent(raw.id || raw.message_id) + '/journey/decrypted',
            {
              method: 'POST',
              credentials: 'same-origin',
              headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
              body: JSON.stringify({ device_id: device }),
            },
          ).catch(() => {});
      }
      message.content = payload.content || '';
      message.encrypted = true;
      message.locked = false;
      if (payload.file && raw.file_info)
        message.file_info = {
          ...raw.file_info,
          filename: payload.file.filename,
          mime_type: payload.file.mime_type,
          size: payload.file.size,
          sha256: payload.file.sha256,
          encrypted: true,
          decrypt_info: { manifest: payload, context: raw.e2ee.context },
        };
    } catch (error) {
      if (strict)
        throw new ApiError(
          'The export cannot be decrypted completely. Check this room’s key before trying again.',
        );
      message.content = 'Encrypted message · unlock this room on this device';
      message.locked = true;
      message.decryption_error = error.message;
      if (message.file_info)
        message.file_info = {
          ...message.file_info,
          filename: 'Encrypted attachment',
          locked: true,
          encrypted: true,
        };
    }
  }
  if (raw.parent) message.parent = await decodeMessage(raw.parent, { strict, cache: false });
  if (raw.edit_history)
    message.edit_history = await Promise.all(
      raw.edit_history.map(async (version) => {
        if (!version.e2ee) return version;
        try {
          const payload = await openPayload(account.id, version.e2ee, contextFor(raw));
          return { ...version, content: payload.content };
        } catch {
          if (strict)
            throw new ApiError('An earlier version cannot be decrypted. No export was downloaded.');
          return {
            ...version,
            content: 'Encrypted version · key unavailable or verification failed',
            locked: true,
          };
        }
      }),
    );
  if (isEncryptedRoom(raw) && raw.encrypted_reactions) {
    message.reactions = {};
    for (const reaction of raw.encrypted_reactions) {
      try {
        const payload = await openPayload(account.id, reaction.e2ee, {
          room_id: raw.room_id,
          kind: 'reaction',
          client_id: raw.id || raw.message_id,
          sender_id: String(reaction.sender_id),
          parent_id: null,
          ...(raw.key_id ? { key_id: raw.key_id } : {}),
        });
        for (const emoji of payload.emojis) (message.reactions[emoji] ||= []).push(reaction.sender);
      } catch {
        if (strict)
          throw new ApiError('A reaction could not be verified. No export was downloaded.');
        message.reactions_unavailable = true;
      }
    }
  }
  if (cache && (message.id || message.message_id)) {
    messages.set(message.id || message.message_id, message);
    if (messages.size > 6000) messages.delete(messages.keys().next().value);
  }
  return message;
}
export async function decodeResponse(result) {
  if (Object.hasOwn(result, 'user')) {
    if (String(account?.id) !== String(result.user?.id)) {
      rooms.clear();
      messages.clear();
    }
    account = result.user;
  }
  if (result.rooms) await Promise.all(result.rooms.map(registerRoom));
  if (result.room) await registerRoom(result.room);
  if (result.rooms)
    result.rooms = await Promise.all(
      result.rooms.map(async (room) => ({
        ...room,
        last_message: await decodeMessage(room.last_message),
      })),
    );
  if (result.room?.last_message)
    result.room = { ...result.room, last_message: await decodeMessage(result.room.last_message) };
  if (result.messages)
    result.messages = await Promise.all(result.messages.map((message) => decodeMessage(message)));
  if (result.files)
    result.files = await Promise.all(result.files.map((message) => decodeMessage(message)));
  if (result.message) result.message = await decodeMessage(result.message);
  return result;
}
async function roomFor(id) {
  if (!rooms.has(id)) await api('/api/rooms');
  const room = rooms.get(id);
  if (!room) throw new ApiError('This room is unavailable. Refresh your rooms and try again.');
  return room;
}
async function outgoing(path, method, data) {
  const send = path.match(/^\/api\/rooms\/([^/?]+)\/messages$/);
  if (send && method === 'POST' && !data.e2ee) {
    const room = await roomFor(decodeURIComponent(send[1]));
    if (isEncryptedRoom(room))
      return {
        path,
        method,
        data: {
          e2ee: await sealMessageForRetry(
            account.id,
            room.id,
            data.client_id,
            data.parent_id || null,
            data.content,
          ),
          client_id: data.client_id,
          parent_id: data.parent_id || null,
        },
      };
  }
  const mutation = path.match(/^\/api\/messages\/([^/?]+)(\/reactions)?$/);
  if (mutation && (method === 'PATCH' || (method === 'POST' && mutation[2]))) {
    const id = decodeURIComponent(mutation[1]);
    let message = messages.get(id);
    if (!message) message = (await api('/api/messages/' + encodeURIComponent(id))).message;
    if (isEncryptedRoom(message) || message.e2ee) {
      if (message.locked || !message.e2ee)
        throw new ApiError('Unlock this room before changing encrypted content.');
      if (mutation[2]) {
        const own = Object.entries(message.reactions || {})
          .filter(([, people]) => people.includes(account.username))
          .map(([emoji]) => emoji);
        const emojis =
          data.action === 'remove'
            ? own.filter((emoji) => emoji !== data.emoji)
            : [...new Set([...own, data.emoji])];
        return {
          path: path + '/encrypted',
          method: 'PUT',
          data: {
            e2ee: await sealPayload(account.id, message.room_id, id, null, { emojis }, 'reaction'),
          },
        };
      }
      return {
        path,
        method,
        data: {
          e2ee: await sealPayload(
            account.id,
            message.room_id,
            message.client_id,
            message.parent_id || null,
            { content: data.content },
          ),
        },
      };
    }
  }
  return { path, method, data };
}
export async function api(path, { method = 'GET', data, signal, timeout = 15000 } = {}) {
  const journeyMatch = method === 'POST' && path.match(/^\/api\/rooms\/([^/?]+)\/messages$/),
    encryptionStart = performance.now(),
    hadEnvelope = Boolean(data?.e2ee);
  // Encryption happens before constructing the request. Failures never fall back to plaintext.
  if (method !== 'GET' && data && !(data instanceof FormData))
    ({ path, method, data } = await outgoing(path, method, data));
  if (journeyMatch && data?.e2ee)
    recordJourneyEvent({
      client_id: data.client_id,
      room_id: decodeURIComponent(journeyMatch[1]),
      stage: hadEnvelope ? 'ciphertext_reused' : 'browser_encrypted',
      duration_ms: performance.now() - encryptionStart,
    });
  const requestStart = performance.now();
  const controller = new AbortController(),
    abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) controller.abort();
  const timer = setTimeout(abort, timeout);
  try {
    const headers = { Accept: 'application/json' },
      options = { method, credentials: 'same-origin', headers, signal: controller.signal };
    if (method !== 'GET') headers['X-CSRF-Token'] = csrf;
    if (data instanceof FormData) options.body = data;
    else if (data !== undefined) {
      headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(data);
    }
    const response = await fetch(path, options),
      result = await response.json().catch(() => ({}));
    if (result.csrf_token) setCsrf(result.csrf_token);
    if (!response.ok || result.success === false)
      throw new ApiError(
        result.message || 'This action could not be completed. Please try again.',
        response.status,
        result.errors || {},
      );
    if (journeyMatch)
      recordJourneyEvent({
        message_id: result.message?.id || result.message?.message_id,
        client_id: data?.client_id,
        room_id: decodeURIComponent(journeyMatch[1]),
        stage: 'api_confirmed',
        duration_ms: performance.now() - requestStart,
      });
    return await decodeResponse(result);
  } catch (error) {
    if (error instanceof ApiError || signal?.aborted) throw error;
    throw new ApiError(
      error.name === 'AbortError'
        ? 'The request took too long. Please try again.'
        : 'Cannot reach Noise. Check your connection and try again.',
    );
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}
export async function uploadFile(path, file, onProgress) {
  const room = await roomFor(decodeURIComponent(path.match(/\/rooms\/([^/]+)/)[1]));
  const form = new FormData();
  if (isEncryptedRoom(room)) {
    return startResumableUpload(account, room, file, onProgress);
  } else form.append('file', file);
  const result = await new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', path);
    xhr.timeout = 120000;
    xhr.setRequestHeader('X-CSRF-Token', csrf);
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
    };
    xhr.onload = () => {
      let result;
      try {
        result = JSON.parse(xhr.responseText);
      } catch {
        reject(new ApiError('The upload response was incomplete. Try again.'));
        return;
      }
      if (xhr.status >= 400 || result.success === false)
        reject(new ApiError(result.message || 'Could not upload this file.', xhr.status));
      else resolve(result);
    };
    xhr.onerror = () =>
      reject(new ApiError('Upload interrupted. Check your connection and retry.'));
    xhr.ontimeout = () => reject(new ApiError('The upload timed out. Try a smaller file.'));
    xhr.send(form);
  });
  return decodeResponse(result);
}
export async function uploadChunk(path, blob, sha256, signal) {
  const controller = new AbortController(),
    abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) controller.abort();
  const timer = setTimeout(abort, 60000);
  try {
    const response = await fetch(path, {
      method: 'PUT',
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/octet-stream',
        'X-CSRF-Token': csrf,
        'X-Chunk-SHA256': sha256,
      },
      body: blob,
      signal: controller.signal,
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result.success === false)
      throw new ApiError(result.message || 'The chunk could not be confirmed.', response.status);
    return result;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}
export function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob),
    anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
export async function downloadAttachment(file) {
  if (file.locked) throw new ApiError('Unlock this room to download its files.');
  if (!file.encrypted) {
    const anchor = document.createElement('a');
    anchor.href = file.url;
    anchor.download = file.filename;
    anchor.click();
    return;
  }
  // decryptAttachment fetches only the opaque bytes and verifies the authenticated manifest.
  saveBlob(await decryptAttachment(file), file.filename);
}
export async function searchLocally(query, signal) {
  const { rooms: available } = await api('/api/rooms', { signal });
  const found = [];
  let scanned = 0,
    locked = 0,
    truncated = false;
  for (const room of available.filter((room) => room.is_member)) {
    let cursor = null,
      count = 0;
    do {
      const page = await api(
        `/api/rooms/${encodeURIComponent(room.id)}/messages?limit=100${cursor ? '&before=' + encodeURIComponent(cursor) : ''}`,
        { signal },
      );
      for (const message of page.messages) {
        scanned++;
        count++;
        if (message.locked) {
          locked++;
          continue;
        }
        if (
          !message.deleted &&
          `${message.content} ${message.file_info?.filename || ''} ${message.sender || ''}`
            .toLocaleLowerCase()
            .includes(query.toLocaleLowerCase())
        )
          found.push({ ...message, room_name: room.name });
      }
      const next = page.has_more ? page.next_cursor : null;
      if (next === cursor && next)
        throw new ApiError('History pagination could not advance. Try again.');
      cursor = next;
      if (count >= 500 || scanned >= 5000) {
        if (cursor) truncated = true;
        break;
      }
    } while (cursor);
    if (scanned >= 5000) {
      truncated = true;
      break;
    }
  }
  return {
    messages: found.sort((a, b) => b.timestamp.localeCompare(a.timestamp)).slice(0, 200),
    scanned,
    locked,
    truncated,
  };
}
