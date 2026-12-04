# Noise Prism: current product and presentation guide

> Current feature implementation: the nine workspace capabilities and their limits are documented in [FEATURE_CLICKTHROUGH.md](FEATURE_CLICKTHROUGH.md); [VERIFICATION.md](VERIFICATION.md) records the current checks. Earlier offline/proposal descriptions below are historical.

> The later matte/interactivity pass adds the live landing sandbox, local encryption experiment and Explore Noise guide. See [CLICKTHROUGH.md](CLICKTHROUGH.md) for the current full tour and [VERIFICATION.md](VERIFICATION.md) for current evidence.

November 14, 2026. Open **http://localhost:5001**. This is the current implementation; earlier Studio evidence remains historical. Use a new private room from **Create a room** to demonstrate encryption. Main Room, public rooms, and pre-existing private rooms remain server-readable and are labelled that way.

## What changed

- **Porcelain / Graphite surfaces:** warm porcelain/copper and graphite/champagne palettes across landing, auth, workspace, files, dialogs and settings. Room cards, Scan invitation and Share app have filled matte-glass faces, rounded bevels and layered shadows. Motion drives a soft clipped reflection without moving their hit targets. The custom Three.js artwork uses smoked blue glass and bronze with local lighting and physical transmission. A short entrance settles rather than spinning indefinitely. Touch, hidden tabs, reduced effects/motion and low-power devices use still materials/artwork. Geometry, materials, environment maps, listeners and animation frames are disposed.
- **Browser-held encryption:** AES-256-GCM protects new private-room message bodies, original edit versions, reactions, filenames, MIME, hashes, file keys, and file bytes. Fresh IVs and authenticated context bind each payload to room, sender, request, parent and revision. Protected endpoints reject plaintext rather than falling back.
- **Private-room QR invitations:** QR codes are generated locally, downloadable as PNG, and include the shared key only in the URL fragment. The application strips the fragment before authentication navigation and imports it only after current-account room membership is established. No third-party QR service receives the invitation.
- **Three ways to enter:** camera scanning after an explicit action, QR image upload, or manually pasted links. Invalid schemes and foreign origins are rejected; a decoded destination needs an explicit Open action. Camera tracks stop on closure or when the page becomes hidden.
- **Recovery on another browser:** use the original full invitation or room key in **Room key and recovery**. The shared-key fingerprint can be compared through another trusted channel. Keys are separated by account in IndexedDB and retained after sign-out. Clearing site data removes keys; the server cannot recover them.
- **Local search and exports:** search phrases stay on the device. History is fetched through normal authorized endpoints and matched after decryption. Search explicitly limits itself to 500 recent messages per room, 5,000 overall, and 200 results. Complete available-history exports use the separate bounded export endpoint and decrypt locally; a verification failure produces an error instead of a partial readable file. Readable JSON omits room and file keys. Downloaded transcripts are plaintext local copies.
- **Accessible comfort:** persistent 100/115/130% reading sizes, high contrast, separate reduced-motion and reduced-effects settings, keyboard command navigation and focus return. Camera access is optional. Every key/QR operation has a usable text alternative.

## An eight-minute demonstration

1. Open the landing page in both themes. Show the 3D response, then **Reduce effects**. The still remains intentional and useful.
2. Create a private room. The creation form explains what is encrypted and what metadata stays visible. Point out the room’s **End-to-end encrypted** strip.
3. Invite a second browser profile using the QR image or full link. Complete signup and Join room. Explain that a QR code carries both authorization information and a shared key; it is a secret invitation.
4. Exchange a Unicode message, reply, add/remove a reaction, edit it, and inspect edit history. Save a message and open **Saved**; the current original remains linked.
5. Share a text or image file. Download it from chat and the file library. The browser verifies and decrypts before creating the local download.
6. In browser Network tools, inspect a message request: there is an envelope, IV, ciphertext and routing context; no message `content` field or room key. The server JSON export likewise contains ciphertext. This demonstrates the implemented boundary, not an independent security certification.
7. Search a distinctive word and export readable Markdown/JSON. Search phrases and the readable transcript are produced locally. A fresh profile with the same account but no invitation can see membership and ciphertext, but cannot read protected content until the key is imported.
8. Set larger reading text, high contrast and reduced motion. Finish in the Transport lab with real Noise/TLS experiments. Those measurements evaluate the separate server-side transport; the glass sculpture does not visualize measured cryptography.

## Boundaries to explain accurately

This is shared-room-key encryption, **not Signal or MLS**. It provides neither forward secrecy nor authenticated device identities nor cryptographic member revocation. Leaving a room prevents future authorized API access but does not erase ciphertext, exported copies, or keys someone retained. A key holder who obtains ciphertext can decrypt it. Share invitations privately and compare fingerprints through another trusted channel; a matching fingerprint identifies a key, not a person.

The server sees room names/descriptions, accounts/membership, senders, timestamps, message IDs, attachment ciphertext sizes and hashes. Local drafts, pending retries, decrypted displays and key storage are available to the browser/device. A compromised browser or origin-delivered JavaScript can read keys. HTTPS, origin integrity, XSS defenses and a trusted device remain essential. Legacy plaintext and historical backups are not retroactively encrypted.

A **localhost QR works on this computer**. A phone interprets localhost as the phone itself. A real cross-device demonstration needs the same reachable trusted HTTPS origin; HTTP LAN addresses generally cannot use Web Crypto or the camera. No public tunnel or deployment is enabled by setup. The PWA stores only public offline recovery assets; offline private chat is not implemented.

## Useful next additions

| Addition | Problem solved | Scope |
| --- | --- | --- |
| Reviewed device identities and group rekeying | Shared invitation keys cannot verify individual devices or revoke retained keys | Major security architecture; use a reviewed protocol and independent review |
| Password-protected key recovery package | Moving browsers without retaining an invitation is difficult | Versioned local encrypted export/import with strong passphrase derivation and recovery UX |
| Encrypted resumable file transfers | An interrupted larger upload must currently restart | Chunk authentication, retry/idempotency, progress and resumable cleanup |
| Local-only screen-reader and dictation refinement | Keyboard/axe checks cannot replace real assistive-technology use | Test with VoiceOver/NVDA users; voice features must make any external processing explicit |

Do not present these next additions as implemented. Current checks and screenshots are recorded in [VERIFICATION.md](VERIFICATION.md). Protocol/API details are in [E2EE_API.md](E2EE_API.md).
