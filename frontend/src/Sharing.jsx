import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Copy,
  Download,
  KeyRound,
  QrCode,
  ScanLine,
  Upload,
  ShieldCheck,
} from 'lucide-react';
import { Button, Dialog, ErrorNotice, Field } from './ui';
import { currentAccount, isEncryptedRoom, saveBlob } from './api';
import { exportRoomKey, getRoomSecret, storeRoomKey, keyFingerprint } from './crypto';

export function parseNoiseLink(value) {
  let url;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error('Use a complete Noise invitation or app link.');
  }
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.origin !== location.origin ||
    url.username ||
    url.password ||
    !['/', '/app', '/login', '/signup'].includes(url.pathname)
  )
    throw new Error(
      'Use a Noise link from this server. External sites and other link types are not opened.',
    );
  const room = url.searchParams.get('room'),
    invite = url.searchParams.get('invite'),
    fragment = new URLSearchParams(url.hash.slice(1));
  if (room && !/^[a-zA-Z0-9-]{1,80}$/.test(room)) throw new Error('This room link is not valid.');
  if (invite && !/^[a-zA-Z0-9_-]{1,100}$/.test(invite))
    throw new Error('This invitation code is not valid.');
  if (
    fragment.has('key') &&
    (!/^[A-Za-z0-9_-]{43}$/.test(fragment.get('key')) || fragment.get('room') !== room)
  )
    throw new Error('The room key in this invitation is incomplete. Ask for a fresh link.');
  return url;
}
export function LocalLinkNote() {
  const local = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(location.hostname);
  return (
    <p className="sharing-note">
      {local
        ? 'Local preview: this address works on this computer. A phone needs a reachable HTTPS deployment; localhost on a phone points to the phone itself.'
        : 'Camera scanning needs HTTPS and permission. You can always upload a QR image or paste its link.'}
    </p>
  );
}
export function QrCard({ value, label = 'Noise invitation' }) {
  const [image, setImage] = useState(''),
    [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    import('qrcode')
      .then((module) =>
        (module.default || module).toDataURL(value, {
          width: 384,
          margin: 4,
          errorCorrectionLevel: 'M',
          color: { dark: '#071f25', light: '#ffffff' },
        }),
      )
      .then((data) => {
        if (active) setImage(data);
      })
      .catch(() => {
        if (active) setError('QR generation is unavailable. Copy the link below instead.');
      });
    return () => {
      active = false;
    };
  }, [value]);
  return (
    <div className="qr-card">
      {error ? (
        <ErrorNotice>{error}</ErrorNotice>
      ) : image ? (
        <>
          <img
            src={image}
            alt={`QR code for ${label}. The same destination is available in the link field.`}
            width="240"
            height="240"
          />
          <a className="button secondary" href={image} download="noise-invitation-qr.png">
            <Download size={17} />
            Save QR image
          </a>
        </>
      ) : (
        <p role="status">Preparing QR…</p>
      )}
    </div>
  );
}
export function ShareDialog({ room, onClose }) {
  const [link, setLink] = useState(''),
    [copied, setCopied] = useState(false),
    [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    (async () => {
      const url = new URL(room ? '/app' : '/', location.origin);
      if (room) {
        url.searchParams.set('room', room.id);
        if (room.invite_code) url.searchParams.set('invite', room.invite_code);
        if (isEncryptedRoom(room)) {
          const recovery = await exportRoomKey(currentAccount().id, room.id);
          if (!recovery || recovery.key_id !== room.key_id)
            throw new Error(
              'Unlock this room with its original key before sharing an encrypted invitation.',
            );
          url.hash = new URLSearchParams({ key: recovery.secret, room: room.id }).toString();
        }
      }
      if (active) setLink(url.href);
    })().catch((error) => {
      if (active) setError(error.message);
    });
    return () => {
      active = false;
    };
  }, [room?.id]);
  return (
    <Dialog
      open
      onClose={onClose}
      title={room ? 'Bring someone into the conversation' : 'Take Noise with you'}
      description={
        room ? `Share ${room.name} by link or QR.` : 'Open this Noise server on another device.'
      }
      className="sharing-dialog"
    >
      {error && <ErrorNotice>{error}</ErrorNotice>}
      {link && (
        <>
          <QrCard value={link} label={room?.name || 'this application'} />
          <label className="field-label" htmlFor="room-invite-link">
            {room ? 'Invitation link' : 'Application link'}
          </label>
          <div className="copy-field">
            <input
              id="room-invite-link"
              value={link}
              readOnly
              onFocus={(event) => event.target.select()}
            />
            <Button
              icon={copied ? Check : Copy}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(link);
                  setCopied(true);
                } catch {
                  setError('Select the link and copy it with your keyboard.');
                }
              }}
            >
              {copied ? 'Copied' : 'Copy'}
            </Button>
          </div>
        </>
      )}
      <p className="sharing-note">
        {isEncryptedRoom(room)
          ? 'This invitation includes the room’s secret key. Anyone with the full link and an account can join and decrypt its history. Share it privately. The key stays in the URL fragment and is never sent to the server.'
          : room
            ? 'Anyone with this link and a Noise account can join. This room is server-readable.'
            : 'Sign in or create an account after opening the app.'}
      </p>
      <LocalLinkNote />
    </Dialog>
  );
}
export function ScanDialog({ onClose }) {
  const video = useRef(null),
    scanner = useRef(null),
    mounted = useRef(true),
    fileRef = useRef(null),
    generation = useRef(0);
  const [busy, setBusy] = useState(false),
    [camera, setCamera] = useState(false),
    [value, setValue] = useState(''),
    [destination, setDestination] = useState(null),
    [error, setError] = useState('');
  const stop = () => {
    generation.current++;
    const instance = scanner.current;
    instance?.pause(true);
    video.current?.srcObject?.getTracks().forEach((track) => track.stop());
    instance?.destroy();
    scanner.current = null;
    if (mounted.current) {
      setCamera(false);
      setBusy(false);
    }
  };
  useEffect(() => {
    mounted.current = true;
    const hidden = () => {
      if (document.hidden) stop();
    };
    document.addEventListener('visibilitychange', hidden);
    return () => {
      mounted.current = false;
      stop();
      document.removeEventListener('visibilitychange', hidden);
    };
  }, []);
  const accept = (value) => {
    try {
      const url = parseNoiseLink(value);
      setDestination(url);
      setError('');
      setValue(value);
      stop();
    } catch (error) {
      setError(error.message);
    }
  };
  const start = async () => {
    if (busy || camera) return;
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setError(
        'Camera scanning needs HTTPS or localhost. Upload a QR image or paste the link below.',
      );
      return;
    }
    const token = ++generation.current;
    setBusy(true);
    setError('');
    try {
      const { default: QrScanner } = await import('qr-scanner');
      if (!mounted.current || token !== generation.current) return;
      const instance = new QrScanner(
        video.current,
        (result) => accept(typeof result === 'string' ? result : result.data),
        {
          preferredCamera: 'environment',
          returnDetailedScanResult: true,
          maxScansPerSecond: 8,
          highlightScanRegion: true,
        },
      );
      scanner.current = instance;
      await instance.start();
      if (!mounted.current || token !== generation.current) {
        instance.destroy();
        return;
      }
      setCamera(true);
    } catch {
      if (mounted.current && token === generation.current) {
        stop();
        setError(
          'The camera could not be opened. Check browser permission, upload a QR image, or paste the invitation.',
        );
      }
    } finally {
      if (mounted.current && token === generation.current) setBusy(false);
    }
  };
  const scanImage = async (file) => {
    if (!file) return;
    stop();
    setError('');
    setBusy(true);
    const token = ++generation.current;
    try {
      if ((file.type && !file.type.startsWith('image/')) || file.size > 10 * 1024 * 1024)
        throw new Error('Choose a QR image under 10 MB.');
      const { default: QrScanner } = await import('qr-scanner');
      const result = await QrScanner.scanImage(file, { returnDetailedScanResult: true });
      if (mounted.current && token === generation.current) accept(result.data);
    } catch (error) {
      if (mounted.current && token === generation.current)
        setError(
          error.message?.startsWith('Choose')
            ? error.message
            : 'No readable Noise QR code was found. Try a clearer image or paste its link.',
        );
    } finally {
      if (mounted.current && token === generation.current) setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title="Scan your way into Noise"
      description="Use a camera, a QR image, or an invitation link."
      className="scan-dialog"
    >
      {error && <ErrorNotice>{error}</ErrorNotice>}
      <div className={`scan-viewport ${camera ? 'active' : ''}`}>
        <video ref={video} muted playsInline aria-label="QR camera preview" />
        {!camera && (
          <div className="scan-placeholder">
            <ScanLine size={48} />
            <span>Camera is off</span>
          </div>
        )}
      </div>
      <div className="button-row">
        <Button icon={Camera} loading={busy} onClick={camera ? stop : start}>
          {camera ? 'Stop camera' : 'Start camera'}
        </Button>
        <Button
          variant="secondary"
          icon={Upload}
          disabled={busy}
          onClick={() => fileRef.current?.click()}
        >
          Upload QR image
        </Button>
      </div>
      <input
        className="sr-only"
        type="file"
        accept="image/*"
        ref={fileRef}
        aria-label="Choose QR image"
        onChange={(event) => scanImage(event.target.files[0])}
      />
      <form
        onSubmit={(event) => {
          event.preventDefault();
          accept(value);
        }}
        className="dialog-form"
      >
        <Field label="Or paste a Noise link" id="scan-link">
          <input
            id="scan-link"
            type="text"
            value={value}
            onChange={(event) => {
              setValue(event.target.value);
              setDestination(null);
            }}
            autoComplete="off"
            spellCheck="false"
            placeholder={location.origin + '/app?room=…'}
          />
        </Field>
        <Button variant="secondary" icon={QrCode} type="submit" disabled={!value.trim()}>
          Check link
        </Button>
      </form>
      {destination && (
        <div className="scan-result" role="status">
          <ShieldCheck size={22} />
          <div>
            <strong>
              {destination.searchParams.has('room')
                ? 'Room invitation ready'
                : 'Noise application link'}
            </strong>
            <p>
              {destination.origin} ·{' '}
              {destination.searchParams.has('room')
                ? 'Room ' + destination.searchParams.get('room')
                : 'Home'}
            </p>
            <Button onClick={() => location.assign(destination.href)}>
              Open {destination.searchParams.has('room') ? 'room' : 'Noise'}
            </Button>
          </div>
        </div>
      )}
      <LocalLinkNote />
    </Dialog>
  );
}
export function RoomKeyDialog({ room, userId, onClose, onUnlocked }) {
  const [value, setValue] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const importKey = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      let secret = value.trim();
      if (secret.includes('://')) {
        const url = parseNoiseLink(secret);
        if (url.searchParams.get('room') !== room.id)
          throw new Error('This invitation belongs to a different room.');
        secret = new URLSearchParams(url.hash.slice(1)).get('key') || '';
      }
      await storeRoomKey(userId, room.id, secret, room.key_id);
      await onUnlocked();
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title="Your key. Your conversation."
      description="Room keys stay in this browser, separated by account."
      className="room-key-dialog"
    >
      <div className="key-identity">
        <KeyRound size={28} />
        <div>
          <strong>{room.name}</strong>
          <small>Room key fingerprint</small>
          <code>{keyFingerprint(room.key_id)}</code>
        </div>
      </div>
      <p>
        The key unlocks messages, reactions, and file contents. Compare this fingerprint with a
        trusted participant through another channel. It identifies a shared key; it does not verify
        a person’s identity.
      </p>
      {error && <ErrorNotice>{error}</ErrorNotice>}
      <form onSubmit={importKey} className="dialog-form">
        <Field
          label="Full invitation link or room key"
          id="import-room-key"
          hint="Use the original invitation on a new browser or device."
        >
          <input
            id="import-room-key"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            autoComplete="off"
            spellCheck="false"
            type="password"
            required
          />
        </Field>
        <Button type="submit" icon={KeyRound} loading={busy} disabled={!value.trim()}>
          Unlock on this device
        </Button>
      </form>
      <p className="sharing-note">
        Keys remain on this device after sign out. Clearing browser data removes them. Keep your
        original invitation securely; the server cannot recover a lost key. Existing key holders
        retain access to ciphertext they already have.
      </p>
    </Dialog>
  );
}
