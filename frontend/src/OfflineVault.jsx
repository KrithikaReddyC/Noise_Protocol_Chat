import React, { useEffect, useRef, useState } from 'react';
import { LockKeyhole, WifiOff, RefreshCw, Trash2, Send } from 'lucide-react';
import { api, isEncryptedRoom } from './api';
import { Button, Dialog, ErrorNotice, Field, Brand } from './ui';
import { useI18n } from './i18n';
import {
  createOfflineVault,
  unlockOfflineVault,
  listOfflineVaults,
  offlineData,
  lockOfflineVault,
  deleteOfflineVault,
  refreshOfflineVault,
  saveOfflineDraft,
  queueOfflineMessage,
  removeOfflineMessage,
  flushOfflineOutbox,
  configureOfflineShell,
} from './offline';
import './portability.css';
async function snapshot(rooms, selected) {
  const available = (await api('/api/rooms')).rooms.filter(
    (room) => room.is_member && selected.includes(room.id),
  );
  if (available.length !== selected.length)
    throw new Error('Room access changed. Refresh the list and try again.');
  const messages = [];
  for (const room of available) {
    const result = await api(`/api/rooms/${encodeURIComponent(room.id)}/messages?limit=100`);
    for (const message of result.messages) {
      if (message.locked) throw new Error('Unlock every selected room before saving it offline.');
      messages.push({
        id: message.id || message.message_id,
        room_id: room.id,
        content: message.content || '',
        sender: message.display_name || message.sender,
        timestamp: message.timestamp,
        deleted: Boolean(message.deleted),
        filename: message.file_info?.filename || null,
      });
    }
  }
  return {
    rooms: available.map(({ id, name, encryption_mode, key_id }) => ({
      id,
      name,
      encryption_mode,
      key_id,
    })),
    messages,
    saved_at: new Date().toISOString(),
  };
}
export function OfflineVaultPanel({ user = null, onConnected = () => location.assign('/app') }) {
  const { t } = useI18n(),
    [vaults, setVaults] = useState([]),
    [accountId, setAccountId] = useState(user ? String(user.id) : ''),
    [rooms, setRooms] = useState([]),
    [selected, setSelected] = useState([]),
    [passphrase, setPassphrase] = useState(''),
    [confirmation, setConfirmation] = useState(''),
    [days, setDays] = useState('7'),
    [consent, setConsent] = useState(false),
    [data, setData] = useState(() => (user ? offlineData(user.id) : null)),
    [roomId, setRoomId] = useState(''),
    [text, setText] = useState(''),
    [query, setQuery] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [confirmDelete, setConfirmDelete] = useState(false),
    [online, setOnline] = useState(navigator.onLine);
  const alive = useRef(true),
    activity = useRef(Date.now()),
    saveSequence = useRef(0),
    draftTimer = useRef(null);
  const accountRef = useRef(accountId);
  accountRef.current = accountId;
  async function reload() {
    const all = await listOfflineVaults();
    if (!alive.current) return;
    setVaults(all);
    if (!accountId && all.length) setAccountId(all[0].user_id);
  }
  useEffect(() => {
    alive.current = true;
    reload().catch((e) => setError(e.message));
    if (user)
      api('/api/rooms')
        .then((result) => {
          if (alive.current) setRooms(result.rooms.filter((room) => room.is_member));
        })
        .catch((e) => setError(e.message));
    return () => {
      alive.current = false;
      clearTimeout(draftTimer.current);
      if (accountRef.current) lockOfflineVault(accountRef.current);
    };
  }, [user?.id]);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    const touch = () => (activity.current = Date.now());
    const lock = () => {
      clearTimeout(draftTimer.current);
      lockOfflineVault(accountId);
      setData(null);
      setText('');
      setPassphrase('');
    };
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    window.addEventListener('pointerdown', touch);
    window.addEventListener('keydown', touch);
    window.addEventListener('pagehide', lock);
    const timer = setInterval(() => {
      if (data && (Date.now() - activity.current > 300000 || !offlineData(accountId))) lock();
    }, 15000);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
      window.removeEventListener('pointerdown', touch);
      window.removeEventListener('keydown', touch);
      window.removeEventListener('pagehide', lock);
    };
  }, [accountId, data]);
  const exists = vaults.some((item) => item.user_id === accountId),
    current = data?.rooms.find((room) => room.id === roomId);
  async function action(callback) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await callback();
    } catch (e) {
      setError(e.message);
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  function adopt(next) {
    if (!next) {
      setData(null);
      setText('');
      return;
    }
    setData({ ...next });
    if (!roomId || !next.rooms.some((room) => room.id === roomId)) {
      const id = next.rooms[0]?.id || '';
      setRoomId(id);
      setText(next.drafts[id] || '');
    }
  }
  async function create() {
    if (!consent) throw new Error('Confirm this is a trusted device.');
    if (!selected.length || selected.length > 10)
      throw new Error('Select between one and ten rooms.');
    if (passphrase !== confirmation) throw new Error('The passphrases do not match.');
    await configureOfflineShell(true);
    try {
      const captured = await snapshot(rooms, selected);
      if (!alive.current) throw new Error('Offline preparation was closed.');
      const next = await createOfflineVault(user, captured, passphrase, Number(days));
      adopt(next);
      setPassphrase('');
      setConfirmation('');
      await reload();
      await navigator.storage?.persist?.();
      setNotice(
        'Offline snapshot saved. Private data is encrypted in this browser, not in the service-worker cache.',
      );
    } catch (error) {
      if (!(await listOfflineVaults()).length) await configureOfflineShell(false).catch(() => {});
      throw error;
    }
  }
  async function unlock() {
    const next = await unlockOfflineVault(accountId, passphrase);
    adopt(next);
    setPassphrase('');
    setNotice('Vault unlocked for this session. It locks after five minutes without activity.');
  }
  async function flush() {
    const sent = await flushOfflineOutbox(accountId, api);
    adopt(offlineData(accountId));
    setNotice(`${sent} queued messages confirmed. Their request IDs prevent duplicate sends.`);
  }
  return (
    <section className="portability-panel" aria-label={t('Offline vault')}>
      <div className="portability-lead">
        <WifiOff size={24} />
        <div>
          <h3>{t('Your conversations, within reach.')}</h3>
          <p>
            {t(
              'A password-protected snapshot on this trusted device. Files remain online. No background delivery is promised.',
            )}
          </p>
        </div>
      </div>
      {error && <ErrorNotice>{error}</ErrorNotice>}
      {notice && (
        <p role="status" className="portability-notice">
          {t(notice)}
        </p>
      )}
      {!user && (
        <Field label={t('Saved account')}>
          <select
            aria-label={t('Saved account')}
            value={accountId}
            onChange={(e) => {
              lockOfflineVault(accountId);
              setData(null);
              setAccountId(e.target.value);
            }}
          >
            {vaults.map((v) => (
              <option value={v.user_id} key={v.user_id}>
                {t('Account')} {v.user_id}
              </option>
            ))}
          </select>
        </Field>
      )}
      {!data && exists && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            action(unlock);
          }}
        >
          <p>
            {t(
              'Offline access does not sign you in. The passphrase unlocks only this local snapshot.',
            )}
          </p>
          <Field label={t('Vault passphrase')}>
            <input
              aria-label={t('Vault passphrase')}
              type="password"
              autoComplete="current-password"
              minLength={12}
              maxLength={256}
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              required
            />
          </Field>
          <Button type="submit" icon={LockKeyhole} loading={busy}>
            {t('Unlock offline vault')}
          </Button>
        </form>
      )}
      {!data && !exists && user && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            action(create);
          }}
        >
          <fieldset className="portability-room-choices">
            <legend>{t('Save up to 10 rooms · latest 100 messages each')}</legend>
            {rooms.map((room) => (
              <label key={room.id}>
                <input
                  type="checkbox"
                  checked={selected.includes(room.id)}
                  onChange={(e) =>
                    setSelected(
                      e.target.checked
                        ? [...selected, room.id]
                        : selected.filter((id) => id !== room.id),
                    )
                  }
                />
                <span>
                  {room.name}
                  <small>
                    {isEncryptedRoom(room)
                      ? t('Browser-encrypted room')
                      : t('Server-readable room')}
                  </small>
                </span>
              </label>
            ))}
          </fieldset>
          <div className="portability-form-grid">
            <Field label={t('Vault passphrase')}>
              <input
                aria-label={t('Vault passphrase')}
                type="password"
                autoComplete="new-password"
                minLength={12}
                maxLength={256}
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                required
              />
            </Field>
            <Field label={t('Confirm passphrase')}>
              <input
                aria-label={t('Confirm passphrase')}
                type="password"
                autoComplete="new-password"
                minLength={12}
                maxLength={256}
                value={confirmation}
                onChange={(e) => setConfirmation(e.target.value)}
                required
              />
            </Field>
          </div>
          <Field label={t('Keep snapshot for')}>
            <select
              aria-label={t('Keep snapshot for')}
              value={days}
              onChange={(e) => setDays(e.target.value)}
            >
              <option value="1">1 {t('day')}</option>
              <option value="7">7 {t('days')}</option>
              <option value="30">30 {t('days')}</option>
            </select>
          </Field>
          <label className="portability-consent">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
            />
            {t(
              'This is a trusted device. I understand that offline copies remain until expiry or removal, even if room access changes.',
            )}
          </label>
          <Button type="submit" loading={busy}>
            {t('Prepare offline vault')}
          </Button>
        </form>
      )}
      {!data && !exists && !user && (
        <p>{t('No saved vault is available. Connect and sign in to prepare one.')}</p>
      )}
      {data && (
        <>
          <div className="portability-toolbar">
            <Button
              variant="secondary"
              onClick={() => {
                lockOfflineVault(accountId);
                setData(null);
                setText('');
              }}
              icon={LockKeyhole}
            >
              {t('Lock vault')}
            </Button>
            {online && user && (
              <Button
                variant="secondary"
                icon={RefreshCw}
                loading={busy}
                onClick={() =>
                  action(async () => {
                    const ids = data.rooms.map((room) => room.id);
                    adopt(await refreshOfflineVault(accountId, await snapshot(rooms, ids)));
                    await configureOfflineShell(true);
                    setNotice('Snapshot refreshed. Queued messages and drafts were retained.');
                  })
                }
              >
                {t('Refresh snapshot')}
              </Button>
            )}
          </div>
          <p className="portability-caption">
            {t('Snapshot from')} {new Date(data.saved_at).toLocaleString()} · {data.messages.length}{' '}
            {t('messages')}. {t('This is a local copy, not live membership or history.')}
          </p>
          <Field label={t('Saved room')}>
            <select
              aria-label={t('Saved room')}
              value={roomId}
              onChange={(e) => {
                setRoomId(e.target.value);
                setText(data.drafts[e.target.value] || '');
                setQuery('');
              }}
            >
              {data.rooms.map((room) => (
                <option key={room.id} value={room.id}>
                  {room.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('Search saved messages')}>
            <input
              aria-label={t('Search saved messages')}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </Field>
          <div className="offline-messages" tabIndex={0} aria-label={t('Saved conversation')}>
            {data.messages
              .filter(
                (m) =>
                  m.room_id === roomId &&
                  `${m.content} ${m.sender} ${m.filename || ''}`
                    .toLocaleLowerCase()
                    .includes(query.toLocaleLowerCase()),
              )
              .map((m) => (
                <article key={m.id}>
                  <header>
                    <strong>{m.sender}</strong>
                    <time>{new Date(m.timestamp).toLocaleString()}</time>
                  </header>
                  <p dir="auto">{m.deleted ? t('Message deleted') : m.content}</p>
                  {m.filename && (
                    <small>
                      {m.filename} · {t('File requires a connection')}
                    </small>
                  )}
                </article>
              ))}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              action(async () => {
                clearTimeout(draftTimer.current);
                saveSequence.current++;
                await queueOfflineMessage(accountId, roomId, text);
                adopt(offlineData(accountId));
                setText('');
                setNotice(
                  'Queued locally. Reconnect, sign in and confirm sending from this vault.',
                );
              });
            }}
          >
            <Field label={t('Offline draft')}>
              <textarea
                aria-label={t('Offline draft')}
                value={text}
                maxLength={16000}
                rows={3}
                onChange={(e) => {
                  const value = e.target.value;
                  setText(value);
                  clearTimeout(draftTimer.current);
                  const seq = ++saveSequence.current;
                  draftTimer.current = setTimeout(
                    () =>
                      saveOfflineDraft(accountId, roomId, value)
                        .then(() => {
                          if (seq === saveSequence.current && alive.current)
                            adopt(offlineData(accountId));
                        })
                        .catch((e) => setError(e.message)),
                    400,
                  );
                }}
              />
            </Field>
            <Button type="submit" icon={Send} disabled={!current || !text.trim()} loading={busy}>
              {t('Queue message')}
            </Button>
          </form>
          <div className="offline-outbox">
            <h3>
              {t('Outbox')} · {data.outbox.length}
            </h3>
            {data.outbox.map((item) => (
              <article key={item.client_id}>
                <p dir="auto">{item.display}</p>
                <small>{data.rooms.find((r) => r.id === item.room_id)?.name}</small>
                <Button
                  variant="quiet"
                  icon={Trash2}
                  disabled={busy}
                  onClick={() =>
                    action(async () => {
                      await removeOfflineMessage(accountId, item.client_id);
                      adopt(offlineData(accountId));
                    })
                  }
                >
                  {t('Remove queued message')}
                </Button>
              </article>
            ))}
            {data.outbox.length > 0 && (
              <Button loading={busy} disabled={!online} onClick={() => action(flush)}>
                {t('Send queued messages')}
              </Button>
            )}
          </div>
        </>
      )}
      {exists && (
        <div className="portability-danger">
          {confirmDelete ? (
            <>
              <p>
                {t(
                  'Remove this local snapshot and all its queued messages? Your server history stays available.',
                )}
              </p>
              <Button
                variant="danger"
                loading={busy}
                onClick={() =>
                  action(async () => {
                    await deleteOfflineVault(accountId);
                    setData(null);
                    setText('');
                    setConfirmDelete(false);
                    await reload();
                    setNotice('Offline vault removed.');
                  })
                }
              >
                {t('Confirm removal')}
              </Button>
              <Button variant="quiet" onClick={() => setConfirmDelete(false)}>
                {t('Cancel')}
              </Button>
            </>
          ) : (
            <Button variant="quiet" icon={Trash2} onClick={() => setConfirmDelete(true)}>
              {t('Remove offline vault')}
            </Button>
          )}
        </div>
      )}
      {!user && (
        <Button variant="secondary" onClick={onConnected}>
          {t('Reconnect and sign in')}
        </Button>
      )}
    </section>
  );
}
export function OfflineVaultDialog({ user, onClose }) {
  const { t } = useI18n();
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('Offline vault')}
      description={t('Choose what stays on this device, and for how long.')}
      className="offline-vault-dialog"
    >
      <OfflineVaultPanel user={user} />
    </Dialog>
  );
}
export function OfflinePage({ onRetry }) {
  const { t } = useI18n();
  return (
    <main className="offline-vault-page" id="main-content" tabIndex={-1}>
      <Brand />
      <h1>{t('Your offline workspace')}</h1>
      <OfflineVaultPanel onConnected={onRetry} />
    </main>
  );
}
