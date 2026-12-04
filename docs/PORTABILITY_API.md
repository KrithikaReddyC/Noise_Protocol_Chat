# Saved messages and room exports

> Updated November 14, 2026: the Prism private-room encryption, QR, accessibility and demo guide in [PRISM_GUIDE.md](PRISM_GUIDE.md) supersedes earlier visual/encryption assumptions below. Public/legacy rooms retain their previous server-readable behavior.

All conversation endpoints require the current authenticated session and room membership. Mutations also require the existing `X-CSRF-Token`; bookmarks do not grant access to a room.

| Endpoint | Behavior |
| --- | --- |
| `GET /api/saved?limit=50&cursor=…` | Newest saved first. Returns `messages`, visible `total`, `has_more`, `next_cursor`. Cursor is a positive saved-row ID; page size is 1–100. Each message has current canonical fields, `room_name`, `saved_at` and `is_saved`. |
| `PUT /api/messages/:id/saved` | Idempotently saves a nondeleted, currently accessible message for this account. Returns `saved: true` and `message_id`. |
| `DELETE /api/messages/:id/saved` | Idempotently removes this account's bookmark, requiring current room access. Returns `saved: false` and `message_id`. |
| `GET /api/rooms/:id/export?format=json` | Attachment download with schema `noise-room-export`, version `1`, `exported_at`, `scope`, `room`, `message_count`, `messages`. |
| `GET /api/rooms/:id/export?format=markdown` | Readable `.md` transcript with current content, timestamps, reply IDs, reactions and file receipts. |

Canonical message responses, including history, edits and reactions, include the viewer's `is_saved` boolean. The bookmark table stores account/message IDs and its timestamp only. Edits remain current; leaving a room hides its bookmarks, rejoining restores the references, and message deletion removes every bookmark for it. Another account's saved collection is never returned.

Exports use one consistent database read snapshot, cover history beyond the loaded chat page, and do not advance read positions. Deleted messages become tombstones. Edit history, deleted content/file names, invitation codes, email, session secrets, internal encryption metadata and private bookmark state are excluded. File bytes are not embedded; manifests contain size, SHA-256 and relative authorized download links on the originating service.

An export is a **plaintext local copy**. Saving it is outside the service's subsequent access/deletion controls. Its scope text travels with both formats. JSON and Markdown downloads return `Cache-Control: no-store`, a safe generated filename and `X-Export-Message-Count`.

Defaults bound one export to 10,000 messages, 16 MiB serialized data, and at most 1,000 current plus 1,000 legacy reaction records per message. Over-limit rooms return an explicit 413 error; a partial transcript is never presented as complete. Exports allow six requests per account/minute. Saved lists/mutations have their own request limits, and an account may hold up to 5,000 bookmark references. Operator configuration can change these bounds.

## Public install/offline resources

`/manifest.webmanifest`, `/service-worker.js` and `/offline` serve fixed public files from the application static folder. The worker response allows root scope and requires revalidation. Only the exact public icon paths `/static/icons/icon-192.png`, `/static/icons/icon-512.png`, `/static/icons/icon.svg` extend the existing root-static allowlist. The frontend worker is responsible for its public-only cache policy; these routes do not cache private pages, API responses or attachments.

Integration coverage lives in `tests/test_portability.py`: independent accounts, cross-session persistence, ACL revocation/rejoining, deletion, pagination/capacity, additive migration, full >100-message exports, data minimization, download headers, bounds, CSRF/rates and public asset routing.

## Complete file-library paging

`GET /api/rooms/:id/files?limit=100&before=<message seq>` returns `files`, `has_more` and `next_cursor`. The default remains 200; explicit limits are 1–200. Every page requires current membership and excludes deleted attachments. The browser library reads pages, retains filters between visits and offers Refresh. Its 5,000-item room bound produces an explicit error rather than an incomplete list presented as complete. Tests cover over 200 real encrypted-file records, a concurrent late upload, duplicate-free paging, download and revoked access.
