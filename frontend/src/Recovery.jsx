import React, { useEffect, useRef, useState } from 'react';
import { Button, Dialog, ErrorNotice, Field } from './ui';
import { api, isEncryptedRoom, saveBlob } from './api';
import { listRoomKeys, keyFingerprint } from './crypto';
import { QrCard } from './Sharing';
import {
  adoptRecovery,
  collectRecovery,
  decryptPassport,
  encryptPassport,
  pairingChannel,
  pairingIdentity,
  previewRecovery,
} from './RecoveryCrypto';
import './Recovery.css';

function Choices({ rooms, selected, setSelected }) {
  return (
    <div className="recovery-rooms">
      {rooms.map((room) => (
        <label key={room.id || room.room_id} className="recovery-room">
          <input
            type="checkbox"
            checked={selected.includes(room.id || room.room_id)}
            disabled={room.allowed === false}
            onChange={(event) => {
              const id = room.id || room.room_id;
              setSelected(
                event.target.checked ? [...selected, id] : selected.filter((item) => item !== id),
              );
            }}
          />
          <span>
            <strong>{room.name}</strong>
            {room.status && <small>{room.status}</small>}
            {room.key_id && <code>{keyFingerprint(room.key_id)}</code>}
          </span>
        </label>
      ))}
    </div>
  );
}

