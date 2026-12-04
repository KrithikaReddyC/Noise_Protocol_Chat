import { Translate, useI18n } from './i18n';
import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FolderOpen,
  FileText,
  Globe2,
  LockKeyhole,
  LogOut,
  Search,
  Server,
  ShieldCheck,
  Users,
  X,
  ArrowRight,
  ExternalLink,
  Link2,
  ClipboardCheck,
  Image as ImageIcon,
  RefreshCw,
} from 'lucide-react';
import { api, searchLocally, isEncryptedRoom } from './api';
import { createRoomKey, storeRoomKey } from './crypto';
import { ShareDialog } from './Sharing';
import {
  Avatar,
  Button,
  Dialog,
  EmptyState,
  ErrorNotice,
  Field,
  IconButton,
  dateLabel,
  fileSize,
} from './ui';
import { FileAttachment, Markdown, messageId } from './Messages';
export { default as ProfileDialog } from './Profile';
export { default as DiagnosticsView } from './Diagnostics';

export function CreateRoomDialog({ userId, onClose, onCreated }) {
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState('private');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fieldError, setFieldError] = useState('');
  const [discard, setDiscard] = useState(false);
  const nameRef = useRef(null);
  const close = () => {
    if (busy) return;
    if (name || description) setDiscard(true);
    else onClose();
  };
  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    if (!name.trim()) {
      setFieldError('Give your room a name.');
      nameRef.current?.focus();
      return;
    }
    setBusy(true);
    setError('');
    setFieldError('');
    try {
      const key = visibility === 'private' ? await createRoomKey() : null;
      const result = await api('/api/rooms', {
        method: 'POST',
        data: {
          name: name.trim(),
          description: description.trim(),
          visibility,
          ...(key ? { encryption_mode: 'browser-aesgcm-v1', key_id: key.key_id } : {}),
        },
      });
      if (key) await storeRoomKey(userId, result.room.id, key.secret, key.key_id);
      await onCreated(result.room);
    } catch (error) {
      setError(error.message);
      setFieldError(error.errors?.name || '');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onClose={close}
      title={discard ? 'Keep your room draft?' : 'Make room for a conversation'}
      description={
        discard
          ? 'Your room has not been created yet.'
          : 'A clear name makes the right conversation easier to find.'
      }
    >
      {discard ? (
        <div className="dirty-confirm">
          <p>
            <Translate text="Discard this room’s name and description?" />
          </p>
          <div className="button-row">
            <Button variant="secondary" onClick={() => setDiscard(false)}>
              <Translate text="Keep editing" />
            </Button>
            <Button variant="danger" onClick={onClose}>
              <Translate text="Discard draft" />
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={submit} className="dialog-form">
          {error && <ErrorNotice>{error}</ErrorNotice>}
          <Field
            label={t('Room name')}
            id="new-room-name"
            required
            error={fieldError}
            hint="A project, a team, or something you’re working through."
          >
            <input
              ref={nameRef}
              id="new-room-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={80}
              placeholder={t('e.g. Research studio')}
              autoComplete="off"
              aria-invalid={Boolean(fieldError)}
              aria-describedby={fieldError ? 'new-room-name-error' : 'new-room-name-hint'}
              disabled={busy}
            />
          </Field>
          <Field label={t('Description (optional)')} id="new-room-description">
            <textarea
              id="new-room-description"
              rows={3}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              maxLength={300}
              placeholder={t('What is this room for?')}
              disabled={busy}
            />
          </Field>
          <fieldset className="visibility-choices">
            <legend>
              <Translate text="Who can join?" />
            </legend>
            {[
              [
                'private',
                LockKeyhole,
                'By invitation',
                'Only people with this room’s invitation link.',
              ],
              [
                'public',
                Globe2,
                'Anyone in this workspace',
                'Visible to everyone with an account on this server.',
              ],
            ].map(([value, Icon, title, help]) => (
              <label className={visibility === value ? 'selected' : ''} key={value}>
                <input
                  type="radio"
                  name="visibility"
                  value={value}
                  checked={visibility === value}
                  onChange={() => setVisibility(value)}
                  disabled={busy}
                />
                <Icon size={20} />
                <span>
                  <strong>{title}</strong>
                  <small>{help}</small>
                </span>
              </label>
            ))}
          </fieldset>
          <p className="encryption-create-note">
            <ShieldCheck size={19} />
            {visibility === 'private'
              ? 'End-to-end encrypted. Messages, reactions, and files are encrypted in your browser. Keep the invitation: it carries your room key. Names and membership remain visible to the server.'
              : 'Public rooms are server-readable. Use a private room for end-to-end encrypted conversations.'}
          </p>
          <div className="dialog-actions">
            <Button variant="secondary" onClick={close}>
              <Translate text="Cancel" />
            </Button>
            <Button type="submit" loading={busy} icon={ArrowRight}>
              <Translate text="Create room" />
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

export function InviteDialog({ room, join = false, onClose, onJoined }) {
  const { t } = useI18n();
  if (!join) return <ShareDialog room={room} onClose={onClose} />;
  return <JoinInviteDialog room={room} onClose={onClose} onJoined={onJoined} />;
}
function JoinInviteDialog({ room, onClose, onJoined }) {
  const { t } = useI18n();
  const join = true;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const link = `${location.origin}/app?room=${encodeURIComponent(room.id)}&invite=${encodeURIComponent(room.invite_code || '')}`;
  const joinRoom = async () => {
    setBusy(true);
    setError('');
    try {
      const result = await api(`/api/rooms/${encodeURIComponent(room.id)}/join`, {
        method: 'POST',
        data: { invite_code: room.invite_code },
      });
      await onJoined(result.room);
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setError('Select the link below and copy it using your keyboard.');
    }
  };
  return (
    <Dialog
      open
      onClose={() => {
        if (!busy) onClose();
      }}
      title={join ? 'You’ve been invited to a room' : 'Bring someone into the conversation'}
      description={
        join
          ? 'Joining gives you access to this room’s conversation and shared files.'
          : `Share this link with the people you want in ${room.name}.`
      }
    >
      <div className="invite-illustration">
        <Users size={30} />
      </div>
      {error && <ErrorNotice>{error}</ErrorNotice>}
      {join ? (
        <div className="dialog-actions">
          <Button variant="secondary" onClick={onClose}>
            <Translate text="Not now" />
          </Button>
          <Button loading={busy} onClick={joinRoom}>
            <Translate text="Join room" />
          </Button>
        </div>
      ) : (
        <>
          <p className="muted">
            <Translate text="Anyone with this link and a Noise account can join. Share it thoughtfully." />
          </p>
          <label className="field-label" htmlFor="room-invite-link">
            <Translate text="Invitation link" />
          </label>
          <div className="copy-field">
            <input
              id="room-invite-link"
              value={link}
              readOnly
              onFocus={(event) => event.target.select()}
            />
            <Button icon={copied ? Check : Copy} onClick={copy}>
              {copied ? 'Copied' : 'Copy'}
            </Button>
          </div>
        </>
      )}
    </Dialog>
  );
}

export function RoomDetailsDialog({ room, user, onClose, onLeave, onInvite }) {
  const { t } = useI18n();
  const [members, setMembers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [leaving, setLeaving] = useState(false);
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    api(`/api/rooms/${encodeURIComponent(room.id)}/members`, { signal: controller.signal })
      .then((result) => setMembers(result.members))
      .catch((error) => {
        if (!controller.signal.aborted) setError(error.message);
      })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, [room.id]);
  const leave = async () => {
    setLeaving(true);
    setError('');
    try {
      await api(`/api/rooms/${encodeURIComponent(room.id)}/leave`, { method: 'POST', data: {} });
      await onLeave();
    } catch (error) {
      setError(error.message);
    } finally {
      setLeaving(false);
    }
  };
  return (
    <Dialog
      open
      onClose={() => {
        if (!leaving) onClose();
      }}
      title={confirm ? 'Leave this conversation?' : room.name}
      description={
        confirm
          ? 'You will lose access to this room’s messages and files until you join again.'
          : `${room.visibility === 'private' ? 'Private, by invitation' : 'Public room'} · ${room.member_count} members`
      }
    >
      {error && <ErrorNotice>{error}</ErrorNotice>}
      {confirm ? (
        <>
          <p>
            {room.visibility === 'private'
              ? 'Keep your invitation link if you’ll need to return.'
              : 'You can find this public room in Discover when you want to return.'}
          </p>
          <div className="dialog-actions">
            <Button variant="secondary" onClick={() => setConfirm(false)}>
              <Translate text="Stay in room" />
            </Button>
            <Button variant="danger" loading={leaving} onClick={leave}>
              <Translate text="Leave room" />
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="room-description">
            {room.description || 'A shared place for the conversation.'}
          </p>
          {room.visibility === 'private' && (
            <Button variant="secondary" icon={Link2} onClick={onInvite}>
              <Translate text="Invite people" />
            </Button>
          )}
          <h3 className="settings-section">
            <Translate text="People in this room" />
          </h3>
          {loading ? (
            <p className="muted" role="status">
              <Translate text="Loading members…" />
            </p>
          ) : (
            <ul className="member-list">
              {members.map((person) => (
                <li key={person.id}>
                  <Avatar
                    name={person.display_name || person.username}
                    color={person.avatar_color}
                  />
                  <div>
                    <strong>
                      {person.display_name || person.username}
                      {person.id === user.id ? ' (you)' : ''}
                    </strong>
                    <span>@{person.username}</span>
                  </div>
                  <span className={`member-status ${person.online ? 'online' : ''}`}>
                    {person.online ? 'Online' : 'Offline'}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {room.id !== 'main' && (
            <div className="room-leave">
              <Button variant="danger-quiet" icon={LogOut} onClick={() => setConfirm(true)}>
                <Translate text="Leave room" />
              </Button>
            </div>
          )}
        </>
      )}
    </Dialog>
  );
}

export function MessageDialog({ action, message, onClose, onUpdated, toast }) {
  const { t } = useI18n();
  const [full, setFull] = useState(message);
  const [content, setContent] = useState(message.content || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [discard, setDiscard] = useState(false);
  const originalId = messageId(message);
  useEffect(() => {
    if (!['info', 'history', 'parent'].includes(action)) return;
    const id = action === 'parent' ? message.parent_id : originalId;
    const controller = new AbortController();
    api(`/api/messages/${encodeURIComponent(id)}`, { signal: controller.signal })
      .then((result) => setFull(result.message))
      .catch((error) => {
        if (!controller.signal.aborted) setError(error.message);
      });
    return () => controller.abort();
  }, [action, originalId, message.parent_id]);
  const close = () => {
    if (busy) return;
    if (action === 'edit' && content !== message.content) setDiscard(true);
    else onClose();
  };
  const submit = async (event) => {
    event?.preventDefault();
    if (busy) return;
    if (action === 'edit' && !content.trim()) {
      setError('Your message needs some text.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const result = await api(`/api/messages/${originalId}`, {
        method: action === 'delete' ? 'DELETE' : 'PATCH',
        data: action === 'delete' ? {} : { content: content.trim() },
      });
      await onUpdated(result.message);
      if (action === 'delete') toast('Message deleted.');
      else toast('Message updated.');
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  };
  const title = discard
    ? 'Discard your edits?'
    : {
        edit: 'Find the right words',
        delete: 'Delete this message?',
        history: 'How this message changed',
        info: 'Message details',
        parent: 'The original message',
      }[action];
  const description = {
    edit: 'Changes are visible to everyone in the room. Previous versions are retained in edit history.',
    delete: 'This removes the message and its attachment from the room for everyone.',
    history: 'Earlier versions are retained by this service.',
    info: 'What protects this message, and what remains visible.',
    parent: 'Context for this reply.',
  }[action];
  return (
    <Dialog
      open
      returnFocus={document
        .getElementById('message-' + originalId)
        ?.querySelector('.message-tools button')}
      onClose={close}
      title={title}
      description={description}
      className="message-dialog"
    >
      {error && <ErrorNotice>{error}</ErrorNotice>}
      {discard ? (
        <div className="dialog-actions">
          <Button variant="secondary" onClick={() => setDiscard(false)}>
            <Translate text="Keep editing" />
          </Button>
          <Button variant="danger" onClick={onClose}>
            <Translate text="Discard edits" />
          </Button>
        </div>
      ) : action === 'edit' ? (
        <form onSubmit={submit}>
          <Field label={t('Message')} id="edited-message">
            <textarea
              id="edited-message"
              rows={6}
              value={content}
              onChange={(event) => setContent(event.target.value)}
              maxLength={8000}
              disabled={busy}
            />
          </Field>
          <div className="dialog-actions">
            <Button variant="secondary" onClick={close}>
              <Translate text="Cancel" />
            </Button>
            <Button type="submit" loading={busy}>
              <Translate text="Save changes" />
            </Button>
          </div>
        </form>
      ) : action === 'delete' ? (
        <>
          <div className="message-excerpt">
            {message.file_info?.filename || message.content?.slice(0, 200)}
          </div>
          <p className="field-hint">
            <Translate text="This action cannot be undone in the app. Server backups may retain earlier copies." />
          </p>
          <div className="dialog-actions">
            <Button variant="secondary" onClick={onClose}>
              <Translate text="Keep message" />
            </Button>
            <Button variant="danger" loading={busy} onClick={submit}>
              <Translate text="Delete message" />
            </Button>
          </div>
        </>
      ) : action === 'history' ? (
        <div className="edit-history">
          {full.edit_history?.length ? (
            full.edit_history.map((version, index) => (
              <div key={index}>
                <span className="section-label">
                  VERSION {index + 1} · {new Date(version.edited_at).toLocaleString()}
                </span>
                <Markdown content={version.content} />
              </div>
            ))
          ) : (
            <p className="muted">
              <Translate text="No earlier versions are available." />
            </p>
          )}
          <div>
            <span className="section-label">
              <Translate text="CURRENT VERSION" />
            </span>
            <Markdown content={full.content} />
          </div>
        </div>
      ) : action === 'parent' ? (
        <div className="parent-view">
          <strong>{full.display_name || full.sender}</strong>
          <time>{new Date(full.timestamp).toLocaleString()}</time>
          <Markdown content={full.content} />
        </div>
      ) : (
        <>
          <dl className="details-list">
            <div>
              <dt>
                <Translate text="From" />
              </dt>
              <dd>{full.display_name || full.sender}</dd>
            </div>
            <div>
              <dt>
                <Translate text="Sent" />
              </dt>
              <dd>{new Date(full.timestamp).toLocaleString()}</dd>
            </div>
            <div>
              <dt>
                <Translate text="Room" />
              </dt>
              <dd>{full.room_name || full.room_id}</dd>
            </div>
            <div>
              <dt>
                <Translate text="Transport" />
              </dt>
              <dd>
                {full.encryption?.verified
                  ? full.encryption?.payload_kind === 'attachment_manifest'
                    ? 'Noise XX · attachment manifest acknowledged'
                    : 'Noise XX · relay acknowledgment verified'
                  : 'No verified transport record for this imported message'}
              </dd>
            </div>
            {full.encryption?.key_id && (
              <div>
                <dt>
                  <Translate text="Transport session reference" />
                </dt>
                <dd>
                  <code>{full.encryption.key_id}</code>
                </dd>
              </div>
            )}
            {full.encryption?.encrypted_size && (
              <div>
                <dt>
                  <Translate text="Encrypted frame" />
                </dt>
                <dd>{full.encryption.encrypted_size} bytes</dd>
              </div>
            )}
          </dl>
          {full.e2ee && (
            <div className="scope-note">
              <ShieldCheck size={18} />
              <p>
                End-to-end encrypted in the browser with AES-256-GCM. The server receives
                ciphertext. Room membership, sender, timestamps, and size remain visible. This
                shared room key does not provide forward secrecy or verified device identity.
              </p>
            </div>
          )}
          {!full.e2ee && (
            <div className="scope-note">
              <Server size={18} />
              <p>
                {full.encryption?.payload_kind === 'attachment_manifest'
                  ? 'Noise verifies the attachment manifest. File bytes use the browser’s HTTP(S) connection and are encrypted at rest; they do not pass through the Noise relay. The server can decrypt files.'
                  : 'The browser sends this message to the service. Noise protects the local Python transport; the server can read the message. This is not browser-to-browser end-to-end encryption.'}
              </p>
            </div>
          )}
        </>
      )}
    </Dialog>
  );
}

export function SearchDialog({ onClose, onSelect }) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [scope, setScope] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    if (query.trim().length < 2) {
      setResults([]);
      setBusy(false);
      return () => controller.abort();
    }
    setBusy(true);
    setError('');
    const timer = setTimeout(
      () =>
        searchLocally(query.trim(), controller.signal)
          .then((result) => {
            setResults(result.messages);
            setScope(result);
          })
          .catch((error) => {
            if (!controller.signal.aborted) setError(error.message);
          })
          .finally(() => {
            if (!controller.signal.aborted) setBusy(false);
          }),
      300,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('Find the thread')}
      description="Search is performed on this device. Your search phrase is never sent to the server."
      className="search-dialog"
    >
      <div className="search-input">
        <Search size={19} />
        <label className="sr-only" htmlFor="message-search">
          <Translate text="Search messages" />
        </label>
        <input
          id="message-search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          type="search"
          placeholder={t('A phrase, a thought, a filename…')}
          maxLength={100}
        />
      </div>
      {error && <ErrorNotice>{error}</ErrorNotice>}
      {scope && !busy && (
        <p className="sharing-note">
          Searched {scope.scanned} messages locally.
          {scope.locked ? ` ${scope.locked} encrypted messages need a key on this device.` : ''}
          {scope.truncated
            ? ' Limited to the latest 500 messages per room and 5,000 overall; export a room for its full history.'
            : ''}
        </p>
      )}
      {busy ? (
        <p className="search-status" role="status">
          <Translate text="Searching your conversations…" />
        </p>
      ) : query.trim().length < 2 ? (
        <p className="search-status">
          <Translate text="Type at least two characters to look through your messages." />
        </p>
      ) : !results.length ? (
        <EmptyState icon={Search} title={t('Nothing by that name yet.')}>
          <Translate text="Try a different word or a shorter phrase." />
        </EmptyState>
      ) : (
        <ul className="search-results">
          {results.map((message) => (
            <li key={messageId(message)}>
              <button onClick={() => onSelect(message)}>
                <span className="search-result-meta">
                  <strong>{message.room_name}</strong>
                  <time>{dateLabel(message.timestamp)}</time>
                </span>
                <p>{message.content}</p>
                <span>{message.display_name || message.sender}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}

export function MediaDialog({ session, onClose, onInsert, composerRef }) {
  const { t } = useI18n();
  const inserted = useRef(false),
    searchSequence = useRef(0);
  useEffect(
    () => () => {
      searchSequence.current++;
    },
    [],
  );
  const completeInsert = (value) => {
    inserted.current = true;
    onInsert(value);
  };
  const [url, setUrl] = useState('');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const insert = (event) => {
    event.preventDefault();
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'https:') throw new Error();
      completeInsert(parsed.href);
    } catch {
      setError('Use a complete HTTPS image or GIF link.');
    }
  };
  const search = async (event) => {
    event.preventDefault();
    if (query.trim().length < 2) {
      setError('Search using at least two characters.');
      return;
    }
    setBusy(true);
    setError('');
    const sequence = ++searchSequence.current;
    try {
      const data = await api('/api/gifs', { method: 'POST', data: { query } });
      if (sequence === searchSequence.current) setResults(data.gifs);
    } catch (error) {
      if (sequence === searchSequence.current) setError(error.message);
    } finally {
      if (sequence === searchSequence.current) setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('A little more expression')}
      description="Share an image or GIF from a source you trust."
      returnFocus={() => (inserted.current ? composerRef?.current : null)}
    >
      <form onSubmit={insert}>
        <Field
          label={t('Image or GIF link')}
          id="media-link"
          hint="Other people choose whether to load external images."
        >
          <input
            id="media-link"
            type="url"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            placeholder={t('https://…')}
          />
        </Field>
        <Button type="submit" disabled={!url.trim()} icon={Link2}>
          <Translate text="Add to message" />
        </Button>
      </form>
      {error && <ErrorNotice>{error}</ErrorNotice>}
      {session.capabilities?.gif_provider ? (
        <>
          <hr />
          <form className="gif-search-form" onSubmit={search}>
            <Field label={t('Find a GIF')} id="gif-query">
              <input
                id="gif-query"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t('e.g. well done')}
              />
            </Field>
            <Button type="submit" loading={busy} icon={Search}>
              <Translate text="Search" />
            </Button>
          </form>
          <div className="gif-results">
            {results.map((item) => (
              <button
                key={item.id}
                onClick={() => completeInsert(item.url)}
                aria-label={`Use GIF: ${item.title || 'GIF'}`}
              >
                <img src={item.preview} alt={item.title || 'GIF'} loading="lazy" />
              </button>
            ))}
          </div>
        </>
      ) : (
        <div className="scope-note">
          <ImageIcon size={19} />
          <p>
            <Translate text="GIF search is unavailable on this service. Paste a GIF link above, or attach an image file directly to the conversation." />
          </p>
        </div>
      )}
    </Dialog>
  );
}

export function FilesView({ rooms, roomId, onOpenRoom, toast, userId }) {
  const { t } = useI18n();
  const preferenceKey = 'noise_view:' + userId + ':files';
  const [initial] = useState(() => {
    try {
      return JSON.parse(sessionStorage.getItem(preferenceKey) || '{}');
    } catch {
      return {};
    }
  });
  const [filter, setFilter] = useState(
    initial.filter || (rooms.some((room) => room.id === roomId) ? roomId : 'all'),
  );
  const [query, setQuery] = useState(initial.query || '');
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [sort, setSort] = useState(
    ['newest', 'name', 'size'].includes(initial.sort) ? initial.sort : 'newest',
  );
  const [refreshKey, setRefreshKey] = useState(0);
  const roomsKey = rooms.map((room) => room.id).join(',');
  useEffect(() => {
    try {
      sessionStorage.setItem(preferenceKey, JSON.stringify({ filter, query, sort }));
    } catch {}
  }, [filter, query, sort, preferenceKey]);
  useEffect(() => {
    if (rooms.length && filter !== 'all' && !rooms.some((room) => room.id === filter))
      setFilter('all');
  }, [roomsKey, filter]);
  useEffect(() => {
    const controller = new AbortController();
    setBusy(true);
    setError('');
    const chosen = filter === 'all' ? rooms : rooms.filter((room) => room.id === filter);
    Promise.all(
      chosen.map(async (room) => {
        const items = [];
        let cursor = null;
        do {
          const result = await api(
            `/api/rooms/${encodeURIComponent(room.id)}/files?limit=100${cursor ? '&before=' + encodeURIComponent(cursor) : ''}`,
            { signal: controller.signal },
          );
          items.push(...result.files);
          if (items.length > 5000)
            throw new Error(
              'This room has more than 5,000 files. Use a room export to inspect its attachment references.',
            );
          const next = result.has_more ? result.next_cursor : null;
          if (next && next === cursor)
            throw new Error('The file list could not advance. Refresh the library and try again.');
          cursor = next;
        } while (cursor);
        return items;
      }),
    )
      .then((result) => setFiles(result.flat()))
      .catch((error) => {
        if (!controller.signal.aborted) setError(error.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => controller.abort();
  }, [filter, roomsKey, refreshKey]);
  const shown = files
    .filter((message) =>
      `${message.file_info?.filename || ''} ${message.sender}`
        .toLowerCase()
        .includes(query.toLowerCase()),
    )
    .sort((a, b) =>
      sort === 'name'
        ? a.file_info.filename.localeCompare(b.file_info.filename)
        : sort === 'size'
          ? b.file_info.size - a.file_info.size
          : b.timestamp.localeCompare(a.timestamp),
    );
  return (
    <section className="files-page">
      <header className="page-heading">
        <div>
          <span className="eyebrow">
            <Translate text="ROOM LIBRARY" />
          </span>
          <h1>
            <Translate text="Shared files" />
            <span className="heading-dot">
              <Translate text="." />
            </span>
          </h1>
          <p>
            <Translate text="Documents and images shared in the rooms you belong to." />
          </p>
        </div>
        <Button
          icon={RefreshCw}
          variant="secondary"
          loading={busy}
          onClick={() => setRefreshKey((value) => value + 1)}
          aria-label={t('Refresh shared files')}
        >
          <Translate text="Refresh" />
        </Button>
      </header>
      <div className="files-filters">
        <div className="search-input">
          <Search size={17} />
          <label className="sr-only" htmlFor="file-search">
            <Translate text="Search shared files" />
          </label>
          <input
            id="file-search"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('Search filenames or senders')}
          />
        </div>
        <label className="sr-only" htmlFor="files-room">
          <Translate text="Filter by room" />
        </label>
        <select id="files-room" value={filter} onChange={(event) => setFilter(event.target.value)}>
          <option value="all">
            <Translate text="All my rooms" />
          </option>
          {rooms.map((room) => (
            <option key={room.id} value={room.id}>
              {room.name}
            </option>
          ))}
        </select>
        <label className="sr-only" htmlFor="files-sort">
          <Translate text="Sort files" />
        </label>
        <select id="files-sort" value={sort} onChange={(event) => setSort(event.target.value)}>
          <option value="newest">
            <Translate text="Newest first" />
          </option>
          <option value="name">
            <Translate text="Name A–Z" />
          </option>
          <option value="size">
            <Translate text="Largest first" />
          </option>
        </select>
      </div>
      {error ? (
        <ErrorNotice onRetry={() => setRefreshKey((value) => value + 1)}>{error}</ErrorNotice>
      ) : busy ? (
        <div className="files-loading" role="status">
          <Translate text="Finding your shared files…" />
        </div>
      ) : !shown.length ? (
        <EmptyState
          icon={FolderOpen}
          title={query ? 'No matching files.' : 'A place for the things you share.'}
        >
          {query
            ? 'Try a different filename or sender.'
            : 'Attach a file to a conversation and it will appear here, with its room and context.'}
        </EmptyState>
      ) : (
        <div className="files-table-wrap">
          <table className="data-table files-table">
            <thead>
              <tr>
                <th scope="col">
                  <Translate text="File" />
                </th>
                <th scope="col">
                  <Translate text="Room" />
                </th>
                <th scope="col">
                  <Translate text="Shared by" />
                </th>
                <th scope="col">
                  <Translate text="Date" />
                </th>
                <th scope="col">
                  <span className="sr-only">
                    <Translate text="Download" />
                  </span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((message) => (
                <tr key={messageId(message)}>
                  <td>
                    <div className="table-file">
                      <span className="file-icon">
                        <FileText size={22} />
                      </span>
                      <span>
                        <strong>{message.file_info.filename}</strong>
                        <small>{fileSize(message.file_info.size)}</small>
                      </span>
                    </div>
                  </td>
                  <td>
                    <button className="text-button" onClick={() => onOpenRoom(message.room_id)}>
                      {message.room_name || rooms.find((room) => room.id === message.room_id)?.name}
                    </button>
                  </td>
                  <td>{message.display_name || message.sender}</td>
                  <td>{dateLabel(message.timestamp)}</td>
                  <td>
                    <FileAttachment file={message.file_info} compact />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="files-security-note">
        <ShieldCheck size={15} />
        <Translate text="Encrypted-room files are decrypted and verified on this device. Legacy files are server-readable. Downloads require room membership." />
      </p>
    </section>
  );
}

export function AboutDialog({ onClose }) {
  const { t } = useI18n();
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('Privacy should be understandable')}
      description="What Noise protects, and where the boundary sits."
      className="about-dialog"
    >
      <div className="trust-points">
        <div>
          <ShieldCheck size={22} />
          <h3>
            <Translate text="Protected server-side transport" />
          </h3>
          <p>
            <Translate text="The Python transport uses Noise XX with X25519, ChaCha20-Poly1305 and SHA-256. The relay’s identity is pinned, and sending requires a verified acknowledgment." />
          </p>
        </div>
        <div>
          <Users size={22} />
          <h3>
            <Translate text="Account and room permissions" />
          </h3>
          <p>
            <Translate text="Rooms have durable membership. Private rooms need invitation links. Only a message’s author can edit or delete it, and only room members can download attachments." />
          </p>
        </div>
        <div>
          <Server size={22} />
          <h3>
            <Translate text="Private rooms, encrypted in your browser" />
          </h3>
          <p>
            New private rooms use browser-held AES-256-GCM keys for messages, reactions, and files.
            Search and readable exports happen locally. Existing and public rooms are clearly
            labelled server-readable; their earlier history is not retroactively encrypted.
          </p>
        </div>
        <div>
          <Globe2 size={22} />
          <h3>
            <Translate text="Your browser’s connection matters" />
          </h3>
          <p>
            <Translate text="Public deployments require HTTPS. This local capstone preview uses loopback HTTP on your own machine. Use a deployment you trust with what you share." />
          </p>
        </div>
      </div>
      <p className="scope-note">
        Shared room keys do not provide forward secrecy, participant identity verification, or
        cryptographic revocation. The server sees room, account, timing, and size metadata. Use a
        trusted HTTPS origin: its delivered JavaScript can access keys. Diagnostics are not a
        security certification. Deleting a message does not erase backups or recipients’ copies.
      </p>
    </Dialog>
  );
}
