# Browser-encrypted private rooms

> Current feature implementation: the nine workspace capabilities and their limits are documented in [FEATURE_CLICKTHROUGH.md](FEATURE_CLICKTHROUGH.md); [VERIFICATION.md](VERIFICATION.md) records the current checks. Earlier offline/proposal descriptions below are historical.

This mode is additive. Existing rooms and the public Main Room remain
`server-readable`; their history is never silently relabelled or migrated.
New private rooms may select `browser-aesgcm-v1`. Their message bodies, edit
history, reaction sets, original file metadata and file bytes must be encrypted
in the browser before an API request is sent. The server never receives the room
secret. SQLite schema version 4 adds separate ciphertext columns and an encrypted
reaction table while preserving existing rows.

## Security scope

The content cipher is AES-256-GCM with a fresh random 12-byte IV and 128-bit tag.
The client verifies the room key identifier, routing context and authenticated
ciphertext before displaying content. The server validates envelope format and
authorization, but **cannot authenticate or decrypt browser ciphertext**.
An accepted API response therefore does not prove that a recipient can decrypt
the payload. Cryptographic verification happens on the recipient's device.

The model uses one shared secret per room. It is not Signal, MLS, the Double
Ratchet or a per-device identity protocol. It provides no forward secrecy,
automatic key rotation, cryptographic member removal or identity verification.
Someone who obtains the room secret can decrypt ciphertext they have acquired.
Leaving a room removes server access; it cannot revoke a previously shared key
or erase downloaded copies. Keys, plaintext and readable exports remain exposed
to a compromised browser, extension, endpoint or changed application JavaScript.
The application origin and delivered client code must be trusted. Serve the
application over HTTPS in production; localhost is supported for development.

Room names/descriptions, membership, account names, message/reply identifiers,
sender identifiers, timestamps, ciphertext sizes and ciphertext hashes remain
visible to the server. HTTPS protects browser-to-server traffic; the existing
Noise relay can carry opaque message/manifest envelopes as an additional
transport layer. Files use browser HTTP(S), with the existing server
ChaCha20-Poly1305 storage layer wrapping the browser ciphertext at rest.
The server's at-rest key unwraps only browser ciphertext in encrypted rooms.
Legacy plaintext, prior backups and other server-readable rooms are outside this
mode's confidentiality guarantee.

Large envelopes exceed the legacy Noise relay's 32,000-byte text cap after
base64 encoding. The API relays them as numbered, independently acknowledged
opaque fragments of at most 24,000 characters, with a shared envelope digest.
Every fragment must succeed before the complete envelope is saved. Transport
details report the fragment count; their byte/nonce/hex receipt describes the
last fragment, not a separately encrypted browser-to-browser session.

## Room creation and capability discovery

`GET /api/session` advertises `security.mode: "per-room"`,
`security.browser_e2ee: true`, `security.supported_room_modes` and
`capabilities.browser_e2ee: "browser-aesgcm-v1"`. Select the mode using the
canonical room response, not the session's global capability flag.

`POST /api/rooms` accepts:

```json
{
  "name": "Project review",
  "description": "Room metadata is visible to the server",
  "visibility": "private",
  "encryption_mode": "browser-aesgcm-v1",
  "key_id": "<64 lowercase hexadecimal SHA-256 characters>"
}
```

The client generates a cryptographically random 32-byte room secret and computes
`key_id = lowercaseHex(SHA256(secret))`. Only that commitment goes to the API.
The room ID is allocated by the server. Store/associate the secret locally after
receiving the room response. Public encrypted rooms, unknown modes, invalid key
identifiers and key identifiers attached to server-readable rooms are rejected
with HTTP 400. Encryption mode cannot be changed through the API.

Invitation membership and key possession are separate. Joining a private room
requires its invitation code, and reading encrypted content additionally requires
the room secret. A share link may carry the secret in its URL fragment: fragments
are handled by the client and must never be copied into API parameters or logs.

