# Noise Prism

A capstone collaboration app with browser-encrypted private rooms, QR invitations, shared files, accessible themes, encrypted key portability, bounded offline work, and reproducible Noise transport experiments.

**New private rooms created in the UI use end-to-end encryption:** browsers encrypt message bodies, edit versions, reactions, filenames, and file bytes with room keys that are never sent to Flask. Existing rooms and public rooms remain clearly labelled **server-readable**. Room names, membership, senders, timestamps, and sizes remain visible. The separate standard Noise XX hop protects Python-to-relay transport. Public browser traffic requires HTTPS. [Encryption contract and limitations](docs/E2EE_API.md).

## Run locally

Use Python 3.11+ and Node.js 24 (minimum 22.12). The updated application is on **`feature/capstone-secure-workspace`**; [clone that branch](LOCAL_SETUP.md#get-this-review-branch) before running these commands.

```sh
python3 install.py --dev
.venv/bin/python run_local.py
```

Open **http://localhost:5001**. Create an account, create a private room, and share its invitation link with another account. On Windows, use `.venv\Scripts\python.exe` instead. Detailed manual setup and port options: [LOCAL_SETUP.md](LOCAL_SETUP.md).

## What the application does

- A hands-on landing sandbox, a real local encryption/tamper experiment, and a persistent Explore Noise walkthrough that opens real workspace actions.
- Filled matte message/file cards, beveled matte-glass room and sharing cards, softly translucent surfaces, rounded controls and keyboard-friendly message-text copying.
- Public discussion rooms and private, browser-encrypted rooms with enforced membership and shared AES-256-GCM keys.
- Locally generated QR invitations, camera scanning, QR image upload, manual links, room-key fingerprints, and recovery on another browser. Invitation keys live in URL fragments, stripped before authentication redirects.
- Device-local search; protected room exports decrypt locally and never include room/file keys.
- Markdown messages, contextual replies, reactions, edits/history, and owner-only deletion.
- Per-room drafts, earlier history, local message search that opens the actual result, and retry-safe message delivery.
- Room-authorized uploads/downloads, a searchable shared-file library, attachment integrity and encryption at rest.
- Private Saved messages, linked to the current original and enforced room access.
- Complete Markdown/JSON room exports, including attachment references and explicit snapshot/privacy scope.
- A keyboard command menu (Cmd/Ctrl-K), direct message search (Cmd/Ctrl-Shift-K), shareable message links and draft-preserving Focus mode.
- Profile/password settings, paired porcelain/copper and graphite/champagne themes, a custom smoked-blue/bronze Three.js sculpture, bounded Motion transitions, reduced motion/effects, larger reading text, high contrast, and phone layouts.
- An installable web-app manifest/icons and opt-in public offline shell; private messages, files and account data are never service-worker cached. A separately passphrase-encrypted offline vault can retain selected recent conversations and an explicitly sent foreground outbox.
- A single labelled workspace sidebar, bounded spring transitions, remembered file/lab preferences and complete paginated file discovery.
- Executed security checks and measured Noise / TLS 1.3 / TLS 1.2 / plain TCP benchmarks, with methodology and CSV/JSON exports.
- An encrypted Room Passport with local passphrase protection, preview, selected-key restoration and current-membership checks.
- A shared room Decisions Board with message origins, assignment, due dates and revision-aware edits; members edit, only authors delete, and protected-room fields stay encrypted.
- A Message Journey combining actual server/Noise-hop observations with local browser timings and explicitly self-reported browser decryption receipts.
- Short-lived same-account device transfer with room selection, QR/link entry, full comparison-code checks, approval on both browsers and restoration review.
- An opt-in offline vault limited to 10 rooms and the latest 100 messages each, 1/7/30-day expiry, local drafts/outbox and explicit reconnect/unlock/send. File bytes remain online.
- Pause/resume/cancel for protected-room encrypted uploads up to 20 MiB, saved ciphertext staging, confirmed-chunk progress, final integrity checks and 24-hour server-stage expiry.
- An Accessible Reader for loaded readable messages, keyboard previous/next navigation, adjustable spacing and explicit read-aloud using only browser-reported local voices.
- English, Spanish, Hindi and Arabic interface dictionaries, local language preference and RTL support without automatic private-message translation. Uncovered editorial/server strings can fall back to English.
- Opt-in generic notifications while the app is open, responsive/low-data polling and connection-error backoff; closed-app push is not enabled.

See [the nine-feature clickthrough](docs/FEATURE_CLICKTHROUGH.md) for entry points, demonstrations and limits. Capability status is separate from recorded verification evidence; consult [VERIFICATION.md](docs/VERIFICATION.md) for completed checks.

## Architecture

```mermaid
flowchart LR
  K[Account-separated browser key vault] --> B[React browser]
  B -->|Protected rooms: AES-GCM ciphertext over HTTP locally / HTTPS publicly| F[Flask API and session authorization]
  F -->|Noise XX encrypted frames| R[Loopback authenticated relay]
  R -->|Verified acknowledgement| F
  F --> D[(SQLite: ciphertext in protected rooms; plaintext in legacy/public rooms)]
  F --> A[Encrypted attachment storage]
```

The relay acknowledges and validates payloads; it is not a distributed room broker. Flask commits one canonical message after acknowledgement, and room members read that history through the authorized API. Active polling defaults to two seconds, with a ten-second low-data option, error backoff and reduced hidden-tab behavior when alerts are enabled. There are no simulated measurements in the current web app.

| Path | Responsibility |
| --- | --- |
| `frontend/src/` | React, Motion, Three.js, Radix, cmdk, local QR generation/scanning, Web Crypto/IndexedDB, self-hosted fonts, safe Markdown |
| `web_ui/app.py` | Authentication, CSRF, sessions, room/file ACLs, input limits, rate limits, diagnostic jobs |
| `web_ui/storage.py` | SQLite schema, lossless legacy migration/backups, authenticated attachment encryption |
| `web_ui/transport.py` | Bundled standard Noise XX library, framing, pinned relay identity, delivery acknowledgement |
| `web_ui/diagnostics.py` | Executed adversarial checks and real framed TCP experiments |
| `noiseprotocol/noise/` | Bundled upstream Noise library with vector tests |
| `tests/`, `frontend/tests/` | Backend, transport, diagnostics and isolated browser regression tests |

The original command-line experiments in `noiseprotocol/Implementation/` remain for provenance; the hardened web application does not call their custom protocol, security report or benchmark implementation. They are not supported public entry points. Install their extra dependencies from `requirements-legacy.txt` only if studying them separately.

## Verify changes

Start with [the easy, step-by-step walkthrough](docs/START_HERE.md), or click **Explore Noise** inside the workspace for 28 short lessons with direct buttons and a way back to your place.

For deeper manual acceptance checks, use [the 37-case test guide](docs/MANUAL_ACCEPTANCE.md), [blank result sheet](docs/MANUAL_TEST_RESULTS.csv), and [synthetic upload fixtures](docs/qa-fixtures/README.md). These manual results start as NOT RUN, separately from the recorded automated checks.

```sh
.venv/bin/python -m pytest tests noiseprotocol/tests -q
cd frontend
npm run check
npm test
npm run build
npm audit
```

Browser tests launch an isolated temporary server and database. They do not modify preview accounts. Install browser binaries once with `npx playwright install chromium`. See [docs/VERIFICATION.md](docs/VERIFICATION.md) for recorded evidence, scope and remaining limitations.

A complete self-guided tour is in [docs/CLICKTHROUGH.md](docs/CLICKTHROUGH.md); the sourced comparison is in [docs/CHAT_APP_COMPARISON.md](docs/CHAT_APP_COMPARISON.md). The current Prism changes and demo flow are documented in [docs/PRISM_GUIDE.md](docs/PRISM_GUIDE.md). The visual system is documented in [design-system/noise-chat/MASTER.md](design-system/noise-chat/MASTER.md). For a demonstration script and implementation/future-work status, see [docs/CAPSTONE_GUIDE.md](docs/CAPSTONE_GUIDE.md) and [docs/PRESENTATION_ROADMAP.md](docs/PRESENTATION_ROADMAP.md). The nine workspace additions are implemented with documented bounds; verified device identities and future-key rotation remain future security architecture.

The earlier Studio redesign and researched open-source references are recorded in [docs/DESIGN_RESEARCH.md](docs/DESIGN_RESEARCH.md). Saved/export API scope is in [docs/PORTABILITY_API.md](docs/PORTABILITY_API.md). To install Noise, open the command menu and choose **Install Noise**, or use your browser's install/Add to Home Screen menu when supported. Live chat and files require a connection. Prepare the opt-in encrypted vault online to retain selected recent messages and queued work; reconnect, sign in, unlock and explicitly send the outbox.

## Security and deployment

Passwords are hashed; sessions are revocable; mutations require CSRF tokens. Message ownership uses immutable account IDs. File access requires current room membership. The service limits uploads to 20 MiB/file, 200 MiB/account and 2 GiB total. Scripts/fonts are self-hosted; raw message HTML and automatic external page previews are disabled. External message images require the viewer to opt in.

Protected-room message/version/reaction/decision payloads and file bytes remain opaque to the server. Legacy/public message history remains plaintext, and legacy files use server-held at-rest keys. Shared room keys provide no forward secrecy, device identity verification, or cryptographic revocation; existing key holders can decrypt ciphertext they retain. A compromised origin can deliver JavaScript that accesses browser keys. Keys persist per account in this browser after logout; clearing site data removes them. Keep the original invitation securely: the server cannot recover lost keys. Deletion removes active content and attachment blobs, but backup retention is an operator responsibility. Email is optional and is not verified; automated account recovery is unavailable.

Use the single-process WSGI configuration and HTTPS instructions in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) before exposing the app. This is a tested capstone implementation, not an independently audited messenger or a horizontally scalable service.

Protocol reference: [Noise specification](https://noiseprotocol.org/noise.html). Source repository: [KrithikaReddyC/Noise_Protocol_Chat](https://github.com/KrithikaReddyC/Noise_Protocol_Chat), imported at `a39358591d7f32525cc0d9b957731bb29eff7b8e`.
