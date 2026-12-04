# Workspace additions: implementation and future work

Updated November 14, 2026. The nine workspace/portability additions originally proposed here are **implemented in the current source**, with the bounds below. This is capability status, not a claim that pending final verification has passed. Consult [VERIFICATION.md](VERIFICATION.md) for executed evidence and [FEATURE_CLICKTHROUGH.md](FEATURE_CLICKTHROUGH.md) for the end-to-end tour.

## Working foundation

The app provides browser-encrypted new private rooms, room QR invitations with camera/image/text entry, personal Saved messages, local search, readable Markdown/JSON exports, shared files, retry-safe sends, keyboard navigation, reading preferences, an interactive landing sandbox and a local encryption/tamper demonstration. [CLICKTHROUGH.md](CLICKTHROUGH.md) covers that foundation.

New private rooms use shared-room AES-256-GCM keys held by browsers. Public/legacy rooms remain server-readable. The Noise XX relay is a separate Python-side transport hop. Room names, membership, sender/timing and sizes remain visible. Key portability and device transfer do not add forward secrecy or cryptographic revocation of retained keys.

## Implemented additions

| Capability | Entry point | Current scope and limits |
| --- | --- | --- |
| **Encrypted Room Passport** | Workspace tools → Room passport & devices → Encrypted passport | Local passphrase encryption, selected room keys, decrypt/preview and selected-key restoration. Current membership is checked. No membership grant, account-password recovery, transcript or file bytes. |
| **Shared Decisions Board** | Shared decisions in sidebar; message menu → Create decision | Title, assignee, due date, status and source-message navigation. Current members edit; only the author deletes. Revision conflicts require refresh. Protected fields are browser-encrypted. Refresh retrieves others' changes. |
| **Live Message Journey** | Message menu → Message journey | Actual API receipt, acknowledged server-side Noise hop and commit observations, plus available local browser timings. Decrypt receipts are labeled device reports, not verified identities or independent peer latency measurements. Missing observations are not simulated. |
| **Trusted Device Pairing** | Workspace tools → Room passport & devices → Trusted device transfer | Short-lived, single-use same-account key transfer using QR/link/code, room selection, full code comparison and approval on both browsers. Receiving browser reviews before restoring. Separate from room invitations and verified device identities. |
| **Opt-in Offline Vault and Outbox** | Workspace tools → Offline vault | Consent, passphrase-encrypted snapshot of up to 10 rooms/latest 100 messages each, 1/7/30-day retention, lock/unlock, drafts/outbox and removal. Files stay online. Reconnect, sign in, unlock and explicitly send. No promised background/closed-app delivery; local copies are not live room access. |
| **Resumable Encrypted Uploads** | Protected-room attachment; Manage transfer; Workspace tools → Encrypted transfers | Pause/resume/cancel, saved ciphertext, confirmed-chunk progress, authorization/quotas and final integrity checks. Protected rooms only, 20 MiB/file, 24-hour server staging. Storage loss/expired stages can require file reselection. |
| **Accessible Reader** | Workspace tools or message menu → Accessible reader | Loaded readable messages, previous/next and focused arrow-key navigation, spacing controls, opt-in local-voice speech and stop/cleanup. No cloud fallback; usable without speech. Manual assistive-technology evaluation is separate from automated checks. |
| **Multilingual and RTL Interface** | Workspace tools → Language; Settings → Language | Bundled English/Spanish/Hindi/Arabic navigation, forms, settings/help and RTL/mixed-content handling. No private conversation upload/translation. Uncovered editorial/server strings can fall back to English. |
| **Private Notifications and Adaptive Sync** | Workspace tools → Activity and connection | Notification opt-in, generic wording, test/off controls, responsive/low-data intervals and error backoff. App must remain open; closed-app push is absent. Browser/HTTPS support and background scheduling vary. |

These are bounded application features, not stronger claims about the shared-key messenger. Recovery, offline, interruption, accessibility and platform behavior must be assessed using actual recorded checks. Do not present a pending final suite as passed.

## Still future work

**Verified Devices and Future-Key Rotation** remains a proposal. Shared invitation keys cannot verify individual device identities or revoke another browser's retained key. A future design needs reviewed device identities, authenticated membership-based rekeying, a recovery model and independent review before stronger security claims. Rotation cannot erase keys or history already retained elsewhere.

Closed-app push, guaranteed background outbox delivery, offline file bytes, full-history offline replication and automatic conversation translation are not supplied by these additions.

## Presentation sequence

1. Use two accounts/browser profiles in a new encrypted room. Create a decision from a message, edit as the second member, refresh and return to the origin.
2. Inspect Message journey. Distinguish the server Noise hop, this browser's timing and self-reported decrypt receipts.
3. Restore a Room Passport or transfer keys to a fresh profile signed in to the same account. For transfer, compare the full code and approve on both browsers before restoration.
4. Prepare a small offline vault, queue during a connection loss, then reconnect/unlock and manually send. State the 10-room/100-message bounds and online-only files.
5. Pause/resume a protected attachment, try the reader, switch Arabic/RTL and show generic notifications/update controls.
6. Finish with executed security checks and measured Noise/TLS benchmarks. Explain their separate scope and refer only to verification outcomes actually recorded.

Follow [FEATURE_CLICKTHROUGH.md](FEATURE_CLICKTHROUGH.md) for exact labels and limits. Rehearse without relying on decorative motion, uninterrupted connectivity, cloud voices or closed-app notifications.

## Platform and security references

- [MDN Background Synchronization](https://developer.mozilla.org/en-US/docs/Web/API/Background_Synchronization_API): the current outbox uses explicit foreground sending rather than relying on universal background sync support.
- [MDN localService](https://developer.mozilla.org/en-US/docs/Web/API/SpeechSynthesisVoice/localService): voice filtering uses the browser's local-service flag; availability depends on the device.
- [Signal technical documentation](https://signal.org/docs/): reviewed device/session management and ratcheting are separate protocol concerns. This shared-key app does not claim Signal's security properties.
