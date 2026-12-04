# Product click-path audit

Audit date: November 13, 2026. Baseline: `Noise_Protocol_Chat`, commit
`a39358591d7f32525cc0d9b957731bb29eff7b8e`, including the local startup fixes.

This document separates **source findings** from **observed browser results**.
Source findings below describe the original Flask/jQuery implementation, before
the hardening rewrite. They are regression targets, not claims about the final
implementation. Final browser verification should record its actual result in
the checklist rather than treating source inspection as a passed click test.

## Browser evidence recorded so far

| Evidence | Observed result | Scope |
|---|---|---|
| ORIGINAL-LOGIN-001 | A fresh Chrome task tab loaded `/login` and displayed the login/signup tabs, username and password fields, submit button, and back-to-home link. | Page load only; no form was submitted in this audit tab. |

The coordinator owns the remaining live browser checks. A second ECC browser
tool instance encountered a profile lock; the CUA Chrome extension fallback
opened the original login page successfully. No service was restarted or runtime
configuration changed during this audit.

## Original state map

| Store | Writes and resets | Consumers |
|---|---|---|
| Browser `connected` | `/status` controls composer availability. Becoming connected starts polling and clears visible messages; becoming disconnected stops message polling and replaces the transcript. | Composer, attachment button, connection dot, diagnostics. |
| Browser `activeRoom`, URL `?room=`, header text | Room selection updates all three asynchronously. Sending prioritizes URL, then header, then main. Reconnect can overwrite `activeRoom` from backend state. | Message filtering, sending, member polling, uploads, room selection. |
| `ROOM_META`, `ROOM_UNREAD`, `ROOM_SEEN` | All account messages are polled every five seconds, previews/unreads derived, and the entire room list rebuilt. Seen state is memory-only. | Room list, previews, unread badges, room search. |
| Message DOM and `MSG_INFO` | Polling updates rendered bubbles. The action menu reads rendered text from the DOM rather than the original message model. | Replies, edits, history, encryption details. |
| `currentReplyTo`, `currentEditingMessage`, `currentReactingTo`, `window.__msgctx` | Independent globals. Successful send clears reply state; room selection does not. Context-menu state is a snapshot taken before later polling updates. | Message actions and composer. |
| Profile draft | Loading resets from API; swatch choice changes the in-memory draft; successful save applies identity. | Profile dialog, account avatar/name. |
| Reduced-motion setting | `localStorage.noise_reduce_motion` toggles a body class. | Shell animation. |
| Flask session | Login/signup write `account` and a fresh ephemeral `user_id`. Logout saves, removes live room membership, disconnects and clears session. | Authentication, all user operations. |
| `clients[user_id]` | Stores live socket, display username, account, active room and a message-list reference. Connect restores membership but sets active room to main. | Chat APIs and live room membership. |
| `ACCOUNT_STORE[account]` | `{messages, rooms}`. Its message list is aliased directly by every session of the account. Five-second autosave writes JSON; history is trimmed in place to 200. | Persistence, reconnect restoration, all message changes. |
| `CHAT_ROOMS` | Room definitions plus ephemeral session IDs. Create/join/leave mutate membership; cleanup can remove rooms with no saved account membership. | Room list, members, delivery, file destinations. |
| Diagnostics files/processes | Global lock and result files plus background subprocesses and random progress. | Security/performance dialogs and export. |
| TCP `clients` and `chat_rooms` | Independent of Flask room membership and account histories. | Custom chat transport. |

## Source findings to eliminate

### Critical

| ID | Touchpoint and source evidence | Failure or risk | Required correction |
|---|---|---|---|
| AUTH-01 | `POST /connect`, `web_ui/app.py:395`; ownership checks at `:2013` and `:2080` | Caller chooses the chat username. Edit/delete authorization compares that display string with `message.sender`. | Derive identity from the authenticated account and authorize by immutable account ID. |
| FILE-01 | `POST /upload`, `app.py:576`; `GET /files/<filename>`, `:712` | Upload does not validate room membership; downloads explicitly permit any logged-in user with a known filename. | Enforce message/attachment ownership and room authorization on both paths. |
| PREVIEW-01 | `/link_preview`, `app.py:2152` | Arbitrary URLs and redirects are fetched without private-address or response-size restrictions. | Eliminate SSRF; bound requests, redirects, destinations and response size. |
| XSS-01 | `renderParentMessageIndicator`, `message_interactions.js:604`; `displayLinkPreview`, `rich_text.js:217` | Raw parent content and remote metadata enter HTML templates. Rich text fails open if the sanitizer is unavailable. | Use safe rendering, sanitize at one boundary, and fail closed. |
| SESSION-01 | Authentication/routes in `app.py` | No CSRF tokens or login throttling; password changes do not revoke existing sessions. Direct startup uses a shared development secret and enables debug on all interfaces. | Harden sessions, mutations, throttling, startup and credential-change behavior. |

### Functional and state consistency

