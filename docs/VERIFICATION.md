# Verification record

Browser captures and generated run artifacts are retained locally and excluded from the public branch. See [the local evidence policy](evidence/README.md). Capture paths below refer to this workspace, not files supplied by a fresh clone.

**Current UI pass: 91 browser tests passed in the full suite, followed by 17 passing focused tests after the final lesson-preparation refinement.** The full suite includes 61 automated accessibility page-state audits. The earlier full-stack pass recorded 804 Python tests; Python was not rerun for this frontend-only change. Earlier records below remain historical evidence.

Latest pass: **November 14, 2026**, macOS/Apple Silicon, Python 3.13.5 and Node 26.0.0. Preview: **http://localhost:5001**. Automated test accounts, messages and files are synthetic. Local preview captures use a synthetic QA account/conversation; current room-list summaries are visible. No public deployment was made.

## Branch publication checks

The source is grouped into backend/runtime, responsive interface, isolated browser tests, production configuration and documentation commits on `feature/capstone-secure-workspace`. The repository's `main` branch is unchanged.

Publication preparation reran **804 Python tests in 13.32 seconds**, plus the frontend format check, module check, production build and whitespace check. These passed. Application code is unchanged from the browser-verified UI pass below; the browser suite was not repeated solely to package commits. Local credentials, accounts, browser key stores, generated builds, browser reports and capture artifacts are excluded from the branch.

## Scrollable dialogs and beginner walkthrough — current

- **Settings:** reproduced the clipped-body bug before the fix. The shared dialog now has a bounded flex frame and one scrolling body. Header/close and optional footer stay reachable. Actual wheel scrolling reaches Reduce visual effects and Account → Sign out at 600×800, 375×667 and 812×375.
- **Quick menu:** one aligned search shell contains the icon, input and Escape hint/clear button. Results scroll separately; clear restores input focus. Keyboard filtering/navigation and actual Offline vault navigation pass in both themes at 1440×900, 375×667 and 812×375. New direct commands reach workspace tools, decisions, passport/devices, vault, transfers, reader, activity and settings.
- **Walkthrough:** 28 short lessons with numbered clicks, location, expected result, help and explicit user-marked progress. Current lesson and completed IDs persist per account in this browser. Closing a directly opened feature returns to its lesson; whole-page destinations have Back to walkthrough. Preparation buttons cover chat actions before search, Saved, files and transfers. Phone tests actually create an encrypted room, send a message, save it, visit Saved and return to the same lesson without losing the composer.
- **Regression:** full Chromium suite **91/91 passed in 3.3 minutes** on isolated port 5018; report `.local/e2e/report-5018/`. Final guide preparation/copy refinement was followed by **17/17 focused tests in 45 seconds** on port 5020, including settings/menu/guide behavior and both-theme guide accessibility; report `.local/e2e/report-5020/`. Tests use disposable data, not the normal preview database.
- **Earlier transient:** one earlier full run hit the existing QR-image readiness assertion after 8 seconds. The same complete two-browser QR/encrypted messaging/file/search/export flow subsequently passed three consecutive isolated runs and the final full suite. QR scanning code was unchanged; no cause is claimed for that isolated delay.
- **Live preview:** final build clicked through on **http://localhost:5001**, with synthetic QA credentials, 130% reading size, four viewport/theme combinations, actual wheel scrolling, clear/focus and both guided return paths. Zero browser page errors. Ten settled screenshots and measured scroll extents: capture metadata (`evidence/dialog-polish/capture.json`, local artifact). Screenshots were visually inspected; there is no approved pixel baseline or new real-screen-reader/camera certification.
- **Source/build:** Prettier, module check (`checkJs=false`), production build and whitespace checks pass. No dependency or backend changes in this pass. Entry approximately 589kB/194kB gzip; lazy workspace 411kB/128kB gzip. Existing Vite chunk-size advisory remains.
- **Manual use:** [Start here](START_HERE.md) is the beginner front door; the advanced 37-case reference and blank manual result sheet remain separate. Personal checklist ticks do not constitute automated test results.

