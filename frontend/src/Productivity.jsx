import { Translate, useI18n } from './i18n';
('use client');

import React, { useContext, useEffect, useRef, useState } from 'react';
import { Command } from 'cmdk';
import {
  Activity,
  ArrowUpRight,
  Bookmark,
  Check,
  Command as CommandIcon,
  Download,
  FileJson,
  FileText,
  FolderOpen,
  Hash,
  LockKeyhole,
  Maximize2,
  Moon,
  Plus,
  Search,
  Sun,
  Trash2,
  MonitorSmartphone,
  ScanLine,
  Share2,
  BookOpen,
  Wrench,
  ListChecks,
  KeyRound,
  HardDrive,
  Upload,
  Accessibility,
  Settings,
  X,
} from 'lucide-react';
import { Preferences } from './preferences';
import { api, isEncryptedRoom, decodeMessage } from './api';
import { Button, Dialog, EmptyState, ErrorNotice, IconButton, dateLabel } from './ui';
import { Markdown, messageId } from './Messages';

export function CommandMenu({ rooms, onClose, onRoom, onAction }) {
  const { t } = useI18n();
  const prefs = useContext(Preferences);
  const [query, setQuery] = useState('');
  const inputRef = useRef(null);
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('Go anywhere')}
      description={t('Type a room name or choose a tool below.')}
      className="command-dialog"
    >
      <Command label={t('Workspace commands')} loop>
        <div className="command-input">
          <Search size={20} aria-hidden="true" />
          <Command.Input
            ref={inputRef}
            value={query}
            onValueChange={setQuery}
            autoFocus
            placeholder={t('Find a room or an action…')}
            aria-label={t('Find a room or an action')}
          />
          {query ? (
            <IconButton
              icon={X}
              label={t('Clear search')}
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
            />
          ) : (
            <kbd aria-hidden="true">esc</kbd>
          )}
        </div>
        <Command.List>
          <Command.Empty>
            <Translate text="No matching room or action. Try “files” or a room name." />
          </Command.Empty>
          <Command.Group heading={t('Workspace')}>
            {[
              ['Search messages', Search, 'search'],
              ['Shared files', FolderOpen, 'files'],
              ['Saved messages', Bookmark, 'saved'],
              ['Workspace tools', Wrench, 'tools'],
              ['Shared decisions', ListChecks, 'decisions'],
              ['Room passport & devices', KeyRound, 'recovery'],
              ['Offline vault', HardDrive, 'offlineVault'],
              ['Encrypted transfers', Upload, 'transfers'],
              ['Accessible reader', Accessibility, 'reader'],
              ['Activity and connection', Activity, 'activity'],
              ['Profile & settings', Settings, 'profile'],
              ['Transport lab', Activity, 'diagnostics'],
              ['Explore Noise — guided walkthrough', BookOpen, 'guide'],
              ['Create a room', Plus, 'create'],
              ['Scan invitation QR', ScanLine, 'scan'],
              ['Share application QR', Share2, 'shareApp'],
              ['Focus conversation', Maximize2, 'focus'],
              ['Install Noise', MonitorSmartphone, 'install'],
            ].map(([label, Icon, action]) => (
              <Command.Item key={action} value={label} onSelect={() => onAction(action)}>
                <Icon size={18} />
                <span>{t(label)}</span>
                <ArrowUpRight size={15} />
              </Command.Item>
            ))}
            <Command.Item
              value={prefs.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              onSelect={() => {
                prefs.setTheme(prefs.theme === 'dark' ? 'light' : 'dark');
                onClose();
              }}
            >
              {prefs.theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
              <span>Switch to {prefs.theme === 'dark' ? 'light' : 'dark'} theme</span>
            </Command.Item>
          </Command.Group>
          <Command.Group heading={t('Your rooms')}>
            {rooms
              .filter((room) => room.is_member)
              .map((room) => (
                <Command.Item
                  key={room.id}
                  value={'Open room ' + room.name}
                  keywords={[room.description || '']}
                  onSelect={() => onRoom(room.id)}
                >
                  {room.visibility === 'private' ? <LockKeyhole size={18} /> : <Hash size={18} />}
                  <span>{room.name}</span>
                  <small>
                    <Translate text="Room" />
                  </small>
                </Command.Item>
              ))}
          </Command.Group>
        </Command.List>
        <div className="command-hints">
          <span>
            <kbd>
              <Translate text="↑" />
            </kbd>
            <kbd>
              <Translate text="↓" />
            </kbd>
            <Translate text="to navigate" />
          </span>
          <span>
            <kbd>
              <Translate text="↵" />
            </kbd>
            <Translate text="to open" />
          </span>
          <CommandIcon size={14} />
        </div>
      </Command>
    </Dialog>
  );
}

