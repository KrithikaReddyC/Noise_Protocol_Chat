/**
 * Browser-side shared-room-key encryption. Room keys stay in this origin's
 * per-account IndexedDB vault across logout. Anyone with access to this browser
 * profile or same-origin JavaScript can access them. Recovery exports and invite
 * fragments are bearer secrets: share them only with intended room members.
 *
 * AES-GCM authenticates content and its context, not a person's identity. Shared
 * keys do not provide forward secrecy, cryptographic member revocation, or
 * protection against a compromised application server delivering new JavaScript.
 */

const DATABASE = 'noise-browser-e2ee-v1';
const STORE = 'room_keys';
const PENDING_PREFIX = 'noise-e2ee-pending-room-v1:';
const RETRY_PREFIX = 'noise-e2ee-retry-v1:';
const MAX_PAYLOAD_BYTES = 65536 - 16;
const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_RETRIES = 200;
const ID = /^[A-Za-z0-9_.-]{1,100}$/;
const KEY_ID = /^[a-f0-9]{64}$/;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
const KINDS = new Set(['message', 'file', 'reaction']);
const EMOJIS = new Set(['👍', '❤️', '😂', '😮', '😢', '🙏', '🔥', '👏', '🎉', '✨']);
const MIME = {
  txt: 'text/plain',
  csv: 'text/csv',
  json: 'application/json',
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  mp4: 'video/mp4',
  mp3: 'audio/mpeg',
  zip: 'application/zip',
  '7z': 'application/x-7z-compressed',
};
let databasePromise;
const pendingSeals = new Map();

export class CryptoError extends Error {
  constructor(message, code = 'crypto_error') {
    super(message);
    this.name = 'CryptoError';
    this.code = code;
  }
}

function fail(message, code) {
  throw new CryptoError(message, code);
}
function requireCrypto() {
  if (
    !globalThis.crypto?.subtle ||
    !globalThis.crypto?.getRandomValues ||
    !globalThis.crypto?.randomUUID
  )
    fail(
      'Browser encryption requires HTTPS or localhost and a current browser.',
      'unsupported_browser',
    );
  return globalThis.crypto;
}
function identifier(value, label = 'Encryption context') {
  if (typeof value !== 'string' || !ID.test(value)) fail(`${label} is invalid.`, 'invalid_context');
  return value;
}
function accountId(value) {
  if (
    (typeof value !== 'string' && typeof value !== 'number') ||
    (typeof value === 'number' && (!Number.isSafeInteger(value) || value < 1))
  )
    fail('Sign in before using a room key.', 'invalid_context');
  return identifier(String(value), 'Account');
}
function keyId(value) {
  if (typeof value !== 'string' || !KEY_ID.test(value))
    fail('The room key fingerprint is invalid.', 'invalid_key');
  return value;
}
function parentId(value) {
  return value == null ? null : identifier(value, 'Reply context');
}
function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function hasKeys(value, keys) {
  return (
    isObject(value) &&
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key))
  );
}

export function b64urlencode(value) {
  const bytes =
    value instanceof ArrayBuffer
      ? new Uint8Array(value)
      : ArrayBuffer.isView(value)
        ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
        : null;
  if (!bytes) fail('Expected binary encryption data.', 'invalid_encoding');
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 32768)
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768));
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

export function b64urldecode(value, expectedLength) {
  if (
    typeof value !== 'string' ||
    !/^[A-Za-z0-9_-]*$/.test(value) ||
    value.length % 4 === 1 ||
    value.length > 32 * 1024 * 1024 ||
    (expectedLength !== undefined && value.length !== Math.ceil((expectedLength * 4) / 3))
  )
    fail('The encrypted data encoding is invalid.', 'invalid_encoding');
  let bytes;
  try {
    const binary = atob(
      value.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - (value.length % 4)) % 4),
    );
    bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  } catch {
    fail('The encrypted data encoding is invalid.', 'invalid_encoding');
  }
  // Reject non-canonical unused trailing bits as well as padding/standard base64.
  if (
    b64urlencode(bytes) !== value ||
    (expectedLength !== undefined && bytes.length !== expectedLength)
  )
    fail('The encrypted data has an invalid length or encoding.', 'invalid_encoding');
  return bytes;
}