## Ciphertext envelope

Only these exact envelope and context fields are accepted:

```json
{
  "v": 1,
  "alg": "A256GCM",
  "kid": "<room.key_id>",
  "iv": "<unpadded canonical base64url of 12 bytes>",
  "ct": "<unpadded canonical base64url of ciphertext including the 16-byte tag>",
  "context": {
    "room_id": "<server room ID>",
    "kind": "message",
    "client_id": "<request ID>",
    "sender_id": "<authenticated user ID converted to a string>",
    "parent_id": null,
    "revision_id": "<fresh canonical UUID>"
  }
}
```

`kind` is `message`, `file` or `reaction`, according to the endpoint. The API
binds context to the authorized room, current account, request identifier, reply
reference and operation. Request IDs match `[A-Za-z0-9_.-]{1,100}`; UUIDs are
recommended. A reply reference is null or an existing same-room message ID.
Every edit gets a fresh IV and revision ID; the API also rejects their reuse
within a message's edit history. Clients must never reuse an IV under the same
key, including across messages, files and reaction updates.

The exact UTF-8 additional authenticated data is `JSON.stringify` of this array:

```javascript
['noise-e2ee', 1, room_id, kind, client_id, String(sender_id),
 parent_id || null, revision_id, kid]
```

AAD ordering and the explicit null are significant. Store the complete envelope
for retries. The server serializes it canonically for equality comparisons;
object key order does not change idempotency.

`ct` must decode to 16–65,536 bytes, so the maximum encrypted plaintext payload is
65,520 bytes including all its JSON fields. Message text is still subject to the
client's advertised 8,000-character limit. The server cannot inspect that text
limit without the secret. Invalid base64url, padding, unsupported algorithms,
extra fields, mismatched context and oversized ciphertext are rejected. A
syntactically valid but cryptographically tampered envelope can only be rejected
when a client attempts authenticated decryption.

## Messages, edits, replies and projections

- `POST /api/rooms/:id/messages` accepts `{e2ee, client_id, parent_id?}`.
  No plaintext `content` field or other extras are accepted in encrypted rooms.
  Exact retries return the existing canonical message with `duplicate: true`;
  reuse of a request ID for different ciphertext or another room returns 409.
- `PATCH /api/messages/:id` accepts `{e2ee}` from its author. The original
  `client_id` and `parent_id` remain bound in each revision. File messages cannot
  be edited. Exact edit retries do not add another version. A concurrent change
  during transport is reported as 409 so the client can refresh before retrying.
- `DELETE /api/messages/:id` remains author-only. Encrypted bodies, encrypted
  revisions and encrypted reactions are removed; a metadata tombstone remains.
  Associated downloads become unavailable and stored file bytes are removed.
- All reads continue to require current room membership. Knowing a room/message
  ID, invitation code or room key alone does not bypass server authorization.

Canonical messages expose `encryption_mode`, `key_id`, `e2ee`, `room_id`,
`client_id`, `sender_id` and `parent_id`; protected `content` is an empty string.
Their reply-parent projection and encrypted edit-history entries carry the same
decryption context. These fields also appear in room previews, Saved messages,
file-library entries and message pagination. A deleted message has `e2ee: null`
and a server-generated deletion label. The old `encryption` object describes
transport, not proof of browser content decryption.

## Encrypted reactions

`PUT /api/messages/:id/reactions/encrypted` accepts `{e2ee}`. Use
`context.kind = "reaction"`, `context.client_id = message.id` and
`context.parent_id = null`. The browser encrypts the current account's complete
emoji set, including an empty set to remove its reactions. This avoids leaking
individual emoji names through request paths, database columns or API responses.
Each update replaces that account's prior envelope; other members' sets remain.

The canonical `encrypted_reactions` array contains
`{sender_id, sender, e2ee}`. The plaintext `reactions` object is empty. Legacy
plaintext reaction endpoints reject protected rooms, and the encrypted endpoint
rejects server-readable rooms. All existing CSRF, rate-limit, membership and
deleted-message checks still apply.

