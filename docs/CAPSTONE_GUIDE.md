# Capstone walkthrough

> Updated November 14, 2026: the Prism private-room encryption, QR, accessibility and demo guide in [PRISM_GUIDE.md](PRISM_GUIDE.md) supersedes earlier visual/encryption assumptions below. Public/legacy rooms retain their previous server-readable behavior.

This project studies how a real secure transport integrates with an authenticated collaboration application. Explain the implemented trust boundary first: the server can read content; the browser connection uses HTTP locally and must use HTTPS publicly. A separate Python-to-relay hop executes Noise XX. It is not a browser E2EE messenger.

## A useful presentation flow

1. Open the Studio landing page, show its product preview and privacy notes, then create two accounts in separate browser profiles. The small preview depth effect is a UI feature, not a cryptographic visualization.
2. Create a private project room. Explain public-room discovery versus invitation-only access. Copy the invitation link, open it in the second account, and join. Show that an outsider cannot fetch private history or files before joining.
3. Exchange a Markdown message and contextual reply. Add/remove a reaction, edit your own message, view edit history, and show that another account has no edit/delete controls for it.
4. Type a draft, switch rooms and return. Search a message and open the actual matching position. Show Retry after a failed send if demonstrating failure handling; the same client ID prevents duplicate storage when an acknowledgement response is lost.
5. Attach a research note, download it from the other account, and open Shared files. Explain enforced membership, file limits, hash/integrity checks and server-held attachment encryption.
6. Open Diagnostics. Run the eight real security checks; inspect individual results. A pass is evidence for those executed checks, not a certification or proof against every attack.
7. Run a modest benchmark (e.g. 100 messages, 1024 bytes, all four protocols), inspect the methodology, and export CSV/JSON. Explain loopback, three trials, verified round trips, warmups and the shared-process CPU/memory limitation. Never infer Internet performance or universal protocol superiority from these results.
8. Save a useful message from its menu, open **Saved**, and return to the original historical context. The second account has its own private collection. Copy a message link and explain that it does not bypass room access.
9. Open **Export room** in the conversation header. Download Markdown and JSON; inspect the complete current-history snapshot, tombstones and attachment references. Explain that the download is a plaintext local copy and file bytes remain separate.
10. Use Cmd/Ctrl-K to switch rooms or open an action. Message search also remains available on Cmd/Ctrl-Shift-K. Enter Focus mode using the expand icon; show that the draft survives. Escape closes the current dialog/menu/emoji picker first.
11. Show the phone layout, both themes, motion/effects preferences and account settings. Open **Install Noise** in the command menu. Demonstrate offline recovery and reconnect: the worker caches only the public recovery page/icons, not conversations. Close with the remaining public-deployment/operations work from DEPLOYMENT.md.

The [presentation roadmap](PRESENTATION_ROADMAP.md) ranks potential additions such as a live protocol journey, isolated tamper/replay lab and verified file receipts. These are proposed future features; the existing diagnostics already execute the underlying security checks. Prioritize a reliable, rehearsed demonstration before adding more scope.

## Technical concepts to be able to defend

- Noise XX has three handshake messages and combines ephemeral/static Diffie-Hellman operations. This implementation delegates key derivation, transcript and cipher nonces to the bundled vector-tested library. Its concrete suite is `Noise_XX_25519_ChaChaPoly_SHA256`; relay identity is pinned. [Specification](https://noiseprotocol.org/noise.html).
- Password authentication and room ACLs answer who may use the app; AEAD transport answers whether a protected frame was changed. Neither substitutes for the other.
- Message author IDs stay stable when display names change. One SQLite row is canonical, so edits/deletes do not leave divergent recipient copies.
- A client-generated idempotency key distinguishes a retry from a new message. A timeout does not prove the server failed to commit.
- A successful HTTP upload does not mean its bytes passed through Noise: the relay verifies its manifest; HTTP(S) carries bytes and attachment storage encrypts them at rest.
- TLS 1.3/TLS 1.2/plain benchmark traffic uses actual framed sockets, not randomized constants. RTT includes round trip and framing overhead; total duration and environment matter when interpreting results.

## Suggested remaining-week deliverables

Prepare a concise report with problem statement, architecture/trust-boundary diagram, implementation decisions, test matrix, benchmark method/results, limitations, and future work. Include citations for the Noise framework and bundled library, accurately attribute original versus hardened code, and keep synthetic demo data separate from real personal information. Record a short two-account demo and retain exported measurements with their environment.

There was no supplied university rubric. These are practical presentation suggestions, not asserted academic requirements. Have the student review the code and understand the decisions before defending the work.