async function sha256(bytes) {
  return [...new Uint8Array(await requireCrypto().subtle.digest('SHA-256', bytes))]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}
async function secretId(secret) {
  const bytes = b64urldecode(secret, 32);
  try {
    return await sha256(bytes);
  } finally {
    bytes.fill(0);
  }
}
async function importAES(secret) {
  const bytes = b64urldecode(secret, 32);
  try {
    return await requireCrypto().subtle.importKey('raw', bytes, 'AES-GCM', false, [
      'encrypt',
      'decrypt',
    ]);
  } finally {
    bytes.fill(0);
  }
}

export async function createRoomKey() {
  const bytes = requireCrypto().getRandomValues(new Uint8Array(32));
  try {
    return { secret: b64urlencode(bytes), key_id: await sha256(bytes) };
  } finally {
    bytes.fill(0);
  }
}

export function keyFingerprint(value) {
  return keyId(value).toUpperCase().match(/.{4}/g).join(' ');
}

function openDatabase() {
  if (!globalThis.indexedDB)
    return Promise.reject(
      new CryptoError(
        'This browser cannot store room keys. Enable browser storage.',
        'storage_unavailable',
      ),
    );
  if (!databasePromise) {
    databasePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DATABASE, 1);
      request.onupgradeneeded = () => {
        const store = request.result.createObjectStore(STORE, { keyPath: 'slot' });
        store.createIndex('user_id', 'user_id');
      };
      request.onerror = () =>
        reject(
          new CryptoError(
            'Room key storage is unavailable. Check browser storage settings.',
            'storage_unavailable',
          ),
        );
      request.onblocked = () =>
        reject(
          new CryptoError(
            'Close other Noise tabs to update room key storage.',
            'storage_unavailable',
          ),
        );
      request.onsuccess = () => {
        const database = request.result;
        database.onversionchange = () => {
          database.close();
          databasePromise = undefined;
        };
        resolve(database);
      };
    }).catch((error) => {
      databasePromise = undefined;
      throw error;
    });
  }
  return databasePromise;
}

async function vaultOperation(mode, operation) {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    let transaction;
    let value;
    let operationError;
    try {
      transaction = database.transaction(STORE, mode);
      operation(
        transaction.objectStore(STORE),
        (result) => {
          value = result;
        },
        (error) => {
          operationError = error;
          transaction.abort();
        },
      );
    } catch {
      reject(new CryptoError('Room key storage is unavailable.', 'storage_unavailable'));
      return;
    }
    transaction.oncomplete = () => resolve(value);
    transaction.onabort = transaction.onerror = () =>
      reject(
        operationError ||
          new CryptoError(
            'Could not save or read this room key. Check browser storage.',
            'storage_unavailable',
          ),
      );
  });
}

function keysChanged(userId, roomId) {
  if (typeof window !== 'undefined')
    window.dispatchEvent(
      new CustomEvent('noise-keys-changed', { detail: { user_id: userId, room_id: roomId } }),
    );
}

export async function storeRoomKey(userId, roomId, secret, expectedKeyId) {
  const user = accountId(userId);
  identifier(roomId, 'Room');
  const fingerprint = await secretId(secret);
  if (expectedKeyId !== undefined && fingerprint !== keyId(expectedKeyId))
    fail(
      'This key does not match the room fingerprint. Ask a member for the correct key.',
      'key_mismatch',
    );
  const result = await vaultOperation('readwrite', (store, done, abort) => {
    const slot = JSON.stringify([user, roomId]);
    const request = store.get(slot);
    request.onsuccess = () => {
      const existing = request.result;
      if (existing && (existing.key_id !== fingerprint || existing.secret !== secret)) {
        abort(
          new CryptoError(
            'A different key is already saved for this room. Explicitly forget it before replacing it.',
            'key_conflict',
          ),
        );
        return;
      }
      const record = existing || {
        slot,
        user_id: user,
        room_id: roomId,
        secret,
        key_id: fingerprint,
        created_at: new Date().toISOString(),
      };
      if (!existing) store.put(record);
      done({ room_id: roomId, key_id: fingerprint, created_at: record.created_at });
    };
  });
  keysChanged(user, roomId);
  return result;
}