## Encrypted file uploads and downloads

`POST /api/rooms/:id/files` uses multipart fields:

- `file`: browser ciphertext bytes with filename exactly `payload.bin` and MIME
  `application/octet-stream`;
- `client_id`: the stable upload request ID;
- `e2ee`: JSON-encoded envelope with `kind: "file"`, the same `client_id` and
  `parent_id: null`. It holds the encrypted file manifest.

Original filename, original MIME, plaintext hash and decryption material belong
inside the browser-encrypted manifest. They must not appear in other multipart
fields. Additional form fields/files and plaintext-style upload filenames are
rejected. Maximum file ciphertext length is 20 MiB + 16 bytes, allowing a 20 MiB
plaintext file plus its authentication tag. Existing per-user and total storage
quotas apply to stored ciphertext size, serialized under a write transaction.

The current client encrypts manifest plaintext shaped as
`{content: "Shared an encrypted file", file: {filename, mime_type, size, sha256,
key, iv}}`. Here `size` and `sha256` describe plaintext, `key` is a fresh
base64url-encoded 32-byte file key, and `iv` is its fresh 12-byte IV. The binary
file's AES-GCM AAD is UTF-8 `JSON.stringify(['noise-file', 1, room.id,
uploadClientId, String(userId)])`. The recipient authenticates/decrypts locally
and verifies the plaintext hash and size; the server sees none of those fields.

The resulting file message has an empty body and the manifest envelope in
`e2ee`. Its generic `file_info` contains `filename: "payload.bin"`,
`mime_type: "application/octet-stream"`, ciphertext `size`, `browser_encrypted:
true`, `encryption_mode`, authenticated download URLs and `ciphertext_sha256`.
For compatibility, `sha256` is also the **ciphertext hash**, never the original
file hash. The hash is an idempotency/integrity receipt, not a substitute for
AES-GCM authentication.

An exact retry requires identical manifest and binary ciphertext. Changing
either under the same request ID yields 409. Downloads require membership and
return opaque ciphertext as an attachment, even with `?inline=1`. Image previews
must be decrypted and rendered locally; the server never previews encrypted
files. Do not call legacy plaintext file helpers for a protected room.

## Search and exports

The server search endpoint explicitly searches only `server-readable` rooms. It
returns `encrypted_content_searched: false` and a scope explaining that encrypted
content must be searched locally. It never indexes or searches envelope bytes.

`GET /api/rooms/:id/export?format=json` creates a complete, bounded, consistent
ciphertext snapshot under the existing `noise-room-export` version-1 wrapper.
Its `room` includes encryption mode and key identifier. Its `messages` contain
canonical message/parent context, ciphertext envelopes, encrypted reactions and
generic file receipts. Transport internals, Saved state and edit history are
excluded. Deleted content is represented only by a tombstone. File bytes and
room secrets are not embedded. Metadata remains readable and the export scope
states this explicitly. Existing message/byte limits return 413 with no partial
archive.

`format=markdown` returns 400 for encrypted rooms. Readable JSON/Markdown exports
must be generated after local decryption in the browser. The browser must make
clear that a readable export contains private content.

## Browser security policy

The same-origin camera policy enables explicit QR scanning without granting
microphone or geolocation access. CSP permits same-origin and blob workers for
the QR decoder fallback (`worker-src 'self' blob:`), while scripts remain
same-origin. Camera use still requires browser permission and a secure context.

## Verification boundaries

`tests/test_e2ee.py` uses clearly labelled synthetic opaque bytes to verify input
format, context binding, ACLs, exact retries, separate ciphertext persistence,
encrypted versions, generic file receipts, reactions, exports, deletion and CSRF.
It does not claim that the server runs client encryption or validates GCM tags.
Browser crypto tests must independently prove encryption/decryption, tamper
rejection, wrong-key and wrong-context failures, and cross-account local use.
