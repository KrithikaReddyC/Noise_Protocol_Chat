import {
  b64urlencode as enc,
  b64urldecode as dec,
  exportRoomKey,
  storeRoomKey,
  getRoomSecret,
} from './crypto';
import { api, isEncryptedRoom } from './api';
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
const MAX = 180000;
const iterations = 600000;
const aad = encoder.encode('noise-room-passport:v1:PBKDF2-SHA256:600000:A256GCM');
const random = (size) => crypto.getRandomValues(new Uint8Array(size));
function check(condition, message = 'This recovery package is invalid or unsupported.') {
  if (!condition) throw new Error(message);
}
function parse(raw) {
  check(typeof raw === 'string' && raw.length <= MAX);
  return JSON.parse(raw);
}
async function passKey(passphrase, salt) {
  check(
    typeof passphrase === 'string' && passphrase.length >= 12 && passphrase.length <= 1024,
    'Use a passphrase with 12 to 1,024 characters.',
  );
  const material = await crypto.subtle.importKey(
    'raw',
    encoder.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}
export async function collectRecovery(userId, roomIds) {
  check(
    Array.isArray(roomIds) && roomIds.length > 0 && roomIds.length <= 100,
    'Select between 1 and 100 rooms.',
  );
  const { rooms } = await api('/api/rooms');
  const keys = [];
  for (const id of new Set(roomIds)) {
    const room = rooms.find((room) => room.id === id && room.is_member && isEncryptedRoom(room));
    check(room, 'A selected room is no longer available to this account.');
    const key = await exportRoomKey(userId, id);
    check(key.key_id === room.key_id, 'A selected room fingerprint has changed.');
    keys.push({ ...key, name: room.name });
  }
  return { v: 1, type: 'noise-room-passport-content', keys };
}
export async function encryptPassport(userId, roomIds, passphrase) {
  const payload = await collectRecovery(userId, roomIds);
  const salt = random(16),
    iv = random(12),
    key = await passKey(passphrase, salt);
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: aad },
    key,
    encoder.encode(JSON.stringify(payload)),
  );
  const result = JSON.stringify({
    v: 1,
    type: 'noise-room-passport',
    kdf: 'PBKDF2-SHA256',
    iterations,
    alg: 'A256GCM',
    salt: enc(salt),
    iv: enc(iv),
    ct: enc(ct),
  });
  check(result.length <= MAX, 'Select fewer rooms for this passport.');
  return result;
}
export async function decryptPassport(raw, passphrase) {
  const value = parse(raw);
  check(
    value.v === 1 &&
      value.type === 'noise-room-passport' &&
      value.kdf === 'PBKDF2-SHA256' &&
      value.iterations === iterations &&
      value.alg === 'A256GCM',
  );
  const key = await passKey(passphrase, dec(value.salt, 16));
  try {
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: dec(value.iv, 12), additionalData: aad },
      key,
      dec(value.ct),
    );
    return parse(decoder.decode(plain));
  } catch {
    throw new Error('The passphrase is incorrect or this passport was modified.');
  }
}
export async function previewRecovery(userId, payload) {
  check(
    payload?.v === 1 &&
      payload.type === 'noise-room-passport-content' &&
      Array.isArray(payload.keys) &&
      payload.keys.length > 0 &&
      payload.keys.length <= 100,
  );
  const { rooms } = await api('/api/rooms');
  const seen = new Set();
  const preview = [];
  for (const key of payload.keys) {
    check(
      key?.v === 1 &&
        key.type === 'noise-room-key' &&
        typeof key.room_id === 'string' &&
        !seen.has(key.room_id),
    );
    seen.add(key.room_id);
    const bytes = dec(key.secret, 32);
    const fingerprint = Array.from(
      new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
      (b) => b.toString(16).padStart(2, '0'),
    ).join('');
    bytes.fill(0);
    check(fingerprint === key.key_id, 'A room key fingerprint failed verification.');
    const room = rooms.find(
      (room) => room.id === key.room_id && room.is_member && isEncryptedRoom(room),
    );
    const existing = await getRoomSecret(userId, key.room_id);
    const allowed = !!room && room.key_id === key.key_id && (!existing || existing === key.secret);
    preview.push({
      room_id: key.room_id,
      name: room?.name || 'Unavailable room',
      key_id: key.key_id,
      allowed,
      status: !room
        ? 'Not a current encrypted-room member'
        : room.key_id !== key.key_id
          ? 'Fingerprint mismatch'
          : existing && existing !== key.secret
            ? 'Existing key conflict — explicitly forget it first'
            : existing
              ? 'Already on this device'
              : 'Ready to restore',
    });
  }
  return preview;
}
export async function adoptRecovery(userId, payload, selectedIds) {
  const preview = await previewRecovery(userId, payload);
  check(
    selectedIds.length > 0 &&
      selectedIds.every((id) => preview.some((r) => r.room_id === id && r.allowed)),
    'Select only verified rooms that you currently belong to.',
  );
  for (const id of new Set(selectedIds)) {
    const key = payload.keys.find((key) => key.room_id === id);
    await storeRoomKey(userId, id, key.secret, key.key_id);
  }
}
export async function pairingIdentity() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, [
    'deriveBits',
  ]);
  return {
    privateKey: pair.privateKey,
    publicKey: enc(await crypto.subtle.exportKey('raw', pair.publicKey)),
  };
}
export async function pairingChannel(identity, id, sourceKey, targetKey) {
  check(identity.publicKey === sourceKey || identity.publicKey === targetKey);
  const peer = identity.publicKey === sourceKey ? targetKey : sourceKey;
  const publicKey = await crypto.subtle.importKey(
    'raw',
    dec(peer, 65),
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  );
  const secret = await crypto.subtle.deriveBits(
    { name: 'ECDH', public: publicKey },
    identity.privateKey,
    256,
  );
  const material = await crypto.subtle.importKey('raw', secret, 'HKDF', false, [
    'deriveBits',
    'deriveKey',
  ]);
  new Uint8Array(secret).fill(0);
  const context = encoder.encode(
    JSON.stringify(['noise-device-transfer', 1, id, sourceKey, targetKey]),
  );
  const params = { name: 'HKDF', hash: 'SHA-256', salt: encoder.encode(id), info: context };
  const key = await crypto.subtle.deriveKey(
    params,
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
  const sasBits = new Uint8Array(
    await crypto.subtle.deriveBits(
      { ...params, info: encoder.encode('noise-device-transfer-sas:' + decoder.decode(context)) },
      material,
      64,
    ),
  );
  const sas = Array.from(sasBits, (b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()
    .match(/.{4}/g)
    .join(' ');
  return {
    sas,
    async seal(payload) {
      const iv = random(12);
      return {
        iv: enc(iv),
        ct: enc(
          await crypto.subtle.encrypt(
            { name: 'AES-GCM', iv, additionalData: context },
            key,
            encoder.encode(JSON.stringify(payload)),
          ),
        ),
      };
    },
    async open(envelope) {
      check(envelope.ct.length <= MAX);
      return parse(
        decoder.decode(
          await crypto.subtle.decrypt(
            { name: 'AES-GCM', iv: dec(envelope.iv, 12), additionalData: context },
            key,
            dec(envelope.ct),
          ),
        ),
      );
    },
  };
}
