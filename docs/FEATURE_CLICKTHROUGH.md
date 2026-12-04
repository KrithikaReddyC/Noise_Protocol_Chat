# Workspace feature tour

**For simple, step-by-step instructions, start with [Try Noise, one small step at a time](START_HERE.md).** This page is the technical feature reference.

These nine capabilities are implemented in the current source. This guide describes their user flows and limits; it does not certify that a pending verification run has passed. Recorded checks belong in [VERIFICATION.md](VERIFICATION.md). The original chat/file tour remains in [CLICKTHROUGH.md](CLICKTHROUGH.md).

Use English for the labels below. Start the local application as described in [LOCAL_SETUP.md](../LOCAL_SETUP.md), sign in, and create a **new private room** using **Create a room**. Its conversation strip should say **End-to-end encrypted**. Public rooms and older rooms can remain **server-readable**. Send two short messages and attach a small text file. Use a separate browser profile for another independent browser session; another tab shares the original profile's storage.

**Workspace tools** opens **Room passport & devices**, **Offline vault**, **Encrypted transfers**, **Activity and connection**, **Accessible reader**, and the **Language** selector. **Shared decisions** is a separate sidebar action. A message's **Message actions** menu also opens **Create decision**, **Message journey**, and **Accessible reader**.

## 1. Encrypted Room Passport

1. Open **Workspace tools → Room passport & devices → Encrypted passport**.
2. Select a protected room whose key is on this browser. Enter a **Passport passphrase** of at least 12 characters and choose **Download encrypted passport**. Keep the file and passphrase securely.
3. In a fresh browser profile, sign in to the **same account**. Open the same panel, select the downloaded **Passport file**, and enter the passphrase.
4. Choose **Decrypt and preview**. Review the room list, then choose **Restore selected room keys**. Return to the protected room and read its earlier message.
5. A wrong passphrase or damaged file must produce an error rather than silently restoring keys.

The passphrase encrypts the package locally. A passport transfers selected shared room keys; it does not export a transcript or file bytes, sign you in, grant room membership, or recover a forgotten account password. Current server membership is checked before restoring usable room access.

## 2. Shared Decisions Board

1. Open a sent message's **Message actions → Create decision**. The room's **Shared decisions** board opens with **Title** seeded from the message.
2. Choose an **Assignee**, optional **Due date**, and **Status**, then **Save decision**. A board item can also start from **New decision**.
3. Invite a second **account** to this room using its normal room invitation. Open **Shared decisions** there and edit the item. Choose **Done**, save, then use **Refresh** in the first browser to see the change.
4. Choose **View original message** to return to the source in the conversation.
5. A room member may edit an item; **only its author may delete it**. Concurrent edits use revisions: refresh after a conflict before saving again.

This is a shared room board, separate from personal Saved messages. In protected rooms, title, assignee, due date, and status are encrypted in the browser as one authenticated payload. Room/source identifiers, authors/editors, revisions, and timestamps remain server-visible. Board access follows current room membership. Refresh explicitly to retrieve other members' updates.

## 3. Live Message Journey

1. Send a new message while online.
2. Open its **Message actions → Message journey**.
3. Inspect **Server observations** and **This browser**, then choose **Refresh** after another browser opens the protected message.

The panel displays recorded events, not a simulated animation. Server observations can include API receipt, the acknowledged **Python-to-loopback-relay Noise hop**, and database commit. Browser encryption/API timing appears only where this browser actually observed it. Decryption receipts are labeled **Device report**: a browser reports a successful decrypt, and that report is not proof of a verified person or an independently measured peer-device latency. Events missing from this session remain unavailable. No message text or key is needed in the timing records.

## 4. Trusted Device Pairing

Use two separate browser profiles signed in to the **same account**. A fresh receiving profile need not already contain room keys.

1. On the browser with the keys, open **Workspace tools → Room passport & devices → Trusted device transfer**.
2. Select the rooms and choose **Create device transfer**. Keep the dialog open.
3. Copy **Open on your other signed-in device** to the receiving browser, or use its QR with a suitable scanner. You can also paste the link/code into **Transfer link or code** and choose **Connect receiving device** in that browser's transfer panel.
4. Compare the **entire Device comparison code on both screens through a trusted channel**. If the codes match, choose **Codes match — approve this device** separately on **both** browsers.
5. Once both approvals are shown, review the receiving browser's rooms and choose **Restore selected room keys**. Verify that the receiving profile can read the earlier protected-room message.
6. Close/cancel an unfinished transfer or let its displayed countdown expire; start a fresh transfer to retry.

This is separate from a room invitation: it transfers selected shared room keys between sessions of one account, requires both approvals and current membership, and is short-lived/single-use. It does not introduce verified device identities, future-key rotation, forward secrecy, or revocation of keys already retained by another browser.

## 5. Opt-in Offline Vault and Outbox