export async function getRoomSecret(userId, roomId) {
  const user = accountId(userId);
  identifier(roomId, 'Room');
  const record = await vaultOperation('readonly', (store, done) => {
    const request = store.get(JSON.stringify([user, roomId]));
    request.onsuccess = () => done(request.result);
  });
  if (!record) return null;
  if ((await secretId(record.secret)) !== record.key_id)
    fail('The saved room key is damaged. Restore your recovery key.', 'invalid_key');
  return record.secret;
}

export async function forgetRoomKey(userId, roomId) {
  const user = accountId(userId);
  identifier(roomId, 'Room');
  await vaultOperation('readwrite', (store) => store.delete(JSON.stringify([user, roomId])));
  keysChanged(user, roomId);
}

export async function listRoomKeys(userId) {
  const user = accountId(userId);
  return vaultOperation('readonly', (store, done) => {
    const request = store.index('user_id').getAll(user);
    request.onsuccess = () =>
      done(
        request.result.map(({ room_id, key_id, created_at }) => ({ room_id, key_id, created_at })),
      );
  });
}

export async function exportRoomKey(userId, roomId) {
  const secret = await getRoomSecret(userId, roomId);
  if (!secret)
    fail('The key for this room is not on this browser. Import a room key first.', 'key_missing');
  return { v: 1, type: 'noise-room-key', room_id: roomId, secret, key_id: await secretId(secret) };
}

export async function importRoomKey(userId, roomId, recovery, expectedKeyId) {
  let value = recovery;
  if (typeof value === 'string' && value.trim().startsWith('{')) {
    try {
      value = JSON.parse(value);
    } catch {
      fail('This recovery key file is invalid.', 'invalid_key');
    }
  }
  if (isObject(value)) {
    if (
      !hasKeys(value, ['v', 'type', 'room_id', 'secret', 'key_id']) ||
      value.v !== 1 ||
      value.type !== 'noise-room-key' ||
      value.room_id !== roomId
    )
      fail(
        'This recovery key belongs to a different room or has an unsupported format.',
        'invalid_key',
      );
    const fingerprint = await secretId(value.secret);
    if (fingerprint !== keyId(value.key_id))
      fail('This recovery key file is damaged.', 'invalid_key');
    value = value.secret;
  }
  return storeRoomKey(userId, roomId, value, expectedKeyId);
}

function session() {
  try {
    if (!globalThis.sessionStorage) throw new Error();
    return globalThis.sessionStorage;
  } catch {
    fail(
      'Browser session storage is unavailable. Enable storage before continuing.',
      'storage_unavailable',
    );
  }
}
function writeSession(storageKey, value) {
  try {
    session().setItem(storageKey, JSON.stringify(value));
  } catch {
    fail(
      'Could not safely keep this operation for retry. Free browser storage and try again.',
      'storage_unavailable',
    );
  }
}

/** Call at bootstrap, before authentication redirects; never send fragments to an API. */
export function captureRoomKeyFragment() {
  if (typeof window === 'undefined' || !window.location.hash) return null;
  const params = new URLSearchParams(window.location.hash.slice(1));
  if (!params.has('key')) return null;
  // Remove even malformed secrets from the visible URL and current history entry.
  window.history.replaceState(
    window.history.state,
    '',
    window.location.pathname + window.location.search,
  );
  if (params.getAll('key').length !== 1 || params.getAll('room').length > 1)
    fail('This room invitation contains an invalid key.', 'invalid_key');
  const room = params.get('room') || new URLSearchParams(window.location.search).get('room');
  identifier(room, 'Invitation room');
  const secret = params.get('key');
  b64urldecode(secret, 32).fill(0);
  const storage = session();
  const pending = Object.keys(storage).filter((key) => key.startsWith(PENDING_PREFIX));
  if (pending.length >= 20 && !storage.getItem(PENDING_PREFIX + room))
    fail(
      'Too many pending room invitations. Finish joining an earlier invitation first.',
      'storage_unavailable',
    );
  writeSession(PENDING_PREFIX + room, {
    v: 1,
    room_id: room,
    secret,
    captured_at: new Date().toISOString(),
  });
  return { room_id: room };
}