| ID | Click sequence | Contradictory state or missing transition |
|---|---|---|
| ROOM-01 | Create room → refresh list → auto-join | Independent asynchronous calls can resolve out of order; refresh may overwrite a later selection. |
| ROOM-02 | Open a room already joined → reconnect/status refresh | Backend `join_room` returns early for an existing member without updating `active_room`. The UI and server can disagree. |
| ROOM-03 | Focus a room row → five-second room refresh | Entire-list replacement destroys focus and can invalidate an in-progress click. |
| DRAFT-01 | Send → type another draft → first request fails | The old request restores its text over the new draft. |
| REPLY-01 | Reply in room A → open room B → send | Global reply target remains set, and the backend does not validate parent/room consistency. |
| CONTENT-01 | Send Markdown → open Edit | Action-menu text is taken from rendered DOM, losing the original Markdown source. |
| MULTI-01 | Sign in to the same account in two tabs → deliver or edit | Both sessions alias the same persisted message array. Per-session forwarding/update loops can duplicate messages or edit-history entries. |
| OFFLINE-01 | Recipient logs out → sender edits/deletes/reacts → recipient returns | Updates only traverse currently connected client lists; offline account copies can remain stale. |
| TRANSPORT-01 | Receive a TCP message → browser polling | TCP receive processing prints to stdout. The Flask receiver thread only trims history; browser delivery is a separate in-memory copying path. |
| CONNECTION-01 | Slow/failed connect → five-second retry | No in-flight guard or bounded socket timeout. Retry requests can overlap. A socket outage also blocks access to local stored history. |
| FILE-02 | Upload a file → view encryption details | The original file is saved unchanged; metadata is built from plaintext bytes, MD5, and a random nonce. It must not claim actual file encryption. |
| REPORT-01 | Start security/performance test → progress animation completes | Security passes are hard-coded; performance values are randomized fallback data. Frontend timers can complete before the process does. |
| REPORT-02 | Two accounts start diagnostics | Lock/result files are global and can overwrite or expose another run. |

Transport review additionally found single-`recv` framing assumptions, no bounded
frame length, missing send locks around cipher counters, and plaintext message
logging. Tests of the bundled `noise` library do not validate this separate custom
chat handler. These findings should be covered by transport-specific tests.

## Feature-by-feature browser acceptance checklist

The baseline checklist below now points to the final verification record. **Pass/Fail** must
include an actual browser result, viewport, and evidence or reproduction notes.

| Feature | Actions that must be clicked | Expected final state | Status |
|---|---|---|---|
| Landing/navigation | Open landing, every navigation link, launch/start, back link | Clear product purpose, honest security scope, working links, no fabricated benchmark claims. | See final verification |
| Signup | Empty/invalid fields, duplicate username, valid synthetic account | Field-specific errors, safe submit loading, account created once, chat opens. | See final verification |
| Login | Wrong password, valid credentials, Enter key, expired session | Accessible error and recovery; successful login reaches the intended room; no reconnect loop after 401. | See final verification |
| Connection | Initial connect, temporary server loss, retry | Accurate connected/reconnecting/offline state; history remains readable; no duplicate sockets or draft loss. | See final verification |
| Rooms | Create, cancel, duplicate/invalid name, discover/join, select existing room, back/forward/deep link | Correct room remains selected; history/members/composer use the same room ID. | See final verification |
| Room search | Search a matching room, no-match query, clear | Search remains focused across updates; useful empty state; clearing restores the list. | See final verification |
| Leave room | Leave another room, cancel, confirm, main-room behavior | Safe confirmation, membership updates once, transcript closes appropriately, no send to a left room. | See final verification |
| Members | Open drawer, close, Escape, join/leave in second session | Accurate member display and focus restoration; drawer does not hide navigation on small screens. | See final verification |
| Send | Plain text, identical repeated messages, Unicode/emoji, multiline, Markdown/code | Each successful send appears once with truthful delivery state; Enter/Shift+Enter behave as documented. | See final verification |
| Failed send | Trigger request failure while typing the next draft | Original failed content can be retried; newer draft is preserved. | See final verification |
| Reply | Reply, cancel reply, switch rooms, open parent | Correct original message is identified; no cross-room stale target; missing/deleted parent has a useful label. | See final verification |
| Reactions | Add, remove, change, repeat in another browser | Counts and selected state sync; no duplicate reactors; buttons are keyboard-accessible. | See final verification |
| Edit/history | Open edit, cancel, save, repeated edits, history, Markdown | Original source is editable; history is accurate; author controls only; second browser updates. | See final verification |
| Delete | Cancel/confirm deletion and available undo | Soft deletion is clearly labeled; second browser and subsequent login agree; attachment visibility follows the policy. | See final verification |
| Message information | Open details on sent/received/file messages | Metadata reflects an actual operation and names the trust boundary; no key material or invented encryption labels. | See final verification |
| Files | Open, choose, cancel, upload valid file, invalid type, oversize/error/retry | Labelled chooser, bounded upload, progress/status, no duplicate send, useful recovery. | See final verification |
| Downloads | Download own/received attachment; unrelated account attempts access | Correct bytes/name for allowed recipients, denied access for others, useful missing/deleted-file state. | See final verification |
| Shared-files view | Open, filter rooms, empty state, file link | Accurate file lists, no access to other rooms, working download controls. | See final verification |
| Profile | Open, cancel, change name/color, save, reload | Saved identity persists; unsaved changes are handled intentionally; pending/error states are clear. | See final verification |
| Password | Invalid current password, validation, successful synthetic-account change | Errors remain beside fields; previous sessions are revoked according to policy; new password works. Never change a real user's password during QA. | See final verification |
| Motion/theme | OS reduced motion, app preference, reload, light/dark where supported | Preference persists, animations remain optional, both themes have independent contrast checks. | See final verification |
| Security report | Open, run, rerun, fail path, inspect scope | Executed checks produce real results; no timer-only success or certification claim. | See final verification |
| Performance report | Select protocols/metrics, invalid bounds, run, table/chart/JSON, download | Real bounded job, truthful status and units, accessible table alternative, run-specific exports. | See final verification |
| GIF/media | Open, search, empty/provider-disabled/error, select, cancel | Missing credentials/provider errors are explained; no broken modal or silent spinner; external requests are intentional. | See final verification |
| Link previews | Public page, private/local URL, unavailable page, malicious metadata | Safe, bounded fetching and rendering; no script execution or leaked internal resources. | See final verification |
| Logout/persistence | Logout, refresh/back, login again, restart service | Protected pages cannot be reused after logout; saved history/rooms/files survive as documented. | See final verification |
| Multiple sessions | Two accounts and two sessions of one account | Correct isolation and consistent edits/reactions/deletions; no duplicate history. | See final verification |