1. Open **Workspace tools → Offline vault** while connected and signed in.
2. Select up to **10 rooms**. The snapshot stores the **latest 100 messages per selected room**, not the entire history. Unlock protected rooms before selecting them.
3. Enter and confirm a **Vault passphrase**, choose **Keep snapshot for** (1, 7, or 30 days), and acknowledge the trusted-device consent. Choose **Prepare offline vault**.
4. Use **Lock vault**, then **Unlock offline vault** with the passphrase. Read **Saved conversation** and try **Search saved messages**.
5. Disconnect the browser. The prepared public app shell can reopen the local offline page; unlock the saved vault. Select a **Saved room**, write an **Offline draft**, and choose **Queue message**. It remains in **Outbox**.
6. Reconnect, sign in to the original account if needed, and unlock the vault. Review the outbox and explicitly choose **Send queued messages**. The app checks current room access before sending. Use **Remove queued message** to discard an item instead.
7. Use **Refresh snapshot** while online to update the saved room snapshot, or **Remove offline vault → Confirm removal** to remove this local copy and its queued items.

Offline storage is opt-in and encrypted with the vault passphrase. Private snapshots/outbox data are not put in the service-worker cache. File bytes stay online; a saved filename does not make its attachment available offline. The local copy is not live membership/history: it can remain locally readable until expiry/removal after server access changes. Expired vaults cannot be unlocked. The unlocked view locks after inactivity or leaving the page. There is no promised closed-app background delivery; reconnecting alone does not send the outbox. Clearing browser storage or losing the vault passphrase can lose unsent local work.

## 6. Resumable Encrypted Uploads

1. In a **protected room**, choose an attachment up to **20 MiB**. The browser encrypts its metadata and bytes before uploading.
2. While an upload is active, open **Manage transfer** or **Workspace tools → Encrypted transfers**.
3. Choose **Pause transfer**. Resume with **Resume transfer**, including after reopening the app in the same browser and signing in to the original account. You should not need to select the original file again while its saved encrypted transfer is available.
4. Interrupt the connection, reconnect, and resume. Observe progress derived from confirmed chunks. Finish and download the file from its conversation message.
5. For a separate unfinished upload, choose **Cancel transfer**. The panel removes its saved transfer instead of posting a completed attachment message.

Resumability is for protected-room uploads. Public/legacy file uploads retain their ordinary upload flow. Local staging holds ciphertext until completion/cancellation; server staging expires after **24 hours**. Quotas, room authorization, final integrity checks, and the 20 MiB file limit still apply. An expired stage or erased local browser storage can require selecting the file again. Keep the app open to transfer; this is not a closed-app background upload service.

## 7. Accessible Reader

1. Open **Workspace tools → Accessible reader**, or a readable message's **Message actions → Accessible reader** to start at that message.
2. Use **Previous message** and **Next message**. Focus the message article and use the arrow keys to move message by message.
3. Adjust **Line spacing** and **Word spacing**. Reading remains available without speech support.
4. If the device offers a **Local voice**, explicitly choose **Read aloud**. Use **Stop reading** or close the reader to stop speech.

The reader uses loaded, readable messages; it does not fetch an entire history or bypass a locked room. Read-aloud offers only voices the browser reports with `localService === true`. It does not silently send private text to a cloud voice when a local voice is unavailable. Local voice availability depends on the browser/device.

## 8. Multilingual and RTL Interface

1. Open **Workspace tools → Language**, or **Settings → Language**.
2. Switch among **English**, **Español**, **हिन्दी**, and **العربية**. Reopen primary navigation, forms, settings, the guide, and the new workspace tools to see translated controls.
3. In Arabic, check the right-to-left layout at desktop and phone widths. Open the reader or decisions board and enter a mixed Arabic/English title/message containing numbers or a filename.
4. Return to English to follow the rest of this tour. The language preference persists in this browser.

Interface translation runs locally from bundled dictionaries. It does not translate or upload private conversations. Message content preserves its own direction, while email addresses/code retain left-to-right formatting. Uncovered editorial/error strings can fall back to English; language selection does not imply machine translation of every external/server-provided string.

## 9. Private Notifications and Adaptive Sync

1. Open **Workspace tools → Activity and connection**.
2. Choose **Enable private notifications** and accept the browser's permission prompt if available. Use **Send a test notification**.
3. Keep Noise open and create new room activity from another browser. Notifications use generic **You have new activity** wording, without message text, room names, senders, or keys.
4. Change **Update frequency** from **Responsive · every 2 seconds while active** to **Low data · every 10 seconds while active**.
5. Disconnect/reconnect to observe connection recovery. Use **Turn off notifications** to revoke the app's opt-in setting; browser permission is managed separately by the browser.

Notifications require the app to remain open and a browser/platform that supports them. **Closed-app push is not enabled.** Polling backs off after connection errors; hidden-tab behavior is reduced and depends on alerts being enabled. These intervals are preferences, not delivery-time guarantees. Use a reachable HTTPS deployment for supported cross-device/browser behavior.

## Presentation boundaries

The shared room-key design still has no forward secrecy or cryptographic removal of a key another member retained. Room names, membership, senders, timing, and sizes remain visible. Passports and device transfer improve key portability without changing that model. Offline snapshots are local retained copies, journey receipts include device assertions, and the Noise relay is a separate server-side hop. Keep these distinctions visible during the demonstration.

Run the verification commands in the README and record their actual outcomes before calling a presentation build verified. A feature being wired into the interface does not mean every automated/manual accessibility, recovery, offline, or platform check has finished.