/** The caller MUST verify current-account membership before adopting an invite key. */
export async function adoptPendingRoomKey(userId, roomId, expectedKeyId) {
  accountId(userId);
  identifier(roomId, 'Room');
  keyId(expectedKeyId);
  const storage = session();
  const raw = storage.getItem(PENDING_PREFIX + roomId);
  if (!raw) return false;
  let pending;
  try {
    pending = JSON.parse(raw);
  } catch {
    fail('This pending invitation key is damaged. Reopen the invitation.', 'invalid_key');
  }
  if (pending.v !== 1 || pending.room_id !== roomId)
    fail('This pending invitation key is invalid.', 'invalid_key');
  await storeRoomKey(userId, roomId, pending.secret, expectedKeyId);
  storage.removeItem(PENDING_PREFIX + roomId);
  return true;
}

function validateContext(context) {
  if (!hasKeys(context, ['room_id', 'kind', 'client_id', 'sender_id', 'parent_id', 'revision_id']))
    fail('The encrypted content context is invalid.', 'invalid_context');
  identifier(context.room_id, 'Room');
  identifier(context.client_id, 'Request');
  identifier(context.sender_id, 'Sender');
  if (
    !KINDS.has(context.kind) ||
    !UUID.test(context.revision_id) ||
    !(context.parent_id === null || typeof context.parent_id === 'string')
  )
    fail('The encrypted content context is invalid.', 'invalid_context');
  parentId(context.parent_id);
  if (context.kind !== 'message' && context.parent_id !== null)
    fail('The encrypted content has an invalid reply context.', 'invalid_context');
  return context;
}

function additionalData(context, kid) {
  return encoder.encode(
    JSON.stringify([
      'noise-e2ee',
      1,
      context.room_id,
      context.kind,
      context.client_id,
      context.sender_id,
      context.parent_id || null,
      context.revision_id,
      kid,
    ]),
  );
}

function validateEnvelope(envelope, expectedContext) {
  if (
    !hasKeys(envelope, ['v', 'alg', 'kid', 'iv', 'ct', 'context']) ||
    envelope.v !== 1 ||
    envelope.alg !== 'A256GCM'
  )
    fail('This encrypted content uses an invalid or unsupported format.', 'invalid_envelope');
  keyId(envelope.kid);
  validateContext(envelope.context);
  if (typeof envelope.ct !== 'string' || envelope.ct.length > Math.ceil((65536 * 4) / 3))
    fail('This encrypted content exceeds the supported size.', 'invalid_envelope');
  const iv = b64urldecode(envelope.iv, 12);
  const ciphertext = b64urldecode(envelope.ct);
  if (ciphertext.length < 17 || ciphertext.length > 65536)
    fail('This encrypted content has an invalid size.', 'invalid_envelope');
  if (expectedContext !== undefined) {
    if (!isObject(expectedContext))
      fail('The expected encryption context is invalid.', 'invalid_context');
    for (const [field, expected] of Object.entries(expectedContext)) {
      const actual = field === 'kid' || field === 'key_id' ? envelope.kid : envelope.context[field];
      if (
        ![
          'room_id',
          'kind',
          'client_id',
          'sender_id',
          'parent_id',
          'revision_id',
          'kid',
          'key_id',
        ].includes(field) ||
        actual !== expected
      )
        fail(
          'This encrypted content does not match its room, sender, or message.',
          'context_mismatch',
        );
    }
  }
  return { iv, ciphertext };
}