## Nine-feature implementation — earlier full-stack pass

Three user-requested GPT-6.1 Sol agents worked in parallel with one root integrator. File ownership and handoffs were explicit; source was integrated directly in the shared workspace. No commit, push or public deployment was made.

| Check | Result and scope |
| --- | --- |
| Python regression | **804 passed in 13.70s**, including actual Noise vectors/relay, existing auth/ACL/storage/migrations and new board, pairing, journey, resumable integrity/expiry/quota/concurrency tests. Static JSON access is limited to the exact offline asset manifest; arbitrary JSON and escaping symlinks remain blocked. |
| Browser regression | **80 passed in 2.9 minutes** in the full Chromium suite, one worker, tracing disabled for the final run. All existing workflows remain covered alongside two-browser decision editing, device transfer, protected upload resume, actual offline reload, queued-response-loss retry, locale/RTL and notifications. |
| Accessibility | **55 axe audits** with no reported WCAG A/AA violations in the passing suite. Includes both palettes for decision editor, passport, device-transfer entry, offline setup, transfers and activity settings; English/Arabic reader; unlocked offline vault; and earlier 38 states. This is automated evidence, not VoiceOver/NVDA or physical-device certification. |
| Recovery/pairing | Real PBKDF2-SHA256/AES-GCM passport operations, wrong passphrase/tamper/KDF-cost refusal, current membership/fingerprint preview, selective restore. Actual two-browser React dialog flow compares derived codes and requires both approvals before single-use key transfer. Broker expiry, cancellation, session/account isolation and CSRF tested. |
| Shared decisions | Two-browser create-from-message, assignment/due/status editing, refresh and original-message navigation. Sensitive fields opaque in protected rooms, board-specific authenticated context, CAS revision races and author-only deletion. |
| Offline | Real worker-controlled offline page reload and passphrase unlock. Snapshot/drafts/outbox encrypted in IndexedDB, public shell opt-in only, private APIs/files never cached. Expiry, malformed metadata, concurrent create/delete/lock/write races, account/membership rechecks and exact ciphertext retries tested. |
| Upload resilience | Actual UI interruption at a chunk boundary, reload, resume without the original file, skip accepted parts, byte-identical retry, original decrypted download and one canonical message. Active Pause/Cancel clears local/server staging. Two independent Flask instances tested simultaneous completion and cancellation during ACK. |
| Reader/localization/activity | Keyboard message navigation and spacing controls; browser-reported local voices only (speech calls tested with controlled browser voices). English, Spanish, Hindi and Arabic controls; actual Arabic desktop/375px layout and direction checks. Permission opt-in and generic notification payloads tested with controlled notification APIs; no private room/sender/text in alerts. Physical OS delivery/local voice availability is not certified. |
| Live target | Browser send on **http://localhost:5001** used the actual Noise relay. API message has empty plaintext content and a protected envelope. The live recorded Noise RTT was **0.384ms** on this local run, not a general performance claim. Server receipt/ACK/commit and explicitly self-reported browser decrypt are distinguished. |
| Build/source/dependencies | Production build, module check (`checkJs=false`), Prettier and whitespace checks pass; npm audit reports **0 known advisories**. No dependencies added. Entry approximately589kB/194kB gzip, lazy Workspace392kB/122kB gzip; conditional Three753kB/191kB gzip. Vite's documented chunk-size advisory remains. Line coverage is not configured. |
| Data and target acceptance | Preview restarted with additive tables; existing user/room/message counts matched before/after startup. A private local SQLite backup is under `.local/backups/`. Existing histories/files/keys were preserved; one synthetic live message and linked decision were added for presentation verification. **Local target verified**; public deployment is outside this pass. |

