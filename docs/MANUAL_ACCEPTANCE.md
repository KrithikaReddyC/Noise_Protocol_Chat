# Noise manual acceptance test guide

**First time here? Start with [Try Noise, one small step at a time](START_HERE.md).** It explains the exact clicks in plain language. This page is the deeper reference for failure cases and release checks.

The preview was reachable at **http://localhost:5001** when this guide was prepared. This is a checklist for **your own acceptance run**. Every row in the accompanying result sheet starts **NOT RUN**; earlier automated checks do not mark your manual tests as passed. Recorded automated evidence is in [VERIFICATION.md](VERIFICATION.md).

## Prepare once

1. Use the exact same origin, **http://localhost:5001**, throughout. Do not switch to 127.0.0.1 or another port: that is a different browser key store.
2. Use disposable accounts **A (owner)** and **B (collaborator)** in **separate browser profiles**. Two ordinary tabs are not separate test identities. Choose your own 12+ character test passwords; do not send passwords, passport files/passphrases, full secret invitations or raw room keys in test notes.
3. Create a disposable private room named **CAPSTONE-QA-<date>**. Keep the original invitation privately. Use a second, disposable public room to compare the labelled server-readable behavior.
4. For EACH manual-key/passport/device-pairing recovery test, use a **fresh receiver profile R** signed in as A. It must show protected messages locked BEFORE restoration. A receiver that already has the key is not a valid transfer test. Signing out does not erase keys; do not clear your everyday profile to simulate loss.
5. Open [MANUAL_TEST_RESULTS.csv](MANUAL_TEST_RESULTS.csv) in a spreadsheet or editor and record results. Use the supplied [sample text](qa-fixtures/sample-message.txt), [resumable text](qa-fixtures/resumable-sample.txt), [unsupported file](qa-fixtures/blocked-file.unsupported), and [deliberately invalid PNG](qa-fixtures/invalid-image.png). They contain only harmless synthetic data. Expected hashes are in [SHA256SUMS.txt](qa-fixtures/SHA256SUMS.txt).
6. Start in English. On phone-width layouts, use **Back to rooms** to reach **Workspace tools**. For new features, that button is the main entry point.
7. Keep adequate disk space for browser storage/uploads. Before offline tests, wait until vault preparation succeeds. To simulate disconnection, use **DevTools -> Network -> throttling -> Offline**; restore the normal online setting afterward. Turning off Wi-Fi does not reliably disconnect a localhost server; use the Offline setting instead. Use device mode for 375x812 and 812x375, then separately test real hardware if available. See [Chrome network controls](https://developer.chrome.com/docs/devtools/network/reference/#offline) and [device-mode limitations](https://developer.chrome.com/docs/devtools/device-mode).

## How to score

- **PASS:** You performed the steps, checked the final state, and the stated result holds after reload/another browser where required. Expected rejection of bad input is a PASS.
- **FAIL:** Wrong result, data leak, silent loss, duplicate canonical message/file, missing authorization, unreadable/unreachable controls, or incorrect success state. Record the exact step, expected/actual result, theme, viewport and a redacted screenshot.
- **BLOCKED:** Required server, account, permission, disk space, local voice or physical device unavailable. State what is missing; do not silently mark PASS.
- **N/A:** Explicitly unsupported platform subcheck, with reason. The supported alternative must still be tested.
- **NOT RUN:** Not yet executed. Keep failed and untested cases visible.

For full manual acceptance, every applicable case must pass or have an explicit, justified platform-only N/A. All **Critical** cases are release blockers. Mark the release **not accepted** if any critical security/data-integrity case fails. If a critical case is blocked, acceptance remains incomplete. Record hardware-only speech/camera/OS delivery separately from the functional browser fallbacks. This checklist does not provide independent cryptographic certification.

## Follow this order

**T01–T10:** landing, identity and room setup. **T11–T20:** everyday chat/files/search and accessibility. **T21–T31:** key portability, new collaboration tools and offline/resilience. **T32–T36:** transport experiments, PWA and access/failure checks. **T37 last:** password/session changes.

A successful item on the screen is not enough: check the peer browser, the downloaded file, reload persistence, and the cancellation/error path named below.

## T01 · Landing and navigation

**Priority:** Normal. **Setup:** Signed out.

**Do:** Open /; use Inside Noise, Try a conversation, Try encryption, Sign in and Create a workspace.

**PASS when:** Each action reaches its intended section/page; Back works; no blank view or persistent error.

**Negative/edge check:** Repeat at 375px and 812x375; no horizontal overflow or unreachable controls.

**Your result:** NOT RUN · Notes: ____________________

## T02 · Light/dark matte materials and rendering

**Priority:** Normal. **Setup:** Landing and workspace.

**Do:** Toggle both themes; inspect Main Room, Scan invitation, Share app and dialogs; move pointer over cards/artwork; enable Reduce effects.

**PASS when:** Text stays readable; filled rounded cards retain depth; target does not move away; preferences persist after reload; reduced effects keeps controls usable.

**Negative/edge check:** Phone/coarse pointer or reduced motion may use still artwork; that is expected, not a failure.

**Your result:** NOT RUN · Notes: ____________________

## T03 · Landing sandbox

**Priority:** Normal. **Setup:** Signed out.

**Do:** Send a unique sandbox thought; save it; open Saved; unsave; open Files and download sample notes; reset.

**PASS when:** Thought appears locally; Saved reflects selection; sample file opens; reset restores examples; no real room receives the sandbox text.

**Negative/edge check:** It is temporary and bounded to six thoughts; leaving can reset it. Do not expect permanent history.

**Your result:** NOT RUN · Notes: ____________________

## T04 · Local encryption/tamper experiment

**Priority:** Critical. **Setup:** Signed out; landing Try encryption.

**Do:** Encrypt DEMO-QA-7319; decrypt; alter one byte and decrypt again; remove alteration; seal a fresh packet; reset.

**PASS when:** Original decrypts exactly; altered packet is refused; unaltered packet still opens; fresh packet differs; reset clears demo.

**Negative/edge check:** Refusal on tampering is a PASS. This demo alone does not verify another browser or the Noise relay.

**Your result:** NOT RUN · Notes: ____________________

## T05 · Signup and sign-in validation

**Priority:** Critical. **Setup:** Fresh QA accounts A and B.

**Do:** Create two different usernames with passwords of at least 12 characters; sign in with correct credentials; try a wrong password or duplicate username.

**PASS when:** Valid accounts enter workspace; invalid submissions show an actionable error without creating duplicate accounts or authenticating.

**Negative/edge check:** Use test accounts only; do not share passwords in notes or screenshots.

**Your result:** NOT RUN · Notes: ____________________

## T06 · Profile save/cancel

**Priority:** Normal. **Setup:** A signed in.

**Do:** Settings -> Profile; change display name/avatar; save and reload. Make another change and close/cancel without saving.

**PASS when:** Saved profile appears after reload; cancelled edits do not replace saved values; unsaved-change guard behaves as labelled.

**Negative/edge check:** Optional email is not verified and does not provide automated email recovery.

**Your result:** NOT RUN · Notes: ____________________

## T07 · Public/private rooms and creation draft

**Priority:** Critical. **Setup:** A signed in.

**Do:** Create CAPSTONE-QA-<date> with By invitation. Create a separate public QA room. Start a third creation draft, cancel/keep it as prompted.

**PASS when:** New private room says End-to-end encrypted/key on this device; public room says server-readable; names/descriptions save; cancel does not create a room.

**Negative/edge check:** Main Room/legacy rooms remaining server-readable is expected. Do not use them as proof of browser E2EE.

**Your result:** NOT RUN · Notes: ____________________

## T08 · Invitation, membership and roster

**Priority:** Critical. **Setup:** A owns private QA room; B separate account.

**Do:** A opens Invite to room and copies full secret invitation. B opens it, joins and opens members/details. Exchange messages in both directions.

**PASS when:** Both accounts appear in roster; only intended room is joined; each message reaches the other browser once with correct sender.

**Negative/edge check:** Before joining, B must not retrieve this private room or its files using a copied ordinary room/message link.

**Your result:** NOT RUN · Notes: ____________________

## T09 · Room QR, paste and scanner alternatives

**Priority:** Critical. **Setup:** A and B; private QA invitation.

**Do:** A saves invitation QR. B uses Scan invitation -> Upload QR image -> inspect destination -> Open room. Repeat using pasted full link. Optionally test Start camera.

**PASS when:** QR decodes to the correct same-origin destination; joining/unlocking works; pasted link works; closing scanner stops any active camera.

**Negative/edge check:** Reject javascript/external links. Denied/no camera must leave image and text alternatives usable. Hardware-only scanning can be BLOCKED separately.

**Your result:** NOT RUN · Notes: ____________________

## T10 · Share application QR

**Priority:** Normal. **Setup:** Signed in.

**Do:** Scan invitation is separate: open Share app, download QR and copy Application link. Open that link in another profile.

**PASS when:** Application QR/link opens the app/sign-in flow and does not automatically grant a private-room membership or key.

**Negative/edge check:** A phone cannot open this computer through its own localhost. Physical cross-device testing needs a reachable trusted HTTPS origin.

**Your result:** NOT RUN · Notes: ____________________

## T11 · Composer, Markdown, emoji and newline

**Priority:** Critical. **Setup:** A and B in private QA room.

**Do:** Send CHAT-QA-7319, **bold**, a list and code. Add emoji. Use Shift+Enter, then Enter. Open Formatting help; test an external image only with synthetic content.

**PASS when:** Content arrives once and renders correctly; Shift+Enter adds a line; Enter sends; raw HTML stays inert; external media requires consent.

**Negative/edge check:** GIF provider search may be disabled in protected rooms; trusted links/local attachments are the supported alternative.

**Your result:** NOT RUN · Notes: ____________________

## T12 · Replies, reactions and clipboard

**Priority:** Critical. **Setup:** A and B have sent messages.

**Do:** Reply to an earlier message; open quoted context; add/remove reaction from both accounts; copy message text and link; open link in B.

**PASS when:** Reply refers to correct source; reactions update; copied text matches; link opens correct authorized context; clipboard refusal has a manual alternative.

**Negative/edge check:** An ordinary copied message link must not grant outsider membership or include a room key.

**Your result:** NOT RUN · Notes: ____________________

## T13 · Edit/history/delete ownership

**Priority:** Critical. **Setup:** A and B in QA room.

**Do:** A edits own message; inspect Edit history in both profiles. Check B menu on A message. Delete a separate disposable A message.

**PASS when:** Current text and earlier version are correct; only author can edit/delete; deletion removes active readable content as designed.

**Negative/edge check:** Do not delete real messages. Copies, downloaded exports and backups are not remotely erased.

**Your result:** NOT RUN · Notes: ____________________

## T14 · Room drafts, unread and older history

**Priority:** Critical. **Setup:** Two joined QA rooms; A and B.

**Do:** Type an unsent draft, switch rooms and return; reload. On phone room-list view, B sends; A leaves conversation unopened, then opens it. Use Load earlier messages when present.

**PASS when:** Draft returns to correct room; room-list browsing does not mark hidden chat read; opening chat clears unread appropriately; older page does not duplicate or replace another room history.

**Negative/edge check:** If fewer than one page of history exists, mark older-history subcheck NOT RUN until test history is available.

**Your result:** NOT RUN · Notes: ____________________

## T15 · Personal Saved collection

**Priority:** Critical. **Setup:** A and B in QA room.

**Do:** A saves a message; open Saved, search loaded collection and Open in conversation; unsave; inspect B Saved separately.

**PASS when:** A selection persists after reload, links to actual original and disappears after unsave; A personal save is not added to B collection.

**Negative/edge check:** Deleted/inaccessible originals must not remain readable through Saved. Search covers loaded Saved items, not necessarily every record.

**Your result:** NOT RUN · Notes: ____________________

## T16 · Local message search

**Priority:** Normal. **Setup:** Distinctive sent needle CHAT-QA-7319.

**Do:** Open Search messages or Cmd/Ctrl+Shift+K; search needle, open result and try an absent term.

**PASS when:** Correct context opens even when older than loaded chat window; no-match state is clear; loaded/search bounds are disclosed.

**Negative/edge check:** Search is bounded: 500 recent messages/room, 5,000 overall, 200 results. Searching outside those bounds is not proof of loss.

**Your result:** NOT RUN · Notes: ____________________

## T17 · Attachments and shared-file library

**Priority:** Critical. **Setup:** A and B; supplied sample-message.txt.

**Do:** Attach sample-message.txt by picker and drag/drop; download as B. In Files search name, filter room, sort, refresh and download again. Try blocked-file.unsupported and invalid-image.png.

**PASS when:** Allowed file creates one message and downloads byte-identically; library filters correctly; unsupported extension and fake PNG are refused without a phantom file message.

**Negative/edge check:** 20MiB/file and storage quotas apply. Test an oversized file only if separately prepared; do not upload personal or executable material.

**Your result:** NOT RUN · Notes: ____________________

## T18 · Readable Markdown/JSON export

**Priority:** Critical. **Setup:** QA room has messages, reply, reaction and attachment.

**Do:** Export room -> Markdown, then JSON. Open local files and compare with room contents.

**PASS when:** Available room history and attachment references are accurate; protected room decrypts locally; no room/file decryption keys are exported.

**Negative/edge check:** Readable exports are intentionally plaintext local copies; attachment bytes are separate. A locked/integrity-failing room must not silently produce a misleading readable export.

**Your result:** NOT RUN · Notes: ____________________

## T19 · Command navigation, Focus and in-app guide

**Priority:** Normal. **Setup:** A signed in.

**Do:** Cmd/Ctrl+K -> navigate rooms/actions; / focuses room search while not typing. Enter focus mode with a draft, open a dialog, press Escape twice. Open Explore Noise and mark a step.

**PASS when:** Commands reach intended action; dialog closes before Focus exits; draft stays; focus returns sensibly; guide opens real actions and checklist progress persists.

**Negative/edge check:** Escape must not discard unrelated draft or exit multiple layers unexpectedly.

**Your result:** NOT RUN · Notes: ____________________

## T20 · Reading comfort, keyboard and responsive layout

**Priority:** Critical. **Setup:** Settings -> Appearance.

**Do:** Test 100/115/130%, High contrast, Reduce motion and Reduce visual effects. Tab/Shift+Tab through forms and menus. Test 1440x1000, 375x812 and 812x375.

**PASS when:** Readable controls, visible focus, usable labels, no keyboard trap or horizontal page overflow; phone composer and room list remain reachable; preferences persist on reload.

**Negative/edge check:** If using a real screen reader, record VoiceOver/NVDA results separately; automated axe success alone is not a screen-reader pass.

**Your result:** NOT RUN · Notes: ____________________

## T21 · Missing room key and manual recovery

**Priority:** Critical. **Setup:** Fresh receiver R signed into A; do NOT open secret invitation yet.

**Do:** Open the QA private room through ordinary /app room navigation. Confirm it is locked. Use Room key and recovery -> original full invitation -> Unlock on this device. Compare fingerprints with A.

**PASS when:** Membership alone does not reveal protected content or enable send; correct key restores it; fingerprint matches; incorrect key is refused.

**Negative/edge check:** Use a fresh disposable receiver. Signing out does not erase existing keys, so logout alone is not a missing-key test.

**Your result:** NOT RUN · Notes: ____________________

## T22 · Encrypted Room Passport

**Priority:** Critical. **Setup:** A with key; a DIFFERENT fresh receiver R signed into A.

**Do:** Workspace tools -> Room passport & devices -> Encrypted passport. Select room, choose 12+ character passphrase and Download encrypted passport. In fresh receiver load Passport file, decrypt/preview and Restore selected room keys.

**PASS when:** Receiver is locked before restore and readable afterward; selected membership/fingerprint-verified rooms restore; wrong passphrase or modified copy is refused without partial unintended adoption.

**Negative/edge check:** Package does not sign in or grant membership. A nonmember must not gain access by importing it. Keep passphrase/file private.

**Your result:** NOT RUN · Notes: ____________________

## T23 · Trusted Device Pairing

**Priority:** Critical. **Setup:** A source with key; another fresh receiver signed into SAME A account.

**Do:** Trusted device transfer -> select rooms -> Create device transfer. Open/paste link in receiver. Compare entire codes. Approve source only, check still gated, then approve receiver and restore selected keys.

**PASS when:** Codes match; one approval alone releases no usable keys; both approvals plus explicit restore unlock receiver; transfer cannot be reused.

**Negative/edge check:** Test Cancel and expiry after the five-minute countdown. Different account must be refused. Do not approve mismatching codes.

**Your result:** NOT RUN · Notes: ____________________

## T24 · Shared Decisions Board

**Priority:** Critical. **Setup:** A and B in same QA room.

**Do:** Sent message -> Message actions -> Create decision; choose assignee/due/status and save. B opens Shared decisions, edits status, A Refreshes, opens original; test stale edit and author deletion on disposable item.

**PASS when:** Source text seeds title; protected fields are encrypted; member edits sync on Refresh; origin opens; stale edit conflicts instead of silent overwrite; only original author deletes.

**Negative/edge check:** This shared board is separate from personal Saved. Reload /app?view=decisions at phone width and verify it remains visible.

**Your result:** NOT RUN · Notes: ____________________

## T25 · Live Message Journey

**Priority:** Critical. **Setup:** A sends a NEW protected message; B opens it.

**Do:** Message actions -> Message journey; inspect Server observations and This browser; refresh after B opens protected message. Reload A and inspect again.

**PASS when:** Actual receipt/Noise ACK/commit observations appear for the new message; browser observations only appear when observed; device decrypt reports are explicitly self-reported; no plaintext/key in telemetry.

**Negative/edge check:** Older uninstrumented messages may have no recorded stages. Noise ACK is the Python-to-relay hop, not proof of human reading or peer delivery latency.

**Your result:** NOT RUN · Notes: ____________________

## T26 · Offline vault snapshot and lock

**Priority:** Critical. **Setup:** A online, selected room keys available; supplied fixture.

**Do:** Workspace tools -> Offline vault; select QA room, passphrase+confirmation, 1/7/30-day retention and consent; Prepare. Lock; wrong passphrase; correct unlock; search snapshot; refresh while online.

**PASS when:** Only selected rooms saved, latest100/room up to10 rooms; wrong passphrase refused; snapshot decrypts correctly; lock hides content; files remain online; expiry/remove behaves as stated.

**Negative/edge check:** Do not change system clock to test expiry. UI removal must require confirmation; do not clear your primary browser data.

**Your result:** NOT RUN · Notes: ____________________

## T27 · Offline reload, drafts and outbox

**Priority:** Critical. **Setup:** T26 prepared; keep passphrase; DevTools available.

**Do:** Set Network throttling to Offline, reload and unlock vault; write OFFLINE-QA-7319 and Queue message; reload/unlock again. Restore online, Reconnect and sign in, unlock vault and explicitly Send queued messages.

**PASS when:** Snapshot opens only after unlock; draft/queue survives reload; reconnect alone does not send; correct account/current membership rechecked; B receives exactly one matching message; queue clears after confirmation.

**Negative/edge check:** A wrong account or departed room must not silently send. Refresh/removal must not silently drop queued work; removal confirmation explicitly says it deletes queued items.

**Your result:** NOT RUN · Notes: ____________________

## T28 · Resumable encrypted transfers

**Priority:** Critical. **Setup:** Protected room; resumable-sample.txt; slow network throttle.

**Do:** Attach supplied large text file; Manage transfer -> Pause. Reload; Encrypted transfers -> Resume without reselecting original. Download final file. Repeat separate upload -> Pause -> Cancel.

**PASS when:** Progress uses confirmed parts; original ciphertext/client request retained across reload; exactly one file message; downloaded bytes match original; Cancel removes local/server staging.

**Negative/edge check:** Use a slow throttle so Pause is reachable. Expired24-hour stage or cleared browser storage may require selecting original again. Public uploads are ordinary, not resumable.

**Your result:** NOT RUN · Notes: ____________________

## T29 · Accessible Reader and local speech

**Priority:** Normal. **Setup:** Two readable loaded messages.

**Do:** Message actions -> Accessible reader; Previous/Next; focus article and use arrow keys; adjust line/word spacing; select available Local voice -> Read aloud -> Stop/close.

**PASS when:** Correct starting message; predictable navigation and spacing; only browser-reported local voices offered; explicit read starts; stop/close stops; locked/deleted content not exposed.

**Negative/edge check:** No local voice is a supported limitation: mark speech BLOCKED/N/A and verify reading/navigation still works. Never substitute a cloud voice silently.

**Your result:** NOT RUN · Notes: ____________________

## T30 · Languages and RTL

**Priority:** Normal. **Setup:** Workspace tools -> Language or Settings -> Language.

**Do:** Switch English, Español, हिन्दी and العربية; inspect primary navigation/forms/guide, reload; test Arabic at375px and open Reader/board; type mixed Arabic/English/numbers; return English.

**PASS when:** Preference persists; primary interface translates; Arabic direction/layout works without overflow; private message content remains unchanged with correct own direction.

**Negative/edge check:** Uncovered/server-provided error strings can fall back to English. No automatic private-message translation is promised.

**Your result:** NOT RUN · Notes: ____________________

## T31 · Private notifications and connection preference

**Priority:** Critical. **Setup:** A and B; OS/browser notifications permitted.

**Do:** Workspace tools -> Activity and connection -> Enable private notifications -> Send a test notification. Put A tab in background while Noise remains open; B posts. Try Low data, reload and switch alerts off.

**PASS when:** Alert is generic with no message text/room/sender/key; opt-in and low-data preference persist per account; new activity can alert in background; off stops app alerts.

**Negative/edge check:** Hidden checks may take30seconds or longer due to browser scheduling. OS Focus/DND/permission may block delivery: distinguish environmental BLOCKED from a privacy FAIL. Closed-app push is out of scope.

**Your result:** NOT RUN · Notes: ____________________

## T32 · Eight executed transport security checks

**Priority:** Critical. **Setup:** Diagnostics -> Security checks.

**Do:** Choose Run security checks or Run checks again; wait for completion, expand every result and inspect/export available evidence.

**PASS when:** All8 execute and report expected successful assertions; details reflect real operations; rerun produces a new run rather than decorative unchanged numbers.

**Negative/edge check:** If relay/server unavailable, clear failure/retry should appear; mark environment BLOCKED until available. This does not certify the browser E2EE model.

**Your result:** NOT RUN · Notes: ____________________

## T33 · Measured transport benchmark and exports

**Priority:** Normal. **Setup:** Diagnostics -> Performance.

**Do:** Choose Noise/TLS protocols, e.g.100messages/trial and256-byte payload; run benchmark; inspect trial settings/chart/table and CSV/JSON. Try invalid/empty config.

**PASS when:** Run completes with real trial data; settings/units match exports and chart; invalid config refused; controls prevent duplicate active runs; no fabricated results.

**Negative/edge check:** There is no required winner or fixed latency. Local loopback results cannot prove universal network performance.

**Your result:** NOT RUN · Notes: ____________________

## T34 · Installable app and default offline recovery

**Priority:** Normal. **Setup:** A clean profile WITHOUT offline vault.

**Do:** Command menu -> Install Noise; inspect offered instructions. If browser offers install, try it. With no vault prepared, set Offline and navigate/reload /app; restore online and reconnect.

**PASS when:** Supported install works or accurate platform instructions appear; unprepared offline view shows public reconnect recovery instead of private history; online returns workspace.

**Negative/edge check:** Do not fail a browser solely for lacking an install prompt; mark native install BLOCKED/N/A. Use same origin throughout.

**Your result:** NOT RUN · Notes: ____________________

## T35 · Leave/rejoin and authorization after leaving

**Priority:** Critical. **Setup:** B in disposable private QA room; A keeps invitation.

**Do:** B opens room details -> Leave room; cancel once (Stay in room), then confirm. Try former message/file link; rejoin with A invitation.

**PASS when:** Cancel keeps membership; confirmed leave blocks new server access including files, Saved and board; valid rejoin restores permitted access.

**Negative/edge check:** Previously downloaded files, retained keys/ciphertext and explicit offline copies cannot be recalled. Do not test by leaving real project rooms.

**Your result:** NOT RUN · Notes: ____________________

## T36 · Ordinary send failure and retry

**Priority:** Critical. **Setup:** QA room; A and B.

**Do:** While connected draft RETRY-QA-7319; switch Network Offline; send, observe failure/pending, reload; restore online and use Retry.

**PASS when:** No false Sent state during failure; pending message remains recoverable; successful Retry yields one canonical message and clears pending.

**Negative/edge check:** A send rejected before acceptance is not the same as a lost response after acceptance. Exact lost-confirmation behavior has a separate automated regression.

**Your result:** NOT RUN · Notes: ____________________

## T37 · Password change, logout and session boundary

**Priority:** Critical. **Setup:** LAST: disposable QA accounts only; all pending work saved.

**Do:** Settings -> Account; try incorrect current password, then valid password change. Sign out. Attempt /app; sign in with old password then new password.

**PASS when:** Wrong-current error changes nothing; new password works and old no longer works; signed-out server access requires auth; unrelated accounts remain separate.

**Negative/edge check:** Password changes end other sessions of the same account, so run after pairing/recovery tests. Local room keys remain account-separated after logout by design.

**Your result:** NOT RUN · Notes: ____________________

## Optional technical checks for the presentation

Use only the disposable QA room and synthetic phrase **CIPHER-CHECK-7319**.

1. Open DevTools **Network**, then send the phrase in a new protected room. Inspect the message POST and raw API response. **PASS:** the body is an authenticated encrypted envelope; the message phrase and room key are absent. IDs, sender, timing, key fingerprint, IV and ciphertext may be visible. Plaintext on the intended chat screen is expected.
2. Repeat with a protected attachment. **PASS:** initialization/manifest and uploaded chunks do not reveal the original name/text; the recipient still downloads the correct verified bytes.
3. Search the phrase. **PASS:** it is not sent as a server search query; the app matches decrypted content locally within its disclosed bounds.
4. Inspect application Cache Storage before/after vault opt-in. **PASS:** public app code/recovery assets may be cached after opt-in; private API responses and file bytes are not service-worker cached. The encrypted local vault is a separate IndexedDB record, not plaintext cached history.
5. Compare upload/download hashes if desired: run `shasum -a 256` against the original supplied file and your downloaded copy. **PASS:** hashes match exactly. Different browser-added filename suffixes do not affect file contents.

Do not post raw HAR files, cookies, CSRF values, secret QR codes, full invitations or recovery packages in presentation evidence. Use redacted screenshots of the relevant envelope/stage labels.

## Things that should not be called failures

- Main Room/public/legacy rooms show server-readable mode.
- A tampered packet or incorrect key/passphrase is rejected.
- A phone needs a reachable trusted HTTPS deployment instead of this computer’s localhost.
- Read-aloud has no suitable local voice, while keyboard reading still works.
- The default unprepared offline page contains no private history.
- The offline snapshot is bounded and file bytes remain online.
- Notifications do not arrive after Noise/browser is fully closed; closed-app push is not implemented.
- Benchmark protocols have different results between runs, or Noise is not always fastest.
- Fingerprints, passports and pairing do not prove independently verified people, forward secrecy or revocation of already retained keys.

## When something fails

Record `Test ID | account/profile | theme | viewport | step | expected | actual | error text | reproducibility`. Share the ID and redacted error/screenshot; do not share credentials or key material. Recheck the corrected case and any linked path (e.g. file resume plus download, or pairing plus locked-room recovery), rather than marking the entire app passed from one happy path.

Start with **T01**, then **T05–T08** to establish the two-account encrypted conversation. That creates the foundation for nearly every later test.