function fileMetadata(file) {
  if (!hasKeys(file, ['filename', 'mime_type', 'size', 'sha256', 'key', 'iv']))
    fail('The encrypted file manifest is invalid.', 'invalid_payload');
  const { extension } = safeFilename(file.filename);
  if (
    file.mime_type !== MIME[extension] ||
    !Number.isSafeInteger(file.size) ||
    file.size < 1 ||
    file.size > MAX_FILE_BYTES ||
    typeof file.sha256 !== 'string' ||
    !KEY_ID.test(file.sha256)
  )
    fail('The encrypted file metadata is invalid.', 'invalid_payload');
  b64urldecode(file.key, 32).fill(0);
  b64urldecode(file.iv, 12);
  return file;
}

function validatePayload(payload, kind) {
  if (kind === 'message') {
    if (
      !hasKeys(payload, ['content']) ||
      typeof payload.content !== 'string' ||
      !payload.content.trim() ||
      payload.content.length > 8000
    )
      fail('Use a message with 1 to 8,000 characters.', 'invalid_payload');
  } else if (kind === 'reaction') {
    if (
      !hasKeys(payload, ['emojis']) ||
      !Array.isArray(payload.emojis) ||
      payload.emojis.length > EMOJIS.size ||
      payload.emojis.some((emoji) => !EMOJIS.has(emoji)) ||
      new Set(payload.emojis).size !== payload.emojis.length
    )
      fail('The encrypted reactions are invalid.', 'invalid_payload');
  } else if (kind === 'file') {
    if (!hasKeys(payload, ['content', 'file']) || payload.content !== 'Shared an encrypted file')
      fail('The encrypted file manifest is invalid.', 'invalid_payload');
    fileMetadata(payload.file);
  } else fail('This encrypted content type is unsupported.', 'invalid_payload');
  return payload;
}

export async function sealPayload(
  userId,
  roomId,
  clientId,
  replyId,
  payload,
  kind = 'message',
  senderId = userId,
) {
  const user = accountId(userId);
  const context = validateContext({
    room_id: roomId,
    kind,
    client_id: clientId,
    sender_id: accountId(senderId),
    parent_id: parentId(replyId),
    revision_id: requireCrypto().randomUUID(),
  });
  validatePayload(payload, kind);
  const plain = encoder.encode(JSON.stringify(payload));
  if (plain.length > MAX_PAYLOAD_BYTES)
    fail('This encrypted content is too large.', 'invalid_payload');
  const secret = await getRoomSecret(user, roomId);
  if (!secret)
    fail(
      'The key for this room is not on this browser. Import the room key to send or read messages.',
      'key_missing',
    );
  const kid = await secretId(secret);
  const iv = requireCrypto().getRandomValues(new Uint8Array(12));
  try {
    const ciphertext = await requireCrypto().subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: additionalData(context, kid), tagLength: 128 },
      await importAES(secret),
      plain,
    );
    return {
      v: 1,
      alg: 'A256GCM',
      kid,
      iv: b64urlencode(iv),
      ct: b64urlencode(ciphertext),
      context,
    };
  } finally {
    plain.fill(0);
  }
}

/** expectedContext should come from the canonical API record, never just its envelope. */
export async function openPayload(userId, envelope, expectedContext) {
  const user = accountId(userId);
  const { iv, ciphertext } = validateEnvelope(envelope, expectedContext);
  const secret = await getRoomSecret(user, envelope.context.room_id);
  if (!secret)
    fail(
      'The key for this room is not on this browser. Import the room key to read its encrypted content.',
      'key_missing',
    );
  if ((await secretId(secret)) !== envelope.kid)
    fail(
      'The saved key does not match this encrypted room. Restore the correct room key.',
      'key_mismatch',
    );
  let plaintext;
  try {
    plaintext = new Uint8Array(
      await requireCrypto().subtle.decrypt(
        {
          name: 'AES-GCM',
          iv,
          additionalData: additionalData(envelope.context, envelope.kid),
          tagLength: 128,
        },
        await importAES(secret),
        ciphertext,
      ),
    );
  } catch {
    fail(
      'Encrypted content could not be verified. It may be damaged or belong to another context.',
      'decrypt_failed',
    );
  }
  try {
    if (plaintext.length > MAX_PAYLOAD_BYTES)
      fail('This encrypted content is too large.', 'invalid_payload');
    return validatePayload(JSON.parse(decoder.decode(plaintext)), envelope.context.kind);
  } catch (error) {
    if (error instanceof CryptoError) throw error;
    fail('The decrypted content has an invalid format.', 'invalid_payload');
  } finally {
    plaintext.fill(0);
  }
}