The final full run followed transient ENOSPC/disk-I/O interruptions. Obsolete isolated test builds/reports and regenerable npm download cache were cleared; installed dependencies and application data were retained. A short-landscape room-list regression was fixed with a single scrolling pane. Notification test data now uses its own room. The80-case full run was followed by9 passing focused checks after the final phone decision deep-link CSS adjustment. The latest focused report is under `.local/e2e/report-5014/` (also copied to `.local/e2e/report-features-focused/`); that report contains9 tests, not the earlier80-case run. Additional disk headroom is advisable before large uploads or a presentation rehearsal.

Feature walkthrough: [FEATURE_CLICKTHROUGH.md](FEATURE_CLICKTHROUGH.md). Live capture metadata: features/capture.json (`evidence/features/capture.json`, local artifact). Eleven current feature screenshots cover tools, board in both themes, actual message journey, passport, reader, offline vault, activity settings, Arabic, phone and landscape. Secret invitation/transfer QR codes, room keys and passport files are not published.

The features retain the shared-room-key model. Passports/pairing improve portability without adding verified device identities, forward secrecy or revocation of retained keys. Pairing is same-account, five-minute, single-use and process-local; server restart cancels it. Offline content is a bounded retained local snapshot, not live membership. Files stay online; outbox send is explicit after reconnect/sign-in/unlock. Protected uploads are resumable within existing20MiB limits; expired staging can require choosing the file again. Notifications require Noise to remain open; closed-app push is not implemented. Interface translation can fall back to English for uncovered/server-provided strings. The API scope and deployment limits below still apply.

## Porcelain / Graphite material pass — historical

| Check | Result |
| --- | --- |
| Browser regression | **60/60 Chromium tests passed in 2.3 minutes**, including the existing two-browser encryption, QR, scanner, messages/files, Saved/search/export, settings, diagnostics and recovery flows. |
| New interaction coverage | Pointer-responsive card light stays within a fixed native button target; switching OS reduced motion resets it immediately. Keyboard room activation, 44px touch targets and phone scan/share fallbacks pass. |
| Accessibility | **38 unique axe page-state audits**, with no reported WCAG A/AA violations, covering both updated palettes, enlarged/high-contrast controls and phone states. Real screen-reader and physical-device testing remain separate work. |
| Local visual review | **22 captured states**: 16 landing/sandbox/encryption/workspace/guide/files/Saved views plus 6 phone room-list/scanner/public-app-sharing views across both palettes. Desktop 1440×1000, phone 375×812 and short landscape 812×375 were inspected. Captures report zero page errors; supplemental phone states have no page overflow. |
| Palette/material | Shared semantic tokens replace green/cyan/coral with porcelain/copper/slate blue and graphite/champagne/mist blue. Room cards, Scan invitation, Share app and Explore Noise have filled matte faces, rounded bevels and layered shadows. High contrast/reduced effects provide opaque alternatives. No protocol or storage changes. |
| Rendering | The recoloured smoked-blue/bronze sculpture rendered as actual WebGL on localhost. Card reflection uses Motion values/springs, no pointer-driven React state, and is disabled for touch, reduced motion/effects, low-core devices and hidden tabs. Existing finite-rendering/fallback tests pass. |
| Build/source | Production build, module check (`checkJs=false`), Prettier and whitespace checks pass. Entry 504 kB / 166 kB gzip, lazy Workspace 357 kB / 112 kB gzip, conditional Three 753 kB / 191 kB gzip. Vite still reports the documented chunk-size advisory. No line-coverage measurement is configured. |
| Dependency/source review | Full npm audit reports **0 known advisories**; no dependencies added. The new decorative component has no network, storage or user-text processing. No public security certification is implied. |
| Backend evidence | Python/protocol/storage implementation unchanged in this visual pass. The prior **793 passing Python tests** remain historical backend evidence; the browser suite still executes real diagnostic socket experiments. The only template change is the default browser-chrome colour. |
| Target acceptance | **VERIFIED locally** at http://localhost:5001: current production assets, healthy server, actual light/dark browser canvas/chrome colours and real WebGL. Public deployment acceptance is not applicable to this pass. |

