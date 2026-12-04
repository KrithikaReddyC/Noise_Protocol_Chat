# Noise and modern chat applications

Checked November 14, 2026 using this repository and official WhatsApp/Meta sources. The product facts below describe the current capstone implementation. They do not establish security superiority or feature parity with a production messenger.

| Area | Noise | WhatsApp |
| --- | --- | --- |
| Primary focus | A project-room workspace and inspectable capstone: browser-held private-room encryption, local search/export, personal Saved, files, guided exploration and measured Noise/TLS experiments. | Personal/group communication with messaging, calls and broader group tools such as polls and events. [Groups](https://www.whatsapp.com/groups) |
| Account and devices | Username/password on your own server; browser app/PWA. Room keys are stored per account in this browser and moved using an invitation. There is no automatic encrypted device sync. | Registration uses a primary phone, and linked devices support access across device types. [Calling and linked devices](https://www.whatsapp.com/calling) |
| Encryption | New private rooms created in the UI use a shared AES-256-GCM room key. Existing/public rooms remain server-readable. File manifests and bytes, edits and reactions are encrypted in protected rooms. | Personal messages and calls use E2EE. Meta describes Signal Protocol as a foundation. [Privacy](https://www.whatsapp.com/privacyquestions), [engineering explanation](https://engineering.fb.com/2024/03/06/security/whatsapp-messenger-messaging-interoperability-eu/) |
| Key identity and lifecycle | Manual shared-key fingerprint comparison and invitation-based recovery. No individual device identity authentication, forward secrecy or cryptographic rekey/revocation. Clearing browser data loses local keys. | Contact security-code verification, key-transparency tooling and an encrypted multi-device architecture. [Key transparency](https://engineering.fb.com/2023/04/13/security/whatsapp-key-transparency/), [multi-device design](https://engineering.fb.com/2021/07/14/security/whatsapp-multi-device/) |
| Communication features | Text/Markdown, files, replies, reactions, edit history, personal Saved and exports. No voice/video calls, voice notes, native mobile clients or background push service. | Voice/video calling, voice notes and native applications alongside web/desktop experiences. [Calling](https://www.whatsapp.com/calling), [Messaging](https://www.whatsapp.com/messaging) |
| Files | 20 MiB/file with account/server quotas and a room library; encrypted-room downloads are verified and decrypted locally. | Document sharing supports up to 2 GB, according to the current official messaging page. [Messaging](https://www.whatsapp.com/messaging) |
| Learning and demonstration | The landing page includes a local chat sandbox and real AES-GCM/tamper demonstration. The transport lab exposes executed experiments and exportable methodology. Source and hosting are under the project operator’s control. | The cited consumer feature pages focus on communication and safety rather than a capstone protocol lab. This is a product-positioning observation, not a claim that WhatsApp lacks internal diagnostics or testing. |

Noise’s clearest contribution is **an inspectable collaboration and security-learning workspace**: users can see the difference between readable content, ciphertext, local keys and transport protection. A polished interface supports that demonstration, but the project’s cryptographic limits must remain explicit.

## Points to explain during the capstone defence

- Browser AES-GCM protects new private-room payloads. The separate bundled Noise XX implementation protects the Python-to-loopback-relay hop. The UI does not implement Noise XX in the browser.
- Encryption alone is not the whole messenger: authenticated device identity, asynchronous key agreement, rekeying, recovery, moderation, operational resilience and malicious-client handling matter too.
- QR codes are a way to carry an invitation. Their appearance does not verify a person or make a localhost deployment reachable from a phone.
- The local encryption experiment uses a fresh, non-exportable demo key kept only in memory. It demonstrates encryption and authentication failure, not a production messaging protocol, server exchange or independent security certification.
- Search phrases remain local. Readable exports and clipboard copies are plaintext on the user’s device and cannot be remotely revoked.

## Useful future work

| Addition | User problem addressed | Work needed |
| --- | --- | --- |
| Reviewed device identity and group rekeying | Shared invitations cannot authenticate individual devices or remove a retained key holder’s future cryptographic access. | Select a reviewed protocol, define device/recovery trust and perform independent review. |
| Password-protected key transfer package | A user can lose access when moving browsers without retaining the invitation. | Versioned encrypted local backup/import with strong passphrase derivation and recovery UX. |
| Resumable encrypted file uploads | A dropped upload currently needs to start again. | Authenticated chunks, stable retry IDs, safe cleanup, progress and resumable transfer limits. |
| Room-level shared pinned decisions | Personal Saved is useful to one person; a project team also needs common decisions easy to find. | Authorized pin references, encrypted-message compatibility, update/delete semantics and a focused shared context panel. |

These future items are not implemented. Current additions are the matte surfaces, interactive sandbox, local encryption experiment, persistent guided walkthrough and readable-message copying.
