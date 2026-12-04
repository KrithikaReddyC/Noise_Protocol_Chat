# Browser regression checks

Use Node 24 or newer (minimum 22.12). From `frontend`, install the Chromium binary once with `npx playwright install chromium`, then run `npm test`. Python requirements must be installed in `../.venv`; override that interpreter with `NOISE_E2E_PYTHON`. `NOISE_E2E_PORT` defaults to 5012.

The fixture builds the current frontend into a unique `.local/e2e/run-*` directory, copies public install/offline resources, and starts a separate Flask process/database/upload directory. Tests never open normal preview data. Playwright stops its own server afterward. All accounts, files and messages are synthetic.

Latest complete feature verification: **80 tests passed**, **55 axe audits with zero reported WCAG A/AA violations**. These cover desktop/phone landing/auth/workspace/settings, command/Saved/export, install/offline recovery, QR/scanner/key/high-contrast states and the interactive landing/guide in both palettes. Automated checks complement manual visual/keyboard review and do not replace assistive-technology testing.

| File | Scope |
| --- | --- |
| `auth.spec.js`, `workspace.spec.js` | Validation, private invitations, drafts, search positioning, settings and accepted-request/response-loss/idempotent retry. |
| `messages.spec.js`, `files.spec.js` | Replies/reactions/edit/history/delete, Markdown safety, external-media consent, older-message reactions, upload recovery and original-byte download. |
| `feature-audit.spec.js` | Room lifecycle/roster/invites, composer tools/media focus, multi-room file filters/sorts/downloads, actual transport checks/benchmarks/exports, profile/password/logout/new-password sign-in. |
| `productivity.spec.js` | Private persisted bookmarks, original historical context, permalink clipboard/focus, command keyboard navigation, complete 108-message exports/redactions, phone affordances and six accessibility audits. |
| `navigation-state.spec.js` | Hidden phone chat remains unread, delayed A→B→A history response isolation, retained view preferences, emoji Escape scope and landing-lab destination through signup. |
| `portability-shell.spec.js` | Real manifest/icons/worker, exact public-only cache, install guide, offline navigation/private API failure/reconnection and two accessibility audits. |
| `accessibility.spec.js`, `layout.spec.js`, `optical.spec.js` | Paired-palette audits, landscape/200% text/skip navigation, actual bounded pointer depth, live OS reduced-motion reset, Focus/drafts/dialog exits/preferences and touch stability. |
| `material.spec.js` | Pointer-responsive matte-card light with a fixed click target, immediate OS reduced-motion reset, keyboard room activation, 44px phone targets and usable scan/share alternatives. |
| `matte-experience.spec.js` | Local landing send/save/download/reset, actual local AES-GCM and tamper rejection with no text transmission, persistent guide navigation, decrypted message copying and clipboard fallback. |
| `crypto.spec.js`, `encrypted-workspace.spec.js`, `sharing-accessibility.spec.js` | Real Web Crypto, account-separated IndexedDB keys, ciphertext boundaries, two-browser QR invitation/recovery, protected files/edits/reactions/search/export, exact retries, camera cleanup and accessible key/QR flows. |

The deterministic message transport fixture checks UI/API contracts; it is not a cryptographic test. Python tests verify actual Noise, and the diagnostic browser flow also executes real local Noise/TLS experiments. The response-loss test stores the first accepted send, drops its response, reloads and verifies that retry creates one canonical row.

Reports, axe JSON, downloads and failure traces are stored under `.local/e2e/report-<port>` and `.local/e2e/results-<port>`; port suffixes isolate parallel agents. The latest focused9-case report is copied at `.local/e2e/report-features-focused`; the80-case full pass is recorded in docs/VERIFICATION.md. Run `npx playwright show-report ../.local/e2e/report` to inspect the most recent report. Temporary run folders remain for local inspection.