Evidence: light workspace (`evidence/material/workspace-light.png`, local artifact), dark workspace (`evidence/material/workspace-dark.png`, local artifact), phone rooms in light (`evidence/material/room-list-phone-light.png`, local artifact), phone rooms in dark (`evidence/material/room-list-phone-dark.png`, local artifact), scanner (`evidence/material/scanner-phone-dark.png`, local artifact), public app sharing (`evidence/material/share-phone-light.png`, local artifact), light landing (`evidence/material/landing-light.png`, local artifact), dark landing (`evidence/material/landing-dark.png`, local artifact), and capture metadata (`evidence/material/capture.json`, local artifact). Room-invitation secrets are not included in published QR captures.

Browser chrome follows the current canvas colour where supported; the manifest uses porcelain as its default. The local preview was restarted and checked after rebuilding. The visual design is recorded in [MASTER.md](../design-system/noise-chat/MASTER.md). [PRESENTATION_ROADMAP.md](PRESENTATION_ROADMAP.md) contains proposed UX/portability features, clearly separate from this implementation. Encryption/deployment/key limitations below still apply.

## Original Prism results — historical

| Check | Result and scope |
| --- | --- |
| Python | **793 passed in 12.15s**, including bundled Noise vectors, transport, diagnostics, API/security/migration and 36 E2EE boundary cases. The schema 3 → 4 migration preserves legacy history. |
| Browser | **52 Chromium tests passed**, including 14 real Web Crypto/IndexedDB tests and expanded two-browser encrypted-room, QR, recovery, search/export and accessibility flows. The full suite and targeted two-way send flow were executed after integration. |
| Automated accessibility | **30 axe page-state audits** in the browser suite:14 desktop/phone landing/auth/workspace/settings states, 6 command/Saved/export states, install/offline recovery, and 8 QR/scanner/key/enlarged-high-contrast states. No reported WCAG A/AA violations. Separate visual QA also checked both landing themes and touch. These checks do not replace real screen-reader/device testing. |
| Real browser crypto | Independent Node AES-GCM vector, fresh IV/revision, authenticated room/sender/type/request/parent context, account-separated vaults, mismatched keys, tampering, corrupted files, safe file formats, bounded bytes and hashes. No crypto mocks in these tests. |
| Two-browser workflows | Encrypted sends in both directions, QR image generation/download/decoding, anonymous signup preserving fragment keys, replies, reactions, edits/history, Saved, file library, decrypted file download, local search and readable JSON export. Keys never appear in observed request URLs/bodies. |
| Failure recovery | Exact ciphertext packet reused after a lost response and page reload; missing key disables composition; original invitation restores access; altered ciphertext fails closed. Camera denial has text/image fallbacks; unsafe/external links are rejected; acquired camera tracks end immediately on close. |
| Live localhost | Real Noise-acknowledged encrypted messages exchanged between two accounts; four canonical protected messages have empty plaintext content and opaque AES-GCM envelopes. File bytes and metadata are opaque at the API; a real browser download decrypts to the original 91-byte text file. |
| Visuals/rendering | Custom Three.js glass geometry rendered as actual WebGL. The 1.6-second intro settles; independent visual QA measured zero idle animation-frame requests over 500ms. Touch loaded no Three chunk, used no canvas and retained the still. Reduced effects persisted across reload. Theme colour changes are atomic to avoid a low-contrast intermediate frame. |
| Layout/evidence | Desktop 1440×1000, phone 375×812 and landscape 812×375 visually inspected. Separate visual checks cover 320, 768 and 1024 widths. 14 settled localhost screenshots with zero page errors are in `docs/evidence/prism/`. |
| Build/source | Production Vite build, module check (`checkJs=false`), Prettier and whitespace checks pass. Entry approximately 489 kB / 160 kB gzip; lazy workspace 348 kB / 109 kB gzip. Three approximately 753 kB / 191 kB gzip is a separate conditional lazy chunk. Vite reports its bundle-size advisory; rendering/loading are deliberately gated. |
| Dependencies | Full `npm audit`: 0 known advisories. Runtime Python requirements were unchanged; earlier pip-audit/pip-check results remain historical evidence. Advisory scans are not security proofs. |
| Preview/data | Original synthetic Capstone studio room, messages and attachment remain available. New private rooms opt into E2EE; old/public rooms remain server-readable. Failed capture-only room memberships were cleaned up without deleting histories. |
| PWA | Registered worker still caches only the public offline recovery page and icons. Private sessions, room histories, keys, Saved, uploads and file bytes are not service-worker cached. Offline private chat is not implemented. |

