import { getRoomSecret, b64urlencode, b64urldecode } from './crypto';
const enc = new TextEncoder();
const aad = (c, k) =>
  enc.encode(
    JSON.stringify([
      'noise-decisions',
      1,
      c.room_id,
      c.kind,
      c.client_id,
      c.sender_id,
      c.parent_id,
      c.revision_id,
      c.board_revision,
      k,
    ]),
  );
async function key(user, room) {
  const secret = await getRoomSecret(user, room);
  if (!secret) throw Error('Import this room’s key to open the decisions board.');
  const bytes = b64urldecode(secret, 32);
  try {
    return await crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
  } finally {
    bytes.fill(0);
  }
}
export function validateDecision(value) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    typeof value.title !== 'string' ||
    !value.title.trim() ||
    value.title.length > 500 ||
    typeof value.assignee !== 'string' ||
    value.assignee.length > 100 ||
    typeof value.due !== 'string' ||
    !(value.due === '' || /^\d{4}-\d{2}-\d{2}$/.test(value.due)) ||
    !['open', 'progress', 'done'].includes(value.status)
  )
    throw Error('This decision has invalid fields.');
  return { title: value.title, assignee: value.assignee, due: value.due, status: value.status };
}
export async function sealDecision(user, room, id, source, revision, value) {
  const context = {
    room_id: room.id,
    kind: 'decision',
    client_id: id,
    sender_id: String(user),
    parent_id: source || null,
    revision_id: crypto.randomUUID(),
    board_revision: revision,
  };
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: aad(context, room.key_id) },
    await key(user, room.id),
    enc.encode(JSON.stringify(validateDecision(value))),
  );
  return {
    v: 1,
    alg: 'A256GCM',
    kid: room.key_id,
    iv: b64urlencode(iv),
    ct: b64urlencode(ct),
    context,
  };
}
export async function openDecision(user, room, row) {
  const e = row.e2ee,
    c = e?.context;
  if (
    !e ||
    e.v !== 1 ||
    e.alg !== 'A256GCM' ||
    e.kid !== room.key_id ||
    c?.room_id !== room.id ||
    c.kind !== 'decision' ||
    c.client_id !== row.id ||
    c.sender_id !== String(row.editor_id) ||
    c.parent_id !== (row.source_message_id || null) ||
    c.board_revision !== row.revision
  )
    throw Error('The decision encryption context could not be verified.');
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: b64urldecode(e.iv, 12), additionalData: aad(c, e.kid) },
    await key(user, room.id),
    b64urldecode(e.ct),
  );
  return validateDecision(JSON.parse(new TextDecoder().decode(plain)));
}