export function RecoveryDialog({ userId, onClose, onRecovered = () => {} }) {
  const [tab, setTab] = useState('passport'),
    [rooms, setRooms] = useState([]),
    [selected, setSelected] = useState([]);
  const [passphrase, setPassphrase] = useState(''),
    [raw, setRaw] = useState(''),
    [payload, setPayload] = useState(null),
    [preview, setPreview] = useState([]),
    [restoreIds, setRestoreIds] = useState([]);
  const [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false);
  const [link, setLink] = useState(''),
    [pair, setPair] = useState(null),
    [status, setStatus] = useState(null),
    [sas, setSas] = useState('');
  const transferPayload = useRef(null);
  const active = useRef(null),
    alive = useRef(true),
    polling = useRef(false);
  useEffect(() => {
    alive.current = true;
    (async () => {
      try {
        const [{ rooms }, keys] = await Promise.all([api('/api/rooms'), listRoomKeys(userId)]);
        if (alive.current)
          setRooms(
            rooms.filter(
              (room) =>
                room.is_member &&
                isEncryptedRoom(room) &&
                keys.some((key) => key.room_id === room.id && key.key_id === room.key_id),
            ),
          );
      } catch (error) {
        if (alive.current) setError(error.message);
      }
    })();
    const fragment = new URLSearchParams(location.hash.slice(1));
    if (fragment.has('pair')) {
      setLink(location.href);
      setTab('pairing');
      history.replaceState(history.state, '', location.pathname + location.search);
    }
    return () => {
      alive.current = false;
      if (active.current)
        api('/api/pairing/' + active.current.id, { method: 'DELETE' }).catch(() => {});
      active.current = null;
    };
  }, [userId]);
  async function perform(fn) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await fn();
    } catch (error) {
      if (alive.current) setError(error.message);
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  async function showPreview(value, pairingId = null) {
    const rows = await previewRecovery(userId, value);
    if (!alive.current || (pairingId && active.current?.id !== pairingId)) return;
    transferPayload.current = pairingId;
    setPayload(value);
    setPreview(rows);
    setRestoreIds(rows.filter((room) => room.allowed).map((room) => room.room_id));
  }
  async function cancel() {
    const current = active.current;
    active.current = null;
    setPair(null);
    setStatus(null);
    setSas('');
    setPayload(null);
    setPreview([]);
    if (current) await api('/api/pairing/' + current.id, { method: 'DELETE' }).catch(() => {});
  }
  async function begin(receiving) {
    await cancel();
    const identity = await pairingIdentity();
    let id;
    if (receiving) {
      let value = link.trim();
      if (value.includes('://')) {
        const url = new URL(value);
        if (url.origin !== location.origin || !['/app', '/'].includes(url.pathname))
          throw new Error('Use a device transfer link from this server.');
        value = new URLSearchParams(url.hash.slice(1)).get('pair') || '';
      }
      if (!/^[A-Za-z0-9_-]{43}$/.test(value))
        throw new Error('Paste the complete transfer link or code.');
      id = value;
      await api('/api/pairing/' + id + '/join', {
        method: 'POST',
        data: { public_key: identity.publicKey },
      });
    } else {
      if (!selected.length) throw new Error('Select the encrypted rooms to transfer.');
      ({ pairing_id: id } = await api('/api/pairing', {
        method: 'POST',
        data: { public_key: identity.publicKey },
      }));
    }
    const current = {
      id,
      identity,
      role: receiving ? 'target' : 'source',
      roomIds: [...selected],
      approved: false,
      sent: false,
      opened: false,
    };
    active.current = current;
    setPair({ id, role: current.role });
  }
  useEffect(() => {
    if (!pair) return;
    const poll = async () => {
      const current = active.current;
      if (!current || polling.current) return;
      polling.current = true;
      try {
        const next = await api('/api/pairing/' + current.id);
        if (active.current !== current || !alive.current) return;
        setStatus(next);
        if (next.completed) {
          active.current = null;
          setPair(null);
          setSas('');
          setNotice('The receiving device restored its selected room keys. Transfer complete.');
          return;
        }
        if (next.target_key && !current.channel) {
          current.channel = await pairingChannel(
            current.identity,
            current.id,
            next.source_key,
            next.target_key,
          );
          if (active.current !== current) return;
          setSas(current.channel.sas);
        }
        if (current.channel && current.approved && next.source_approved && next.target_approved) {
          if (current.role === 'source' && !current.sent) {
            current.sent = true;
            const content = await collectRecovery(userId, current.roomIds);
            const envelope = await current.channel.seal(content);
            if (active.current !== current) return;
            await api('/api/pairing/' + current.id + '/payload', {
              method: 'POST',
              data: envelope,
            });
            setNotice('Encrypted keys sent. Finish restoring on the receiving device.');
          }
          if (current.role === 'target' && next.payload && !current.opened) {
            current.opened = true;
            await showPreview(await current.channel.open(next.payload), current.id);
            setNotice('Both devices approved. Review the verified rooms before restoring.');
          }
        }
      } catch (error) {
        if (active.current === current && alive.current) {
          setError(error.message);
          setPayload(null);
          setPreview([]);
          active.current = null;
          setPair(null);
          setSas('');
        }
      } finally {
        polling.current = false;
      }
    };
    poll();
    const timer = setInterval(poll, 1500);
    return () => clearInterval(timer);
  }, [pair, userId]);
  async function restore() {
    if (transferPayload.current) {
      const current = active.current;
      if (!current || current.id !== transferPayload.current || !current.approved)
        throw new Error('This transfer expired or was cancelled. Start a fresh transfer.');
      const verified = await api('/api/pairing/' + current.id);
      if (!verified.source_approved || !verified.target_approved || verified.completed)
        throw new Error('Both devices must approve this active transfer.');
    }
    await adoptRecovery(userId, payload, restoreIds);
    setPayload(null);
    setPreview([]);
    setRaw('');
    setPassphrase('');
    if (active.current?.role === 'target') {
      await api('/api/pairing/' + active.current.id + '/complete', { method: 'POST', data: {} });
      active.current = null;
      setPair(null);
      setStatus(null);
      setSas('');
    } else await cancel();
    setNotice('Verified room keys restored on this device.');
    await onRecovered();
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title="Room passport & devices"
      description="Keep encrypted room access with you."
      className="recovery-dialog"
    >
      <p>
        Room keys stay in your browser, separated by account. Passports encrypt a local backup.
        Device transfer works only between two sessions signed in to the same account. This
        transfers shared room keys; it is not a new verified identity protocol.
      </p>
      <div className="recovery-tabs">
        <Button
          disabled={!!pair}
          variant={tab === 'passport' ? 'primary' : 'secondary'}
          aria-pressed={tab === 'passport'}
          onClick={() => setTab('passport')}
        >
          Encrypted passport
        </Button>
        <Button
          disabled={!!pair}
          variant={tab === 'pairing' ? 'primary' : 'secondary'}
          aria-pressed={tab === 'pairing'}
          onClick={() => setTab('pairing')}
        >
          Trusted device transfer
        </Button>
      </div>
      {error && <ErrorNotice>{error}</ErrorNotice>}
      {notice && <p role="status">{notice}</p>}
      {tab === 'passport' ? (
        <>
          <h3>Create a passport</h3>
          <p>
            Select rooms whose keys are on this browser. Store the downloaded passport and its
            passphrase securely.
          </p>
          <Choices rooms={rooms} selected={selected} setSelected={setSelected} />
          {!rooms.length && <p>No encrypted room keys are available on this browser.</p>}
          <Field
            label="Passport passphrase"
            id="passport-passphrase"
            hint="At least 12 characters. This never leaves your browser."
          >
            <input
              id="passport-passphrase"
              type="password"
              autoComplete="new-password"
              minLength={12}
              maxLength={1024}
              value={passphrase}
              onChange={(event) => setPassphrase(event.target.value)}
            />
          </Field>
          <Button
            loading={busy}
            disabled={!selected.length || passphrase.length < 12}
            onClick={() =>
              perform(async () => {
                const encrypted = await encryptPassport(userId, selected, passphrase);
                saveBlob(
                  new Blob([encrypted], { type: 'application/json' }),
                  'noise-room-passport.json',
                );
                setPassphrase('');
                setNotice(
                  'Encrypted passport downloaded. Your passphrase is required to restore it.',
                );
              })
            }
          >
            Download encrypted passport
          </Button>
          <h3>Restore a passport</h3>
          <Field label="Passport file" id="passport-file">
            <input
              id="passport-file"
              type="file"
              accept=".json,application/json"
              onChange={(event) =>
                perform(async () => {
                  const file = event.target.files?.[0];
                  if (!file) return;
                  if (file.size > 180000)
                    throw new Error('Passport files must be smaller than 180 KB.');
                  setRaw(await file.text());
                  setPayload(null);
                  setPreview([]);
                })
              }
            />
          </Field>
          <Button
            loading={busy}
            disabled={!raw || passphrase.length < 12}
            onClick={() => perform(async () => showPreview(await decryptPassport(raw, passphrase)))}
          >
            Decrypt and preview
          </Button>
        </>
      ) : (
        <>
          {!pair ? (
            <>
              <h3>Send from this device</h3>
              <Choices rooms={rooms} selected={selected} setSelected={setSelected} />
              <Button
                loading={busy}
                disabled={!selected.length}
                onClick={() => perform(() => begin(false))}
              >
                Create device transfer
              </Button>
              <h3>Receive on this device</h3>
              <Field label="Transfer link or code" id="pairing-link">
                <input
                  id="pairing-link"
                  value={link}
                  onChange={(event) => setLink(event.target.value)}
                  autoComplete="off"
                />
              </Field>
              <Button
                loading={busy}
                disabled={!link.trim()}
                onClick={() => perform(() => begin(true))}
              >
                Connect receiving device
              </Button>
            </>
          ) : (
            <>
              {pair.role === 'source' && (
                <>
                  <QrCard
                    value={location.origin + '/app#pair=' + pair.id}
                    label="Device transfer link"
                  />
                  <Field label="Open on your other signed-in device" id="pairing-share">
                    <input
                      id="pairing-share"
                      readOnly
                      value={location.origin + '/app#pair=' + pair.id}
                      onFocus={(event) => event.target.select()}
                    />
                  </Field>
                </>
              )}
              <p>
                {status ? `Expires in ${status.expires_in} seconds.` : 'Connecting…'} Keep both
                devices open. Closing this dialog cancels the transfer.
              </p>
              {sas ? (
                <>
                  <p>
                    Compare this entire code on both screens through a trusted channel. Approve on
                    both devices only if the codes match.
                  </p>
                  <output className="recovery-sas" aria-label="Device comparison code">
                    {sas}
                  </output>
                  <Button
                    loading={busy}
                    disabled={!!status?.[pair.role + '_approved']}
                    onClick={() =>
                      perform(async () => {
                        const current = active.current;
                        await api('/api/pairing/' + current.id + '/approve', {
                          method: 'POST',
                          data: {},
                        });
                        current.approved = true;
                        setStatus((status) => ({ ...status, [current.role + '_approved']: true }));
                      })
                    }
                  >
                    Codes match — approve this device
                  </Button>
                  <p>
                    {status?.source_approved
                      ? 'Sending device approved. '
                      : 'Waiting for sending approval. '}
                    {status?.target_approved
                      ? 'Receiving device approved.'
                      : 'Waiting for receiving approval.'}
                  </p>
                </>
              ) : (
                <p>Waiting for the other device to connect…</p>
              )}
              <Button variant="secondary" onClick={() => perform(cancel)}>
                Cancel transfer
              </Button>
            </>
          )}
        </>
      )}
      {payload && (
        <section className="recovery-preview">
          <h3>Review rooms before restoring</h3>
          <p>
            Only current memberships with matching fingerprints can be restored. Existing keys are
            never silently replaced.
          </p>
          <Choices rooms={preview} selected={restoreIds} setSelected={setRestoreIds} />
          <Button loading={busy} disabled={!restoreIds.length} onClick={() => perform(restore)}>
            Restore selected room keys
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              setPayload(null);
              setPreview([]);
            }}
          >
            Discard preview
          </Button>
        </section>
      )}
    </Dialog>
  );
}