## Reproduce

```sh
.venv/bin/python -m pytest tests noiseprotocol/tests -q
cd frontend
npm run check
npm test
npm run build
npm run format:check
npm audit
```

The browser fixture builds unique temporary assets and starts an isolated Flask/database/upload runtime. Its message transport is deterministic for UI/API contracts; actual Noise cryptography is tested separately in Python and the live preview. Browser diagnostics also execute real Noise/TLS socket experiments. Tests do not read or reset the normal preview database. Local traces, reports and axe JSON are under `.local/e2e/`.

Original Prism screenshots:

- Light landing (`evidence/prism/landing-light.png`, local artifact), dark landing (`evidence/prism/landing-dark.png`, local artifact), phone landing (`evidence/prism/landing-phone.png`, local artifact).
- Light encrypted room (`evidence/prism/workspace-light.png`, local artifact), dark encrypted room (`evidence/prism/workspace-dark.png`, local artifact), phone (`evidence/prism/workspace-phone.png`, local artifact), landscape (`evidence/prism/workspace-landscape.png`, local artifact).
- Application QR (`evidence/prism/app-qr.png`, local artifact), scanner alternatives (`evidence/prism/scanner.png`, local artifact), key recovery (`evidence/prism/room-key.png`, local artifact).
- Encrypted file library (`evidence/prism/encrypted-files.png`, local artifact), Saved (`evidence/prism/saved-messages.png`, local artifact), local export (`evidence/prism/local-export.png`, local artifact), accessible settings (`evidence/prism/accessible-settings.png`, local artifact).
- Capture metadata (`evidence/prism/capture.json`, local artifact). QR evidence uses a public app link; secret room-invitation QR images are not published in these screenshots.

Earlier Studio/optical screenshots and dated real Noise/TLS benchmark/security JSON/CSV remain historical evidence. Existing diagnostics still provide eight executed checks and measured TCP benchmarks. No new public proxy, DNS, TLS rollout, native app-store installation or hardware phone certification was performed.

## Security scope and remaining limits

New private rooms created in the UI use shared-room AES-256-GCM keys held by browsers. Protected bodies, versions, reactions, file manifests and bytes are opaque to Flask. **Existing/public rooms, old plaintext history and historical backups remain server-readable.** Room/account/timing/size metadata are visible.

Shared room keys provide no forward secrecy, authenticated individual device identities, or cryptographic member revocation. A key holder who retains ciphertext can continue decrypting it. The originating JavaScript, browser, device and HTTPS origin must be trusted. Keys are account-separated in this browser but persist after logout; site-data deletion loses them. The server cannot recover lost keys. Local drafts, pending operations, decrypted displays and downloaded transcripts are outside server-side confidentiality controls. Deletion does not erase backups or recipients’ copies.