export function SavedView({ onOpen, toast }) {
  const { t } = useI18n();
  const [items, setItems] = useState([]),
    [query, setQuery] = useState(''),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [more, setMore] = useState(null),
    [total, setTotal] = useState(0),
    [busy, setBusy] = useState(null);
  const request = useRef(0);
  async function load(cursor = null, signal) {
    const sequence = ++request.current;
    setLoading(true);
    setError('');
    try {
      const result = await api(
        '/api/saved?limit=50' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''),
        { signal },
      );
      if (sequence !== request.current) return;
      setItems((previous) => (cursor ? [...previous, ...result.messages] : result.messages));
      setMore(result.has_more ? result.next_cursor : null);
      setTotal(result.total);
    } catch (error) {
      if (!signal?.aborted && sequence === request.current) setError(error.message);
    } finally {
      if (sequence === request.current) setLoading(false);
    }
  }
  useEffect(() => {
    const controller = new AbortController();
    load(null, controller.signal);
    return () => {
      controller.abort();
      request.current++;
    };
  }, []);
  async function remove(item) {
    setBusy(messageId(item));
    try {
      await api(`/api/messages/${encodeURIComponent(messageId(item))}/saved`, { method: 'DELETE' });
      setItems((previous) => previous.filter((row) => messageId(row) !== messageId(item)));
      setTotal((value) => Math.max(0, value - 1));
      toast('Removed from your saved messages.');
    } catch (error) {
      toast(error.message, true);
    } finally {
      setBusy(null);
    }
  }
  const matches = items.filter((item) =>
    (item.content + ' ' + item.room_name + ' ' + (item.display_name || item.sender))
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  return (
    <section className="saved-view content-view" aria-labelledby="saved-title">
      <header className="page-heading">
        <div>
          <p className="eyebrow">
            <Translate text="YOUR PERSONAL COLLECTION" />
          </p>
          <h1 id="saved-title">
            <Translate text="Saved messages" />
            <span className="page-count">{total}</span>
          </h1>
          <p>
            <Translate text="Keep the useful parts close. Only you can see this collection." />
          </p>
        </div>
        <Bookmark size={28} />
      </header>
      <div className="saved-toolbar">
        <Search size={18} />
        <label className="sr-only" htmlFor="saved-search">
          <Translate text="Search loaded saved messages" />
        </label>
        <input
          id="saved-search"
          type="search"
          placeholder={t('Find a saved message…')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <span>{items.length} loaded</span>
      </div>
      {error && <ErrorNotice onRetry={() => load()}>{error}</ErrorNotice>}
      {loading && !items.length ? (
        <p role="status" className="view-loading">
          <Translate text="Loading your collection…" />
        </p>
      ) : matches.length ? (
        <div className="saved-list">
          {matches.map((item) => (
            <article className="saved-item" key={messageId(item)}>
              <div className="saved-context">
                <span>
                  <Hash size={14} />
                  {item.room_name}
                </span>
                <time>{dateLabel(item.timestamp)}</time>
              </div>
              <h2>{item.display_name || item.sender}</h2>
              {item.file_info ? (
                <p className="saved-file">
                  <FileText size={18} />
                  {item.file_info.filename}
                </p>
              ) : (
                <Markdown content={item.content} />
              )}
              <footer>
                <button
                  className="text-action"
                  onClick={() => onOpen(item.room_id, messageId(item))}
                >
                  <Translate text="Open in conversation" />
                  <ArrowUpRight size={15} />
                </button>
                <IconButton
                  icon={Trash2}
                  label={t('Remove saved message')}
                  disabled={busy === messageId(item)}
                  onClick={() => remove(item)}
                />
              </footer>
            </article>
          ))}
        </div>
      ) : (
        <EmptyState
          icon={Bookmark}
          title={query ? 'No matching saved message' : 'Keep a thought for later'}
        >
          {query
            ? 'Try a different word. Search covers the messages loaded below.'
            : 'Open a message’s menu and choose Save message. It stays linked to the original conversation.'}
        </EmptyState>
      )}
      {more && (
        <Button variant="secondary" loading={loading} onClick={() => load(more)}>
          <Translate text="Load more saved messages" />
        </Button>
      )}
      <p className="collection-note">
        <Translate text="Saved items follow room access. Deleted messages and rooms you leave are unavailable here." />
      </p>
    </section>
  );
}

export function ExportDialog({ room, onClose, toast }) {
  const { t } = useI18n();
  const [format, setFormat] = useState('markdown'),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [done, setDone] = useState(false);
  async function download() {
    if (busy) return;
    setBusy(true);
    setError('');
    setDone(false);
    try {
      const response = await fetch(
        `/api/rooms/${encodeURIComponent(room.id)}/export?format=${isEncryptedRoom(room) ? 'json' : format}`,
        {
          credentials: 'same-origin',
          headers: { Accept: format === 'json' ? 'application/json' : 'text/markdown' },
        },
      );
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw new Error(result.message || 'The export could not be prepared. Try again.');
      }
      let blob;
      if (isEncryptedRoom(room)) {
        const document = await response.json();
        const decoded = await Promise.all(
          document.messages.map((message) =>
            decodeMessage(message, { strict: true, cache: false }),
          ),
        );
        const safe = decoded.map(
          ({
            e2ee,
            encrypted_reactions,
            edit_history,
            encryption,
            parent,
            file_info,
            ...message
          }) => ({
            ...message,
            ...(file_info
              ? {
                  file_info: {
                    filename: file_info.filename,
                    mime_type: file_info.mime_type,
                    size: file_info.size,
                    sha256: file_info.sha256,
                    download_url: file_info.url || file_info.download_url,
                    encrypted: true,
                  },
                }
              : {}),
          }),
        );
        const scope =
          'Readable export decrypted locally in your browser. No room keys or file decryption keys are included. File bytes are separate. Deleted content and edit history are excluded.';
        const text =
          format === 'json'
            ? JSON.stringify({ ...document, scope, messages: safe }, null, 2)
            : [
                '# ' + room.name,
                '',
                scope,
                '',
                ...safe.flatMap((message) => [
                  '---',
                  '',
                  '### ' + message.display_name + ' · ' + message.timestamp,
                  'Message ID: ' + message.id,
                  message.parent_id ? 'Reply to: ' + message.parent_id : '',
                  '',
                  message.content,
                  ...(message.file_info
                    ? [
                        'Attachment: ' +
                          message.file_info.filename +
                          ' · ' +
                          message.file_info.size +
                          ' bytes',
                      ]
                    : []),
                  Object.entries(message.reactions || {})
                    .map(([emoji, people]) => emoji + ' ' + people.join(', '))
                    .join('; '),
                  '',
                ]),
              ].join('\n');
        blob = new Blob([text], { type: format === 'json' ? 'application/json' : 'text/markdown' });
      } else blob = await response.blob();
      const url = URL.createObjectURL(blob),
        anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `noise-${room.name.replace(/[^a-z0-9_-]+/gi, '-').slice(0, 60) || 'room'}.${format === 'json' ? 'json' : 'md'}`;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setDone(true);
      toast('Your room export is ready.');
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('Take the conversation with you')}
      description={`Export a snapshot of ${room.name}.`}
      className="export-dialog"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            <Translate text="Close" />
          </Button>
          <Button icon={done ? Check : Download} loading={busy} onClick={download}>
            {done ? 'Download again' : 'Download export'}
          </Button>
        </>
      }
    >
      <div className="export-options" role="radiogroup" aria-label={t('Export format')}>
        {[
          ['markdown', FileText, 'Markdown', 'Readable notes for any editor.'],
          ['json', FileJson, 'JSON', 'Structured, versioned data.'],
        ].map(([value, Icon, label, description]) => (
          <label key={value} className={format === value ? 'selected' : ''}>
            <input
              type="radio"
              name="export-format"
              value={value}
              checked={format === value}
              onChange={() => {
                setFormat(value);
                setDone(false);
              }}
              disabled={busy}
            />
            <Icon size={24} />
            <span>
              <strong>{label}</strong>
              <small>{description}</small>
            </span>
            {format === value && <Check size={18} />}
          </label>
        ))}
      </div>
      <p className="export-note">
        Includes the full available message history and attachment references. File bytes are
        separate; download links still require room membership. The downloaded transcript is a
        readable local copy. Store it somewhere you trust.
      </p>
      {error && <ErrorNotice>{error}</ErrorNotice>}
      {done && (
        <p role="status" className="export-success">
          <Check size={16} />
          <Translate text="Download prepared." />
        </p>
      )}
    </Dialog>
  );
}