function retryKey(user, clientId) {
  return RETRY_PREFIX + JSON.stringify([user, clientId]);
}
function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

export async function sealMessageForRetry(userId, roomId, clientId, replyId, content) {
  const user = accountId(userId);
  identifier(roomId, 'Room');
  identifier(clientId, 'Request');
  const parent = parentId(replyId);
  validatePayload({ content }, 'message');
  const storageKey = retryKey(user, clientId);
  const input = JSON.stringify([roomId, clientId, parent, content]);
  const existing = pendingSeals.get(storageKey);
  if (existing) {
    if (existing.input !== input)
      fail(
        'This send request already belongs to different content. Start a new message.',
        'retry_conflict',
      );
    return clone(await existing.promise);
  }
  const promise = (async () => {
    const hash = await sha256(encoder.encode(input));
    const storage = session();
    const raw = storage.getItem(storageKey);
    if (raw) {
      let cached;
      try {
        cached = JSON.parse(raw);
      } catch {
        fail(
          'This pending send is damaged. Check the room before sending it again.',
          'retry_corrupt',
        );
      }
      if (cached.v !== 1 || cached.input_hash !== hash)
        fail(
          'This send request already belongs to different content. Start a new message.',
          'retry_conflict',
        );
      const opened = await openPayload(user, cached.envelope, {
        room_id: roomId,
        kind: 'message',
        client_id: clientId,
        sender_id: user,
        parent_id: parent,
      });
      if (opened.content !== content)
        fail('This pending send could not be verified.', 'retry_corrupt');
      return cached.envelope;
    }
    const envelope = await sealPayload(user, roomId, clientId, parent, { content });
    // Prune oldest ciphertexts, never save message plaintext or room secrets.
    const entries = Object.keys(storage)
      .filter((key) => {
        if (!key.startsWith(RETRY_PREFIX)) return false;
        try {
          return JSON.parse(key.slice(RETRY_PREFIX.length))[0] === user;
        } catch {
          return false;
        }
      })
      .map((key) => {
        try {
          return { key, created_at: JSON.parse(storage.getItem(key)).created_at || 0 };
        } catch {
          return { key, created_at: 0 };
        }
      })
      .sort((a, b) => a.created_at - b.created_at);
    while (entries.length >= MAX_RETRIES) storage.removeItem(entries.shift().key);
    writeSession(storageKey, { v: 1, input_hash: hash, created_at: Date.now(), envelope });
    return envelope;
  })();
  pendingSeals.set(storageKey, { input, promise });
  try {
    return clone(await promise);
  } finally {
    if (pendingSeals.get(storageKey)?.promise === promise) pendingSeals.delete(storageKey);
  }
}

export function clearRetryCache(userId) {
  const user = accountId(userId);
  const storage = session();
  for (const key of Object.keys(storage)) {
    if (!key.startsWith(RETRY_PREFIX)) continue;
    try {
      if (JSON.parse(key.slice(RETRY_PREFIX.length))[0] === user) storage.removeItem(key);
    } catch {
      /* Unrelated malformed cache entries cannot expose plaintext. */
    }
  }
}