Search runs locally and explicitly bounds scanning to 500 recent messages per room, 5,000 overall and 200 results. Complete-history room exports use a separate bounded endpoint and fail explicitly rather than silently truncate. Readable exports omit room/file keys and edit history; file bytes remain separate. The file library has a 5,000-item room bound, while Saved uses cursor pagination and labels its loaded-result search scope.

Camera integration was exercised with a real scanner/decoder and a synthetic MediaStream, plus actual QR image decoding. Physical camera hardware, VoiceOver/NVDA, long-duration/load behavior, independent penetration testing and disaster recovery were not certified. A phone cannot use this computer’s localhost QR: cross-device use needs a reachable trusted HTTPS origin. Email recovery/verification, moderation, antivirus, device rekeying and self-service account deletion remain outside the implementation. See [E2EE_API.md](E2EE_API.md), [PRISM_GUIDE.md](PRISM_GUIDE.md) and [DEPLOYMENT.md](DEPLOYMENT.md).

## Matte and interactive experience pass — November 14, 2026

This UI pass supersedes the earlier visual counts above. Backend/protocol code and schema were unchanged; the recorded 793-test Python result remains the backend evidence.

- **58/58 Chromium tests passed** in the full suite, including the existing encrypted-room/QR/recovery/transport flows. New coverage exercises sandbox send/save/keyboard tabs/download/reset, real local AES-GCM with fresh packets and tamper rejection, no demo-text network/storage leakage, persistent guide progress and real-action navigation, copying decrypted protected-room text, and clipboard-permission recovery. A final focused guide check additionally covers selected-step visibility after phone resize.
- **38 unique axe page-state audits** passed with no reported WCAG A/AA violations: the earlier 30 states plus sandbox Saved, sample Files, tamper rejection and the walkthrough in each palette. These are automated browser checks, not assistive-technology or physical-device certification.
- Production build, module check (`checkJs=false`), Prettier, whitespace check and full npm audit passed. Dependencies were unchanged; npm audit reported 0 advisories. Entry is approximately 504 kB / 166 kB gzip; lazy Workspace 356 kB / 111 kB gzip. The existing conditional Three chunk remains 753 kB / 191 kB gzip. Vite's chunk-size advisory remains visible.
- Real browser review covered the local encryption success and altered-packet refusal in Chrome. Playwright also captured 16 final localhost screenshots with synthetic data and zero page errors. Desktop 1440×1000, phone 375×812, and landscape 812×375 were inspected. The room list remains reachable in a short window; its command menu still opens the guide.
- Material changes use high-opacity translucent fills, 22px message corners, diffuse elevation, rounded filled controls and an opaque high-contrast/reduced-effects alternative. The message material does not require per-bubble backdrop blur.
- The landing sandbox is temporary local state, limited to six thoughts. Its sample Markdown download is generated locally. The encryption experiment uses fresh non-exportable in-memory keys and actual Web Crypto; it does not call the room API or Noise relay. Guide storage contains account-separated checklist IDs, not message text.

Current evidence: matte workspace (`evidence/matte/workspace-light.png`, local artifact), dark workspace (`evidence/matte/workspace-dark.png`, local artifact), phone (`evidence/matte/workspace-phone.png`, local artifact), landscape (`evidence/matte/workspace-landscape.png`, local artifact), sandbox (`evidence/matte/sandbox-light.png`, local artifact), local decrypt (`evidence/matte/encryption-verified.png`, local artifact), tamper refusal (`evidence/matte/encryption-rejected.png`, local artifact), desktop guide (`evidence/matte/guide-dark.png`, local artifact), phone guide (`evidence/matte/guide-phone.png`, local artifact), and capture metadata (`evidence/matte/capture.json`, local artifact). Earlier Prism images remain dated historical evidence.

The complete user walkthrough is [CLICKTHROUGH.md](CLICKTHROUGH.md). The sourced modern-messenger comparison is [CHAT_APP_COMPARISON.md](CHAT_APP_COMPARISON.md). Existing encryption, public deployment and device/key limitations above continue to apply.
