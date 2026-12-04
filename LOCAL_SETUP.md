# Local setup

Use **Python 3.11+**, **Node.js 24** (minimum 22.12), npm and a modern browser. This checkout contains the new Noise_Protocol_Chat repository and the hardened application described in README.md.

## Get this review branch

For a fresh checkout of the updated application:

```sh
git clone --branch feature/capstone-secure-workspace https://github.com/KrithikaReddyC/Noise_Protocol_Chat.git
cd Noise_Protocol_Chat
```

The review branch contains the updated application. The repository's `main` branch is unchanged by this publication.

## Automatic setup

From the repository root:

```sh
python3 install.py --dev
.venv/bin/python run_local.py
```

Windows uses `.venv\Scripts\python.exe`. The installer reuses `.venv` and preserves local accounts/history. It installs the bundled Noise library from the correct `./noiseprotocol` directory and builds the browser assets with `npm ci`.

Open **http://localhost:5001** or **http://localhost:5001/app**. Sign up with a unique username and a password of at least 12 characters. The authenticated Noise relay connects automatically when needed. Use a private room and its invitation link for a two-account demo; both browsers must reach this same server.

## Manual setup

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements-dev.txt -e ./noiseprotocol
cd frontend
npm ci
npm run build
cd ..
.venv/bin/python run_local.py
```

If packages and build already exist, just run the final command. After frontend edits run `npm run build` again and refresh the browser. After Python edits restart the launcher. The checked-in `.nvmrc` selects Node 24 when using nvm.

The launcher binds Flask to **127.0.0.1:5001** and its Noise relay to **127.0.0.1:8765**. Both remain local to this computer. Choose other ports if occupied:

```sh
.venv/bin/python run_local.py --web-port 5002 --chat-port 8766
```

Ctrl-C stops both services. Do not start the original CLI chat server alongside this launcher; the new web transport owns its relay. The Flask development server is for local preview. Public deployment uses [the WSGI/HTTPS configuration](docs/DEPLOYMENT.md).

The preview started during this session records its PID in `.local/server.pid` and output in `.local/server.log`. Stop that process before launching a second copy on the same ports.

## Persistent data

The default location preserves the previous checkout's data:

| Location | Content |
| --- | --- |
| `web_ui/users.db` | Accounts, canonical room history, membership, edits, sessions |
| `web_ui/uploads/` | Encrypted active attachments; pre-migration originals may also remain |
| `.local/storage.key` | Attachment encryption key; loss makes encrypted files unreadable |
| `.local/transport-server.key` | Pinned relay transport identity |
| `.local/session-secret` | Random local browser-session signing secret |
| `.local/backups/pre-hardening-*` | Original database/JSON/uploads before lossless migration |
| `web_ui/chat_data.json` | Retained legacy source; new app writes history to SQLite |

An explicitly supplied `NOISE_DATA_DIR` relocates the database, uploads and keys together. This creates an independent workspace, not a copy of the default accounts:

```sh
NOISE_DATA_DIR=/absolute/private/path .venv/bin/python run_local.py
```

All runtime files and browser test artifacts are git-ignored. Keep a protected, consistent backup of the database, attachments and keys together. Do not delete the encryption key or publish runtime data.

## Common fixes

- **Missing interface**: run `npm ci` then `npm run build` in `frontend/`.
- **Unsupported Node engine**: use Node 24 (`nvm use` in `frontend/`).
- **Port occupied**: stop the existing preview or choose alternate ports above.
- **Session ended after password change/logout**: sign in again; revocation is intentional.
- **Unconfirmed send**: use the message's Retry action. It preserves the original client ID and prevents duplicate storage after a lost response.
- **GIF provider unavailable**: external provider search is optional. You can paste an HTTPS image/GIF URL; viewers choose whether to load it. Set `GIPHY_API_KEY` on the server only if provider search is required.

Run automated checks and follow the demo guide in [docs/VERIFICATION.md](docs/VERIFICATION.md) and [docs/CAPSTONE_GUIDE.md](docs/CAPSTONE_GUIDE.md).

During the first legacy import, naive timestamps use `America/New_York`. Set `NOISE_LEGACY_TIMEZONE` to the original deployment’s IANA timezone before first startup if that assumption differs. Original timestamps remain in the migration backup.
