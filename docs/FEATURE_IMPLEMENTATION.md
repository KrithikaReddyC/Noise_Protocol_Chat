# Parallel feature implementation

User-authorized scope: nine UX/portability features, implemented by GPT-6.1 Sol agents plus the root integrator. Work is local; no commit or public deployment is part of this pass.

| Workstream | Owner | Files | Acceptance gate | State |
| --- | --- | --- | --- | --- |
| Room Passport and device pairing | recovery_pairing | Recovery modules, pairing.py, focused tests | Real encrypted transfer/recovery, wrong password/expiry/ACL tests, browser walkthrough | Integrated and verified |
| Decisions, measured journey, resumable upload backend | backend_capabilities | app/storage/transport and new tests/modules | Membership/CSRF/bounds/idempotency/migration tests, opaque protected payloads | Integrated and verified |
| Decisions/journey UI, reader, locales/RTL | workspace_capabilities | New components, Messages/panels/Auth/Landing/Productivity | Real API flows, keyboard/local voice, translated navigation/forms, both themes | Integrated and verified |
| Offline vault/outbox, notifications, adaptive sync, resumable client and integration | root | Offline/Activity/Uploads modules, Workspace/main/api, worker/build config | Encrypted local storage, opt-in shell, exact retry, pause/resume, generic notifications, browser regression | Integrated and verified |

Existing local accounts, messages, uploads and browser keys must be preserved. Existing/public rooms retain labelled server-readable behavior. New feature surfaces must preserve protected-room browser encryption. No stronger device-identity/forward-secrecy claims are introduced.

Final full checks:804 Python tests,80 browser tests,55 automated accessibility audits. See [VERIFICATION.md](VERIFICATION.md) and [FEATURE_CLICKTHROUGH.md](FEATURE_CLICKTHROUGH.md). Three Sol agents completed their owned work and independent handoffs; no merges/commits or public deployment were performed.
