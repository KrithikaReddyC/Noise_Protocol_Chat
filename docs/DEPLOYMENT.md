# Deploy a controlled single-instance service

> Current feature implementation: the nine workspace capabilities and their limits are documented in [FEATURE_CLICKTHROUGH.md](FEATURE_CLICKTHROUGH.md); [VERIFICATION.md](VERIFICATION.md) records the current checks. Earlier offline/proposal descriptions below are historical.

The local preview is available on http://localhost:5001. No public service has been deployed during this work. This document prepares a small controlled deployment; it does not certify the system or solve public-service operations.

## Runtime boundary

Use Linux or macOS, Python 3.11+, the pinned runtime requirements, the bundled Noise package, and built frontend assets. Run the app as a dedicated non-root user. The included configuration uses one Gunicorn process with eight threads. **Keep workers=1 and preload_app=False**: the process owns a relay thread, account connections, rate windows and diagnostic jobs. Multiple workers would split those states; preloading before fork would strand the relay thread. Do not expose the relay port.

Install/build using LOCAL_SETUP.md. Create a private writable data directory owned by the service account (mode 0700). Configure the values from `.env.example` through your service manager's protected environment file; Python does not automatically read a .env file.

- `NOISE_ENV=production` enforces HTTPS for application requests and enables secure cookies.
- Generate a unique `NOISE_SECRET_KEY` with `.venv/bin/python -c 'import secrets; print(secrets.token_urlsafe(48))'`. Keep it outside Git and do not reuse the example placeholder.
- `NOISE_DATA_DIR=/var/lib/noise-chat` isolates the database, uploads and keys together.
- `NOISE_TRUSTED_HOSTS=chat.example.com` must contain your real hostnames.
- Set `NOISE_TRUST_PROXY=1` only behind exactly one trusted reverse proxy. The app trusts one forwarded-for/proto/host hop, so the WSGI port must be inaccessible to clients.
- `GIPHY_API_KEY` is optional; it is a server secret. Without it the application provides an honest unavailable state plus image links/local attachments.

Run from the repository root:

```sh
.venv/bin/gunicorn --config deploy/gunicorn.conf.py web_ui.app:app
```

It binds only to 127.0.0.1:5001. Put a TLS reverse proxy in front of it and use the real DNS name in `deploy/Caddyfile.example`. Keep the proxy/body size limit at least 21 MB so the app can return its own 20 MiB validation. Have your service manager restart the process after a failure; start only one instance against the data directory. Keep request URL logging disabled or redact invitations/search queries. Restrict filesystem, service account and backup access.

The supplied WSGI configuration was smoke-tested locally with production settings: HTTPS gate, Secure/HttpOnly cookies, HSTS, trusted host rejection, health and blocked legacy static paths. DNS, a real TLS certificate, reverse-proxy deployment and recovery under real server failure have not been provisioned or tested here.

Reference behavior: [Flask's Gunicorn guide](https://flask.palletsprojects.com/en/stable/deploying/gunicorn/) and [trusted proxy guidance](https://flask.palletsprojects.com/en/stable/deploying/proxy_fix/).

## Data and backup recovery

Back up the entire `NOISE_DATA_DIR` after stopping the service for a consistent snapshot. On the default local layout, back up `web_ui/users.db`, `web_ui/uploads/` and `.local/` together instead. Include the SQLite WAL/SHM files if taking a stopped-filesystem snapshot. Do not copy only the database while writes continue; use SQLite's backup API plus a consistent attachment/key snapshot if you need online backups.

The 32-byte `storage.key` is required to read encrypted attachments. The relay's `transport-server.key` preserves its identity; the session signing secret protects browser sessions. Protect backup copies as carefully as active data. Test restore in an isolated data directory and verify a known message and byte-identical attachment before relying on a backup policy.

First startup preserves original legacy DB/JSON/uploads in `backups/pre-hardening-*`. Original plaintext uploads can remain at their legacy paths as well. They are blocked from public static access, but filesystem/backup readers can still read them. Establish a retention policy after confirming the migration, rather than deleting the only original copy. Account hashes are preserved; author ownership is only assigned when legacy sender evidence is unambiguous.

## Security scope and operations still required

New private rooms created in the UI use browser AES-256-GCM for message bodies, versions, reactions, and file contents/manifests. Flask stores opaque ciphertext; the Noise hop acknowledges opaque envelopes (bounded fragments for larger envelopes). Legacy/public rooms remain server-readable, including old plaintext history and server-keyed files. HTTPS and a trusted origin remain essential: delivered JavaScript can access local keys. Room/account/timing/size metadata remain visible. This shared-room-key design provides no forward secrecy, device authentication, or cryptographic member revocation. See [E2EE_API.md](E2EE_API.md).

Automated tests cover specific authorization, protocol and UI behavior. They cannot establish absence of vulnerabilities. Before broad public access, assign an operator for abuse response, account support, dependency patching, monitoring, disk/DB growth, backup retention and incident recovery. Current rate limits and job queues are process-local; files have quotas but messages/account creation are not a full resource-abuse solution. Uploaded files are treated as downloads with a sandbox CSP, but no antivirus/moderation pipeline is provided. Email verification/reset and self-service account deletion are not implemented. Password changes revoke other sessions; forgotten-password support requires an operator workflow.

For larger deployments, move job/rate state to shared infrastructure, use a database/service architecture suited to multiple workers, and re-evaluate the threat model. Do not increase Gunicorn worker count without those changes.

## QR and browser keys

Camera scanning requires HTTPS (localhost is permitted by browsers) and explicit permission; the application also supports image upload and manual links. Keep `camera=(self)` and the scoped `worker-src self blob:` policy for the bundled decoder. A localhost QR cannot open this computer from a phone. Use a reachable trusted HTTPS deployment for cross-device demonstrations; no public tunnel is enabled by local setup.

Room invitations contain a secret fragment. Never send full invitations to analytics, third-party QR services, logs, support tickets, or URL shorteners. The app generates/decodes QR codes locally and removes key fragments before auth navigation. Browser key storage is account-separated but stays on the device after logout. Browser data deletion, a new origin/port, or another browser needs the original invitation again; server backups do not recover keys.