## Responsive and accessibility acceptance

- Test 375px portrait, phone landscape, tablet, and 1440px desktop. No horizontal
  page overflow, clipped composer, hidden primary action, or modal outside the viewport.
- At small widths, users can explicitly move between conversation list and chat.
  Back navigation preserves the selected room, draft and reading position.
- Keyboard-only: reach all room rows/actions, open and dismiss menus, complete
  forms, send/reply/react/edit, navigate dialogs, and return focus to the trigger.
- Dialogs trap focus, close through Escape and a labelled button, and do not leave
  hidden focusable controls active. Menus have predictable arrow/escape behavior.
- Check a visible focus indicator, meaningful icon-button names, visible form
  labels, error associations, and polite live status announcements.
- Verify normal-text contrast of at least 4.5:1 and relevant UI contrast of 3:1
  independently for each theme. Confirm status is not communicated by color alone.
- Use comfortable 44px touch targets, spacing between adjacent destructive actions,
  and no essential hover-only controls.
- Check 200% text zoom and 400% reflow; long names, URLs, code, filenames and error
  messages must not push essential controls off-screen.
- With reduced motion enabled, transitions do not delay controls or hide content.
  New-message announcements must not move focus or force the reader to the bottom
  while they are reading older messages.
- Check loading, empty, offline, permission-denied, rate-limited and server-error
  states. Every failure must offer a practical next action.

## Migration invariants

Preserve `users.db`, `chat_data.json`, uploaded files, and `.local/session-secret`.
Legacy messages may already contain duplicate IDs or divergent copies across
accounts. Migration must be idempotent and reconcile latest edits/deletions,
reactions, parent IDs, filenames and timestamps without silently granting ownership.
Use outgoing/outgoing-file copies to infer sender accounts; ambiguous ownership
must not become an editable message for a different account. `created_by` on old
rooms is a session UUID, and old timestamps are naive local ISO strings. Neither
should be treated as an immutable account ID or an unambiguous UTC instant.

## Final verification record

The original acceptance checklist above is superseded by the recorded results in [VERIFICATION.md](VERIFICATION.md). The rewritten application was exercised with two isolated live Chrome accounts, 12 isolated Playwright regression tests, and twelve axe audits. The record distinguishes browser evidence, API/protocol tests, disabled legacy behaviors and untested deployment operations. Real local benchmark and security outputs are retained in `docs/evidence/`.

The subsequent Optical UI follow-up expanded this to **16 browser tests and 14 axe audits**, with pointer depth, motion/effects preferences, Focus mode, scoped dialog dismissal and older-history reactions. Current visual evidence is in `docs/evidence/optical/`; see VERIFICATION.md for the latest scope.


The current Studio pass supersedes the earlier visual counts: **757 Python tests, 32 browser tests and 22 axe audits**. See [STUDIO_CLICK_PATH_AUDIT.md](STUDIO_CLICK_PATH_AUDIT.md) for new features, state-interaction fixes and the actual click matrix, and [VERIFICATION.md](VERIFICATION.md) for current evidence and limitations.

The November 14 Prism pass supersedes Studio visual/encryption assumptions: 793 Python checks, 52 browser tests and 30 axe states; new private rooms encrypt in the browser. See [PRISM_GUIDE.md](PRISM_GUIDE.md), [E2EE_API.md](E2EE_API.md) and [VERIFICATION.md](VERIFICATION.md).