function safeFilename(filename) {
  if (
    typeof filename !== 'string' ||
    !filename ||
    filename !== filename.trim() ||
    filename.length > 180 ||
    /[\\/\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(filename) ||
    !filename.includes('.')
  )
    fail(
      'Use a filename without paths or control characters, up to 180 characters.',
      'file_invalid',
    );
  const extension = filename.slice(filename.lastIndexOf('.') + 1).toLowerCase();
  if (!Object.hasOwn(MIME, extension))
    fail(
      'This file type is not supported. Choose an image, document, audio, video, or archive.',
      'file_invalid',
    );
  return { filename, extension };
}

function validateFileBytes(bytes, extension) {
  if (bytes.length < 1) fail('This file is empty. Choose a file with content.', 'file_invalid');
  if (bytes.length > MAX_FILE_BYTES)
    fail('This file is too large. Choose a file up to 20 MB.', 'file_too_large');
  const starts = (prefix) => prefix.every((byte, index) => bytes[index] === byte);
  const ascii = (value, offset = 0) =>
    [...value].every((character, index) => bytes[offset + index] === character.charCodeAt(0));
  const zip = () =>
    starts([0x50, 0x4b, 0x03, 0x04]) ||
    starts([0x50, 0x4b, 0x05, 0x06]) ||
    starts([0x50, 0x4b, 0x07, 0x08]);
  const checks = {
    png: () => starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    jpg: () => starts([0xff, 0xd8, 0xff]),
    jpeg: () => starts([0xff, 0xd8, 0xff]),
    gif: () => ascii('GIF87a') || ascii('GIF89a'),
    webp: () => ascii('RIFF') && ascii('WEBP', 8),
    pdf: () => ascii('%PDF-'),
    doc: () => starts([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
    xls: () => starts([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
    docx: zip,
    xlsx: zip,
    zip,
    '7z': () => starts([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]),
    mp4: () => bytes.length >= 12 && ascii('ftyp', 4),
    mp3: () =>
      ascii('ID3') ||
      (bytes.length >= 4 &&
        bytes[0] === 0xff &&
        (bytes[1] & 0xe0) === 0xe0 &&
        (bytes[1] & 0x06) !== 0),
  };
  if (checks[extension] && !checks[extension]())
    fail(
      'The file content does not match its extension. Choose the original file.',
      'file_invalid',
    );
  if (['txt', 'csv', 'json'].includes(extension)) {
    let text;
    try {
      text = decoder.decode(bytes);
    } catch {
      fail('Text, CSV, and JSON files must use UTF-8 text.', 'file_invalid');
    }
    if (/[\u0000-\u0008\u000b\u000e-\u001f\u007f]/.test(text))
      fail('This text file contains unsupported binary content.', 'file_invalid');
    if (extension === 'json') {
      try {
        JSON.parse(text);
      } catch {
        fail('Choose a valid JSON file.', 'file_invalid');
      }
    }
  }
}

function fileAAD(context) {
  return encoder.encode(
    JSON.stringify(['noise-file', 1, context.room_id, context.client_id, context.sender_id]),
  );
}

export async function encryptAttachment(userId, room, file, clientId) {
  const user = accountId(userId);
  if (!isObject(room) || room.encryption_mode !== 'browser-aesgcm-v1')
    fail('Encrypted uploads require an encrypted room.', 'invalid_context');
  identifier(room.id, 'Room');
  identifier(clientId, 'Request');
  keyId(room.key_id);
  const secret = await getRoomSecret(user, room.id);
  if (!secret) fail('Import the room key before sharing encrypted files.', 'key_missing');
  if ((await secretId(secret)) !== room.key_id)
    fail('The saved key does not match this room.', 'key_mismatch');
  if (!file || typeof file.arrayBuffer !== 'function' || !Number.isSafeInteger(file.size))
    fail('Choose a file to share.', 'file_invalid');
  const { filename, extension } = safeFilename(file.name);
  if (file.size > MAX_FILE_BYTES)
    fail('This file is too large. Choose a file up to 20 MB.', 'file_too_large');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const rawKey = requireCrypto().getRandomValues(new Uint8Array(32));
  try {
    if (bytes.length !== file.size)
      fail('The file changed while it was being read. Choose it again.', 'file_invalid');
    validateFileBytes(bytes, extension);
    const iv = requireCrypto().getRandomValues(new Uint8Array(12));
    const fileKey = b64urlencode(rawKey);
    const context = { room_id: room.id, client_id: clientId, sender_id: user };
    const ciphertext = await requireCrypto().subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: fileAAD(context), tagLength: 128 },
      await importAES(fileKey),
      bytes,
    );
    const payload = {
      content: 'Shared an encrypted file',
      file: {
        filename,
        mime_type: MIME[extension],
        size: bytes.length,
        sha256: await sha256(bytes),
        key: fileKey,
        iv: b64urlencode(iv),
      },
    };
    const e2ee = await sealPayload(user, room.id, clientId, null, payload, 'file');
    return {
      blob: new Blob([ciphertext], { type: 'application/octet-stream' }),
      e2ee,
      client_id: clientId,
    };
  } finally {
    bytes.fill(0);
    rawKey.fill(0);
  }
}

async function boundedResponse(response, expectedLength) {
  const length = response.headers.get('Content-Length');
  const encoding = response.headers.get('Content-Encoding');
  // Fetch decompresses HTTP encodings; the authenticated bound applies to bytes
  // exposed by the response stream, not a proxy's compressed wire length.
  if (
    (!encoding || encoding === 'identity') &&
    length !== null &&
    (!/^\d+$/.test(length) || Number(length) !== expectedLength)
  )
    fail('The encrypted file size does not match its manifest.', 'file_integrity_failed');
  if (!response.body) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length !== expectedLength)
      fail('The encrypted file is incomplete.', 'file_integrity_failed');
    return bytes;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > expectedLength) {
        await reader.cancel();
        fail('The encrypted file exceeds its authenticated size.', 'file_integrity_failed');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (total !== expectedLength) fail('The encrypted file is incomplete.', 'file_integrity_failed');
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

export async function decryptAttachment(fileInfo) {
  if (!isObject(fileInfo?.decrypt_info))
    fail('Unlock this encrypted file with its room key first.', 'key_missing');
  const { manifest, context } = fileInfo.decrypt_info;
  validateContext(context);
  if (context.kind !== 'file')
    fail('This encrypted file has an invalid context.', 'invalid_context');
  validatePayload(manifest, 'file');
  const file = manifest.file;
  let url;
  try {
    url = new URL(fileInfo.url, globalThis.location.origin);
  } catch {
    fail('This encrypted file has an invalid download address.', 'download_failed');
  }
  if (
    url.origin !== globalThis.location.origin ||
    !/^\/api\/files\/[A-Za-z0-9_.-]{1,100}$/.test(url.pathname) ||
    url.hash ||
    url.username ||
    url.password
  )
    fail('This encrypted file must be downloaded from this application.', 'download_failed');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 120000);
  let plaintext;
  try {
    const response = await fetch(url, {
      credentials: 'same-origin',
      cache: 'no-store',
      signal: controller.signal,
      headers: { Accept: 'application/octet-stream' },
    });
    if (!response.ok)
      fail(
        'Could not download this encrypted file. Check room access and try again.',
        'download_failed',
      );
    const ciphertext = await boundedResponse(response, file.size + 16);
    try {
      plaintext = new Uint8Array(
        await requireCrypto().subtle.decrypt(
          {
            name: 'AES-GCM',
            iv: b64urldecode(file.iv, 12),
            additionalData: fileAAD(context),
            tagLength: 128,
          },
          await importAES(file.key),
          ciphertext,
        ),
      );
    } catch {
      fail(
        'This encrypted file could not be authenticated. No file was opened.',
        'file_integrity_failed',
      );
    }
    if (plaintext.length !== file.size || (await sha256(plaintext)) !== file.sha256)
      fail(
        'This decrypted file does not match its authenticated checksum. No file was opened.',
        'file_integrity_failed',
      );
    validateFileBytes(plaintext, safeFilename(file.filename).extension);
    return new Blob([plaintext], { type: file.mime_type });
  } catch (error) {
    if (error instanceof CryptoError) throw error;
    fail(
      'The encrypted download was interrupted. Check your connection and try again.',
      'download_failed',
    );
  } finally {
    clearTimeout(timeout);
    plaintext?.fill(0);
  }
}
