import { RecoveryDialog } from './Recovery';
import { OfflineVaultDialog } from './OfflineVault';
import { TransfersDialog } from './Transfers';
import { ActivityDialog, readActivity, notifyActivity } from './ActivityPreferences';
import { DecisionsBoard } from './Decisions';
import { ReaderDialog } from './Reader';
import { JourneyDialog } from './Journey.jsx';
import { LanguageSelect, useI18n } from './i18n';
import { Wrench, ListChecks, Accessibility } from 'lucide-react';
('use client');

import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Type,
  Maximize2,
  Minimize2,
  MessageSquare,
  FolderOpen,
  Activity,
  Settings2,
  Plus,
  Search,
  Users,
  ArrowLeft,
  ArrowRight,
  ArrowDown,
  Hash,
  LockKeyhole,
  Sun,
  Moon,
  Send,
  Paperclip,
  Smile,
  X,
  RefreshCw,
  ShieldCheck,
  Info,
  LogOut,
  PanelLeft,
  Share2,
  CircleHelp,
  ChevronDown,
  FileUp,
  Check,
  LoaderCircle,
  WifiOff,
  Globe2,
  Bookmark,
  Command,
  Download,
  BookOpen,
  ScanLine,
  KeyRound,
} from 'lucide-react';
import { api, uploadFile, isEncryptedRoom } from './api';
import { getRoomSecret } from './crypto';
import { ScanDialog, ShareDialog, RoomKeyDialog } from './Sharing';
import { motionTokens, springs, useSafeMotion } from './motion';
import { Preferences } from './preferences';
import {
  Avatar,
  Brand,
  Button,
  Dialog,
  EmptyState,
  ErrorNotice,
  IconButton,
  dateLabel,
  fileSize,
  timeLabel,
  useMedia,
} from './ui';
import MessageBubble, { EMOJIS, messageId } from './Messages';
import { CommandMenu, SavedView, ExportDialog } from './Productivity';
import { InstallDialog } from './Portable';
import { WorkspaceGuide, CopyTextDialog } from './WorkspaceGuide';
import { MaterialButton } from './MaterialButton';
import {
  CreateRoomDialog,
  ProfileDialog,
  MessageDialog,
  RoomDetailsDialog,
  InviteDialog,
  MediaDialog,
  FilesView,
  DiagnosticsView,
  AboutDialog,
  SearchDialog,
} from './panels';

function readDraft(user, room) {
  try {
    return sessionStorage.getItem(`noise_draft:${user}:${room}`) || '';
  } catch {
    return '';
  }
}
function roomLocation(id, view = 'chat') {
  const query = new URLSearchParams();
  if (id !== 'main') query.set('room', id);
  if (view !== 'chat') query.set('view', view);
  return '/app' + (query.size ? '?' + query : '');
}
function useVisibility() {
  const [visible, setVisible] = useState(!document.hidden);
  useEffect(() => {
    const handler = () => setVisible(!document.hidden);
    document.addEventListener('visibilitychange', handler);
    return () => document.removeEventListener('visibilitychange', handler);
  }, []);
  return visible;
}

export default function Workspace({
  user,
  session,
  search,
  navigate,
  refreshSession,
  onLogout,
  toast,
}) {
  const { t } = useI18n();
  const [decisionSource, setDecisionSource] = useState(null);
  const [activityPrefs, setActivityPrefs] = useState(() => readActivity(user.id));
  const notifiedSequences = useRef(new Map());
  const params = new URLSearchParams(search);
  const roomId = params.get('room') || 'main';
  const requestedView = params.get('view') || 'chat';
  const view = ['chat', 'files', 'saved', 'diagnostics', 'decisions'].includes(requestedView)
    ? requestedView
    : 'chat';
  const inviteCode = params.get('invite');
  const focusedMessage = params.get('message');
  const prefs = useContext(Preferences);
  const phone = useMedia('(max-width: 760px), (max-width: 900px) and (max-height: 500px)');
  const visible = useVisibility();
  const viewMotion = useSafeMotion(motionTokens.distance.xs);
  const [focusMode, setFocusMode] = useState(false);
  const [mobileConversation, setMobileConversation] = useState(Boolean(params.get('room')));
  const [rooms, setRooms] = useState([]);
  const [roomsLoading, setRoomsLoading] = useState(true);
  const [roomSearch, setRoomSearch] = useState('');
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [history, setHistory] = useState({ has_more: false, next_cursor: null });
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [networkError, setNetworkError] = useState('');
  const [dialog, setDialog] = useState(null);
  const [guideFollowup, setGuideFollowup] = useState(null);
  const guidedDialog = useRef(false);
  useEffect(() => {
    if (!dialog) guidedDialog.current = false;
  }, [dialog]);
  function closeDialog() {
    const returnToGuide = guidedDialog.current;
    guidedDialog.current = false;
    if (returnToGuide) setGuideFollowup(null);
    setDialog(returnToGuide ? { type: 'guide' } : null);
  }
  const [reply, setReply] = useState(null);
  const [draft, setDraft] = useState(() => readDraft(user.id, roomId));
  const [pending, setPending] = useState(() => {
    try {
      return JSON.parse(sessionStorage.getItem('noise_pending:' + user.id) || '[]').map((item) => ({
        ...item,
        delivery: 'failed',
        error: 'Delivery was not confirmed. Retry safely to check.',
      }));
    } catch {
      return [];
    }
  });
  const [showEmoji, setShowEmoji] = useState(false);
  const [upload, setUpload] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [newMessages, setNewMessages] = useState(false);
  const [transport, setTransport] = useState(session.transport || session.security || {});
  const listRef = useRef(null);
  const inputRef = useRef(null);
  const fileRef = useRef(null);
  const roomRef = useRef(roomId);
  const viewRef = useRef(view);
  viewRef.current = view;
  const draftRef = useRef(draft);
  const nearBottom = useRef(true);
  const initialScroll = useRef(true);
  const requestSequence = useRef(0);
  const roomRequestSequence = useRef(0);
  const conversationVisible = useRef(false);
  conversationVisible.current = view === 'chat' && (!phone || mobileConversation);
  const latestVisibleSequence = useRef(0);
  const savingMessages = useRef(new Set());
  const joinLock = useRef(false);
  const inviteHandled = useRef('');
  const activeRoom = rooms.find((room) => room.id === roomId);
  const maxChars = session.limits?.max_message_chars || 16000;
  const maxFileBytes = session.limits?.max_file_bytes || 10 * 1024 * 1024;
  const currentPending = pending.filter((item) => item.room_id === roomId);
  const isMember = activeRoom?.is_member;
  const [keyReady, setKeyReady] = useState(false);
  const [keyRevision, setKeyRevision] = useState(0);
  const protectedRoom = isEncryptedRoom(activeRoom);
  const canCompose = isMember && (!protectedRoom || keyReady);
  useEffect(() => {
    const changed = () => setKeyRevision((value) => value + 1);
    window.addEventListener('noise-keys-changed', changed);
    return () => window.removeEventListener('noise-keys-changed', changed);
  }, []);
  useEffect(() => {
    let active = true;
    setKeyReady(false);
    if (protectedRoom)
      getRoomSecret(user.id, roomId)
        .then((secret) => {
          if (active) setKeyReady(Boolean(secret));
        })
        .catch(() => {});
    return () => {
      active = false;
    };
  }, [roomId, protectedRoom, user.id, keyRevision]);
  const unreadTotal = rooms.reduce((sum, room) => sum + (room.unread_count || 0), 0);

  const loadRooms = useCallback(
    async (signal) => {
      const sequence = ++roomRequestSequence.current;
      const result = await api('/api/rooms', { signal });
      if (sequence !== roomRequestSequence.current) return result.rooms;
      setRooms((previous) =>
        JSON.stringify(previous) === JSON.stringify(result.rooms) ? previous : result.rooms,
      );
      let newActivity = false;
      for (const room of result.rooms) {
        const last = room.last_message,
          seq = last?.seq || 0,
          previous = notifiedSequences.current.get(room.id);
        if (
          previous !== undefined &&
          seq > previous &&
          (room.unread_count || 0) > 0 &&
          String(last?.sender_id) !== String(user.id)
        )
          newActivity = true;
        notifiedSequences.current.set(room.id, Math.max(seq, previous || 0));
      }
      if (newActivity && document.hidden && readActivity(user.id).enabled)
        notifyActivity().catch(() => {});
      setRoomsLoading(false);
      return result.rooms;
    },
    [user.id],
  );
  const scrollBottom = useCallback(
    (smooth = false) => {
      const list = listRef.current;
      if (list)
        list.scrollTo({
          top: list.scrollHeight,
          behavior: smooth && !prefs.reduceMotion ? 'smooth' : 'instant',
        });
      setNewMessages(false);
      nearBottom.current = true;
    },
    [prefs.reduceMotion],
  );
  const markRead = useCallback(
    (id, seq) =>
      seq &&
      api(`/api/rooms/${encodeURIComponent(id)}/read`, {
        method: 'POST',
        data: { last_read_seq: seq },
      }).catch(() => {}),
    [],
  );
  const fetchMessages = useCallback(
    async ({ initial = false, signal } = {}) => {
      const id = roomId;
      const sequence = requestSequence.current;
      const result = await api(
        `/api/rooms/${encodeURIComponent(id)}/messages?limit=50${focusedMessage ? '&around=' + encodeURIComponent(focusedMessage) : ''}`,
        { signal },
      );
      if (id !== roomRef.current || sequence !== requestSequence.current) return;
      setMessages((previous) => {
        // Keep already-loaded older history while refreshing the most recent window.
        const ids = new Set(result.messages.map(messageId));
        const older = initial
          ? []
          : previous.filter(
              (message) =>
                !ids.has(messageId(message)) &&
                message.timestamp < (result.messages[0]?.timestamp || ''),
            );
        const next = [...older, ...result.messages];
        return JSON.stringify(next) === JSON.stringify(previous) ? previous : next;
      });
      if (initial) setHistory({ has_more: result.has_more, next_cursor: result.next_cursor });
      setPending((previous) =>
        previous.filter(
          (item) =>
            !result.messages.some(
              (message) => message.client_id && message.client_id === item.client_id,
            ),
        ),
      );
      setLoading(false);
      setError('');
      setNetworkError('');
      if (
        document.hasFocus() &&
        viewRef.current === 'chat' &&
        conversationVisible.current &&
        nearBottom.current &&
        !focusedMessage
      )
        markRead(id, result.messages.at(-1)?.seq);
    },
    [roomId, focusedMessage, markRead],
  );

  useEffect(() => {
    roomRef.current = roomId;
    requestSequence.current += 1;
    const controller = new AbortController();
    setMessages([]);
    latestVisibleSequence.current = 0;
    setLoadingMore(false);
    setLoading(true);
    setError('');
    setReply(null);
    setShowEmoji(false);
    const restored = readDraft(user.id, roomId);
    draftRef.current = restored;
    setDraft(restored);
    initialScroll.current = true;
    nearBottom.current = true;
    setNewMessages(false);
    fetchMessages({ initial: true, signal: controller.signal }).catch((error) => {
      if (!controller.signal.aborted) {
        setError(error.message);
        setLoading(false);
      }
    });
    return () => controller.abort();
  }, [roomId, user.id, fetchMessages]);
  useEffect(() => {
    try {
      sessionStorage.setItem('noise_pending:' + user.id, JSON.stringify(pending));
    } catch {}
  }, [pending, user.id]);
  const updateDraft = (value) => {
    const next = typeof value === 'function' ? value(draftRef.current) : value;
    draftRef.current = next;
    setDraft(next);
    try {
      sessionStorage.setItem(`noise_draft:${user.id}:${roomId}`, next);
    } catch {}
  };
  useEffect(() => {
    const controller = new AbortController();
    loadRooms(controller.signal).catch((error) => {
      if (!controller.signal.aborted) {
        setNetworkError(error.message);
        setRoomsLoading(false);
      }
    });
    return () => controller.abort();
  }, [loadRooms]);
  useEffect(() => {
    const update = () => setActivityPrefs(readActivity(user.id));
    window.addEventListener('noise-activity-preferences', update);
    return () => window.removeEventListener('noise-activity-preferences', update);
  }, [user.id]);
  useEffect(() => {
    if (location.hash.includes('pair=')) setDialog({ type: 'recovery' });
  }, []);
  useEffect(() => {
    if (!visible && !activityPrefs.enabled) return;
    let active = true,
      inFlight = false,
      failures = 0,
      timer;
    const base = visible ? (activityPrefs.lowData ? 10000 : 2000) : 30000;
    const schedule = () => {
      clearTimeout(timer);
      if (active) timer = setTimeout(poll, Math.min(60000, base * 2 ** Math.min(failures, 5)));
    };
    const poll = async () => {
      if (inFlight || !active || !navigator.onLine) {
        schedule();
        return;
      }
      inFlight = true;
      try {
        await Promise.all([
          loadRooms(),
          visible && view === 'chat' && isMember ? fetchMessages() : Promise.resolve(),
        ]);
        failures = 0;
        if (active) setNetworkError('');
      } catch (error) {
        failures++;
        if (active) {
          setNetworkError(error.message);
          if (error.status === 401) refreshSession();
        }
      } finally {
        inFlight = false;
        schedule();
      }
    };
    schedule();
    const online = () => {
      clearTimeout(timer);
      poll();
    };
    window.addEventListener('online', online);
    return () => {
      active = false;
      clearTimeout(timer);
      window.removeEventListener('online', online);
    };
  }, [visible, activityPrefs, view, isMember, fetchMessages, loadRooms, refreshSession]);
  useEffect(() => {
    if (loading || !messages.length) return;
    const latest = messages.at(-1)?.seq || 0;
    const hasNew = latestVisibleSequence.current > 0 && latest > latestVisibleSequence.current;
    latestVisibleSequence.current = latest;
    if (initialScroll.current && focusedMessage) {
      requestAnimationFrame(() => {
        document
          .getElementById('message-' + focusedMessage)
          ?.scrollIntoView({ block: 'center', behavior: 'instant' });
        nearBottom.current = false;
      });
      initialScroll.current = false;
    } else if (initialScroll.current || nearBottom.current) {
      requestAnimationFrame(() => scrollBottom());
      initialScroll.current = false;
    } else if (hasNew) setNewMessages(true);
  }, [messages, loading, scrollBottom, focusedMessage]);
  useEffect(() => {
    document.title =
      view === 'chat'
        ? `${activeRoom?.name || 'Conversations'} · Noise`
        : `${view === 'files' ? 'Shared files' : view === 'saved' ? 'Saved messages' : view === 'decisions' ? 'Shared decisions' : 'Diagnostics'} · Noise`;
  }, [activeRoom?.name, view]);
  useEffect(() => {
    if (inviteCode && inviteHandled.current !== inviteCode) {
      inviteHandled.current = inviteCode;
      setDialog({ type: 'joinInvite', roomId, inviteCode });
    }
  }, [inviteCode, roomId]);
  useEffect(() => {
    const handler = (event) => {
      if (event.key === 'Escape' && showEmoji && !dialog) {
        event.preventDefault();
        setShowEmoji(false);
        inputRef.current?.focus();
        return;
      }
      if (
        event.key === 'Escape' &&
        focusMode &&
        !dialog &&
        !document.querySelector('[role=menu]')
      ) {
        setFocusMode(false);
        return;
      }
      if ((event.metaKey || event.ctrlKey) && event.key === 'k') {
        if (dialog && !['commands', 'search'].includes(dialog.type)) return;
        event.preventDefault();
        const type = event.shiftKey ? 'search' : 'commands';
        setDialog(dialog?.type === type ? null : { type });
      } else if (
        event.key === '/' &&
        !event.target.closest('input, textarea, [contenteditable], [role=dialog]')
      ) {
        event.preventDefault();
        document.getElementById('room-search')?.focus();
      }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [focusMode, dialog, showEmoji]);

  const switchRoom = (id, message = null) => {
    setReply(null);
    const target = roomLocation(id);
    navigate(
      target +
        (message
          ? (target.includes('?') ? '&' : '?') + 'message=' + encodeURIComponent(message)
          : ''),
    );
    setMobileConversation(true);
  };
  const joinRoom = async (room) => {
    if (joinLock.current) return;
    joinLock.current = true;
    try {
      await api(`/api/rooms/${encodeURIComponent(room.id)}/join`, { method: 'POST', data: {} });
      await loadRooms();
      if (room.id === roomId) {
        setLoading(true);
        setError('');
        try {
          await fetchMessages({ initial: true });
        } catch (error) {
          setError(error.message);
          setLoading(false);
        }
      }
      switchRoom(room.id);
      toast(`You joined ${room.name}.`);
    } catch (error) {
      toast(error.message, true);
    } finally {
      joinLock.current = false;
    }
  };
  const loadEarlier = async () => {
    if (loadingMore || !history.has_more) return;
    const id = roomId;
    const sequence = requestSequence.current;
    const list = listRef.current;
    const oldHeight = list?.scrollHeight || 0;
    setLoadingMore(true);
    try {
      const result = await api(
        `/api/rooms/${encodeURIComponent(id)}/messages?limit=50&before=${encodeURIComponent(history.next_cursor)}`,
      );
      if (id !== roomRef.current || sequence !== requestSequence.current) return;
      setMessages((previous) => [
        ...result.messages.filter(
          (message) => !previous.some((item) => messageId(item) === messageId(message)),
        ),
        ...previous,
      ]);
      setHistory({ has_more: result.has_more, next_cursor: result.next_cursor });
      requestAnimationFrame(() => {
        if (list && sequence === requestSequence.current)
          list.scrollTop += list.scrollHeight - oldHeight;
      });
    } catch (error) {
      if (sequence === requestSequence.current) toast(error.message, true);
    } finally {
      if (sequence === requestSequence.current) setLoadingMore(false);
    }
  };
  const deliver = useCallback(
    async (packet) => {
      const sending = { ...packet, delivery: 'sending', error: '' };
      setPending((items) => [
        ...items.filter((item) => item.client_id !== packet.client_id),
        sending,
      ]);
      try {
        const result = await api(`/api/rooms/${encodeURIComponent(packet.room_id)}/messages`, {
          method: 'POST',
          data: {
            content: packet.content,
            parent_id: packet.parent_id,
            client_id: packet.client_id,
          },
        });
        if (packet.room_id === roomRef.current) {
          if (typeof result.message === 'object')
            setMessages((items) =>
              items.some((item) => messageId(item) === messageId(result.message))
                ? items
                : [...items, result.message],
            );
          else await fetchMessages();
        }
        setPending((items) => items.filter((item) => item.client_id !== packet.client_id));
        loadRooms();
      } catch (error) {
        setPending((items) =>
          items.map((item) =>
            item.client_id === packet.client_id
              ? { ...item, delivery: 'failed', error: error.message }
              : item,
          ),
        );
      }
    },
    [fetchMessages, loadRooms],
  );
  const dismissPending = useCallback(
    (message) =>
      setPending((items) => items.filter((item) => item.client_id !== message.client_id)),
    [],
  );
  const send = (event) => {
    event?.preventDefault();
    const text = draftRef.current.trim();
    if (!text || !canCompose) return;
    if (pending.length >= 50) {
      toast('Retry or dismiss unconfirmed messages before sending more.', true);
      return;
    }
    if (text.length > maxChars) {
      toast(`Keep messages under ${maxChars.toLocaleString()} characters.`, true);
      return;
    }
    const clientId = crypto.randomUUID();
    const packet = {
      id: 'pending-' + clientId,
      client_id: clientId,
      room_id: roomId,
      content: text,
      parent_id: reply ? messageId(reply) : null,
      parent: reply
        ? { sender: reply.sender, display_name: reply.display_name, content: reply.content }
        : null,
      timestamp: new Date().toISOString(),
      sender: user.username,
      display_name: user.display_name,
      sender_id: user.id,
      reactions: {},
    };
    updateDraft('');
    setReply(null);
    setShowEmoji(false);
    nearBottom.current = true;
    deliver(packet);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      scrollBottom();
    });
  };
  const react = useCallback(
    async (message, emoji, action) => {
      try {
        const result = await api(`/api/messages/${messageId(message)}/reactions`, {
          method: 'POST',
          data: { emoji, action },
        });
        if (result.message)
          setMessages((items) =>
            items.map((item) =>
              messageId(item) === messageId(result.message) ? result.message : item,
            ),
          );
        else await fetchMessages();
      } catch (error) {
        toast(error.message, true);
      }
    },
    [fetchMessages, toast],
  );
  const messageAction = useCallback(
    async (action, message) => {
      if (action === 'save') {
        const id = messageId(message);
        if (savingMessages.current.has(id)) return;
        savingMessages.current.add(id);
        try {
          const result = await api(`/api/messages/${encodeURIComponent(id)}/saved`, {
            method: message.is_saved ? 'DELETE' : 'PUT',
          });
          setMessages((items) =>
            items.map((item) =>
              messageId(item) === id ? { ...item, is_saved: result.saved } : item,
            ),
          );
          toast(
            result.saved
              ? 'Saved to your personal collection.'
              : 'Removed from your saved messages.',
          );
        } catch (error) {
          toast(error.message, true);
        } finally {
          savingMessages.current.delete(id);
        }
      } else if (action === 'decision') {
        setDecisionSource(message);
        navigate(roomLocation(roomId, 'decisions'));
        setMobileConversation(true);
      } else if (action === 'reader' || action === 'journey') {
        setDialog({ type: action, message });
      } else if (action === 'copyText') {
        if (message.locked || message.deleted) return;
        try {
          await navigator.clipboard.writeText(message.content || '');
          toast('Message text copied.');
        } catch {
          setDialog({ type: 'copyText', message });
        }
      } else if (action === 'copyLink') {
        try {
          const path = roomLocation(message.room_id || roomId);
          await navigator.clipboard.writeText(
            location.origin +
              path +
              (path.includes('?') ? '&' : '?') +
              'message=' +
              encodeURIComponent(messageId(message)),
          );
          toast('Message link copied. Room access is still required.');
        } catch {
          toast('Could not copy the link. Use message search to open this message.', true);
        }
      } else if (action === 'focusReply') {
        inputRef.current?.focus();
      } else if (action === 'reply') {
        setReply(message);
      } else if (action === 'parent') {
        const target = document.getElementById('message-' + message.parent_id);
        if (target) {
          target.scrollIntoView({
            behavior: prefs.reduceMotion ? 'instant' : 'smooth',
            block: 'center',
          });
          target.classList.add('highlight-message');
          setTimeout(() => target.classList.remove('highlight-message'), 1600);
        } else setDialog({ type: 'message', action: 'parent', message });
      } else setDialog({ type: 'message', action, message });
    },
    [prefs.reduceMotion, roomId, toast, navigate],
  );
  const selectFile = async (file) => {
    if (!file || upload) return;
    if (!canCompose) {
      toast(
        protectedRoom
          ? 'Unlock this room before sharing a file.'
          : 'Join this room before sharing a file.',
        true,
      );
      return;
    }
    if (file.size > maxFileBytes) {
      toast(`Choose a file smaller than ${fileSize(maxFileBytes)}.`, true);
      return;
    }
    const id = roomId;
    setUpload({ name: file.name, progress: 0, roomId: id });
    try {
      await uploadFile(`/api/rooms/${encodeURIComponent(id)}/files`, file, (progress) =>
        setUpload((value) => (value ? { ...value, progress } : value)),
      );
      if (roomRef.current === id) {
        nearBottom.current = true;
        await fetchMessages();
      }
      toast('File shared with the room.');
      loadRooms();
    } catch (error) {
      toast(error.message, true);
    } finally {
      setUpload(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  };
  const reconnect = async () => {
    try {
      const result = await api('/api/transport/reconnect', { method: 'POST', data: {} });
      setTransport(result.transport || result);
      await fetchMessages();
      setNetworkError('');
      toast('Connection restored.');
    } catch (error) {
      toast(error.message, true);
    }
  };
  const filtered = rooms.filter((room) =>
    `${room.name} ${room.description || ''}`.toLowerCase().includes(roomSearch.toLowerCase()),
  );
  const joined = filtered.filter((room) => room.is_member);
  const discover = filtered.filter((room) => !room.is_member);

  return (
    <div
      className={`workspace view-${view} ${mobileConversation ? 'conversation-open' : ''} ${focusMode && view === 'chat' ? 'focus-mode' : ''}`}
    >
      <nav className="nav-rail" aria-label="Main navigation">
        <div className="workspace-brand">
          <Brand />
          <span className="workspace-edition">{t('WORKSPACE')}</span>
        </div>
        <div className="workspace-command-wrap">
          <button
            className="workspace-command"
            onClick={() => setDialog({ type: 'commands' })}
            aria-label={t('Open command menu')}
            aria-keyshortcuts="Meta+K Control+K"
          >
            <Search size={16} />
            <span>{t('Command menu')}</span>
          </button>
          <kbd aria-hidden="true">⌘ K</kbd>
        </div>
        <div className="rail-main">
          <button
            className={`rail-button ${view === 'chat' ? 'active' : ''}`}
            aria-label={t('Chats — conversations')}
            title="Conversations"
            onClick={() => {
              navigate(roomLocation(roomId));
              if (phone) setMobileConversation(false);
            }}
          >
            <MessageSquare size={21} />
            <span className="mobile-nav-label">{t('Chats')}</span>
            {unreadTotal > 0 && (
              <span className="rail-unread" aria-label={`${unreadTotal} unread messages`} />
            )}
          </button>
          <button
            className={`rail-button ${view === 'files' ? 'active' : ''}`}
            aria-label={t('Shared files')}
            title={t('Shared files')}
            onClick={() => navigate(roomLocation(roomId, 'files'))}
          >
            <FolderOpen size={21} />
            <span className="mobile-nav-label">{t('Files')}</span>
          </button>
          <button
            className={`rail-button ${view === 'saved' ? 'active' : ''}`}
            aria-label={t('Saved messages')}
            title={t('Saved messages')}
            onClick={() => navigate(roomLocation(roomId, 'saved'))}
          >
            <Bookmark size={21} />
            <span className="mobile-nav-label">{t('Saved')}</span>
          </button>
          <button
            className={`rail-button ${view === 'diagnostics' ? 'active' : ''}`}
            aria-label={t('Transport diagnostics')}
            title={t('Transport diagnostics')}
            onClick={() => navigate(roomLocation(roomId, 'diagnostics'))}
          >
            <Activity size={21} />
            <span className="mobile-nav-label">{t('Diagnostics')}</span>
          </button>
        </div>
        <div className="rail-bottom">
          <button
            className="rail-button"
            onClick={() => setDialog({ type: 'about' })}
            aria-label={t('About security and privacy')}
            title="Security and privacy"
          >
            <ShieldCheck size={21} />
          </button>
          <button
            className="rail-button"
            onClick={() => prefs.setTheme(prefs.theme === 'dark' ? 'light' : 'dark')}
            aria-label={`Switch to ${prefs.theme === 'dark' ? 'light' : 'dark'} theme`}
            title="Change theme"
          >
            {prefs.theme === 'dark' ? <Sun size={21} /> : <Moon size={21} />}
          </button>
          <button
            className="rail-profile"
            onClick={() => setDialog({ type: 'profile' })}
            aria-label={t('Settings — profile and account')}
            title="Profile and settings"
          >
            <Settings2 size={21} aria-hidden="true" />
            <span className="mobile-nav-label">{t('Settings')}</span>
          </button>
        </div>
      </nav>
      <aside
        className="room-sidebar"
        aria-label={t('Rooms')}
        role={phone && !mobileConversation && view === 'chat' ? 'main' : undefined}
        id={phone && !mobileConversation && view === 'chat' ? 'main-content' : undefined}
        tabIndex={-1}
      >
        <header className="sidebar-heading">
          <div>
            <span className="eyebrow">{t('PROJECT SPACES')}</span>
            <h1>
              {t('Rooms')}
              <span className="count">{rooms.filter((room) => room.is_member).length}</span>
            </h1>
          </div>
          <div className="sidebar-heading-actions">
            <IconButton
              icon={Command}
              label="Open command menu"
              className="mobile-command-trigger"
              onClick={() => setDialog({ type: 'commands' })}
            />
            <IconButton
              icon={Plus}
              label="Create a room"
              onClick={() => setDialog({ type: 'create' })}
            />
          </div>
        </header>
        <div className="room-portability">
          <MaterialButton onClick={() => setDialog({ type: 'scan' })}>
            <ScanLine size={16} />
            {t('Scan invitation')}
          </MaterialButton>
          <MaterialButton onClick={() => setDialog({ type: 'shareApp' })}>
            <Share2 size={16} />
            {t('Share app')}
          </MaterialButton>
        </div>
        <MaterialButton
          className="workspace-guide-trigger"
          onClick={() => setDialog({ type: 'guide' })}
        >
          <BookOpen size={17} />
          <span>{t('Explore Noise')}</span>
          <span className="guide-trigger-hint">{t('A hands-on guide')}</span>
          <ArrowRight size={15} />
        </MaterialButton>
        <div className="workspace-tools">
          <Button variant="secondary" icon={Wrench} onClick={() => setDialog({ type: 'tools' })}>
            {t('Workspace tools')}
          </Button>
          <Button
            variant="secondary"
            icon={ListChecks}
            disabled={!isMember}
            onClick={() => {
              navigate(roomLocation(roomId, 'decisions'));
              setMobileConversation(true);
            }}
          >
            {t('Shared decisions')}
          </Button>
        </div>
        <div className="sidebar-search">
          <Search size={17} />
          <label className="sr-only" htmlFor="room-search">
            {t('Find a room')}
          </label>
          <input
            id="room-search"
            type="search"
            placeholder={t('Find a room')}
            value={roomSearch}
            onChange={(event) => setRoomSearch(event.target.value)}
          />
          <kbd>/</kbd>
        </div>
        <div className="sidebar-list">
          <div className="section-label">{t('YOUR ROOMS')}</div>
          {roomsLoading ? (
            <div className="room-skeleton" role="status" aria-label="Loading rooms">
              <span />
              <span />
              <span />
            </div>
          ) : joined.length ? (
            joined.map((room) => (
              <MaterialButton
                key={room.id}
                className={`room-row ${roomId === room.id ? 'selected' : ''}`}
                onClick={() => switchRoom(room.id)}
                aria-current={roomId === room.id ? 'page' : undefined}
              >
                {roomId === room.id && (
                  <motion.span
                    className="room-selected-indicator"
                    layoutId="room-selection"
                    transition={springs.snappy}
                  />
                )}
                <Avatar room privateRoom={room.visibility === 'private'} name={room.name} />
                <span className="room-row-content">
                  <span className="room-row-heading">
                    <strong>{room.name}</strong>
                    <time>
                      {room.last_message?.timestamp ? timeLabel(room.last_message.timestamp) : ''}
                    </time>
                  </span>
                  <span className="room-preview">
                    {room.last_message
                      ? room.last_message.deleted
                        ? 'Message deleted'
                        : room.last_message.file_info
                          ? 'Shared an attachment'
                          : room.last_message.content
                      : room.description || 'Start a conversation'}
                  </span>
                </span>
                {room.unread_count > 0 && (
                  <span className="unread-count">
                    {room.unread_count > 99 ? '99+' : room.unread_count}
                  </span>
                )}
              </MaterialButton>
            ))
          ) : (
            <p className="sidebar-empty">
              {roomSearch ? 'No rooms match your search.' : 'Your rooms will appear here.'}
            </p>
          )}
          {discover.length > 0 && (
            <>
              <div className="section-label discover-label">{t('DISCOVER PUBLIC ROOMS')}</div>
              {discover.map((room) => (
                <div className="discover-row" key={room.id}>
                  <Avatar room />
                  <span>
                    <strong>{room.name}</strong>
                    <small>{room.description || `${room.member_count} members`}</small>
                  </span>
                  <Button
                    variant="quiet"
                    onClick={() => joinRoom(room)}
                    aria-label={`Join ${room.name}`}
                  >
                    Join
                  </Button>
                </div>
              ))}
            </>
          )}
        </div>
        <footer className="sidebar-footer">
          <span className={`connection-dot ${networkError ? 'offline' : ''}`} />
          <span>{networkError ? 'Connection interrupted' : 'All conversations in sync'}</span>
          <button
            aria-label="Open message search"
            title="Search all messages (Ctrl or Command Shift K)"
            onClick={() => setDialog({ type: 'search' })}
          >
            <Search size={16} />
          </button>
        </footer>
      </aside>
      <main
        id={phone && !mobileConversation && view === 'chat' ? undefined : 'main-content'}
        className={`workspace-main${guideFollowup && !dialog ? ' guide-following' : ''}`}
        tabIndex={-1}
      >
        {guideFollowup && !dialog && (
          <div className="walkthrough-return" role="region" aria-label={t('Walkthrough return')}>
            <div>
              <small>{t('Walkthrough')}</small>
              <strong>{t(guideFollowup.title)}</strong>
            </div>
            <div>
              <Button
                variant="secondary"
                onClick={() => {
                  setGuideFollowup(null);
                  setDialog({ type: 'guide' });
                }}
              >
                {t('Back to walkthrough')}
              </Button>
              <IconButton
                icon={X}
                label={t('End walkthrough')}
                onClick={() => setGuideFollowup(null)}
              />
            </div>
          </div>
        )}
        <AnimatePresence initial={false} mode="wait">
          <motion.div className="workspace-view" key={view} {...viewMotion}>
            {view === 'decisions' ? (
              activeRoom?.is_member ? (
                <DecisionsBoard
                  key={roomId}
                  room={activeRoom}
                  user={user}
                  sourceMessage={decisionSource}
                  onSourceConsumed={() => setDecisionSource(null)}
                  onNavigate={(room, id) => switchRoom(room, id)}
                />
              ) : (
                <EmptyState icon={ListChecks} title={t('Shared decisions')}>
                  {t('Join a room to use its decisions board.')}
                </EmptyState>
              )
            ) : view === 'files' ? (
              <FilesView
                userId={user.id}
                rooms={rooms.filter((room) => room.is_member)}
                roomId={roomId}
                toast={toast}
                onOpenRoom={switchRoom}
              />
            ) : view === 'saved' ? (
              <SavedView onOpen={switchRoom} toast={toast} />
            ) : view === 'diagnostics' ? (
              <DiagnosticsView toast={toast} userId={user.id} />
            ) : (
              <section
                className="conversation"
                aria-label={activeRoom?.name || 'Conversation'}
                onDragOver={(event) => {
                  if (event.dataTransfer.types.includes('Files')) {
                    event.preventDefault();
                    setDragging(true);
                  }
                }}
                onDragLeave={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false);
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  setDragging(false);
                  if (event.dataTransfer.files.length > 1) toast('Share one file at a time.', true);
                  else selectFile(event.dataTransfer.files[0]);
                }}
              >
                <header className="conversation-header">
                  <IconButton
                    icon={ArrowLeft}
                    label="Back to rooms"
                    className="mobile-back"
                    onClick={() => setMobileConversation(false)}
                  />
                  <Avatar
                    room
                    privateRoom={activeRoom?.visibility === 'private'}
                    name={activeRoom?.name}
                  />
                  <button
                    className="conversation-title"
                    onClick={() => activeRoom && setDialog({ type: 'details', room: activeRoom })}
                  >
                    <h2>{activeRoom?.name || 'Conversation'}</h2>
                    <span>
                      {activeRoom?.visibility === 'private' ? (
                        <LockKeyhole size={12} />
                      ) : (
                        <Globe2 size={12} />
                      )}{' '}
                      <span>
                        {activeRoom?.visibility === 'private' ? 'Private room' : 'Public room'}
                      </span>
                      <span className="separator">·</span>
                      <span>
                        {activeRoom?.member_count || 0}{' '}
                        {(activeRoom?.member_count || 0) === 1 ? 'member' : 'members'}
                      </span>
                      <ChevronDown size={12} />
                    </span>
                  </button>
                  <div className="conversation-header-actions">
                    {protectedRoom && (
                      <IconButton
                        icon={KeyRound}
                        className="room-key-button"
                        label="Room key and recovery"
                        onClick={() => setDialog({ type: 'roomKey', room: activeRoom })}
                      />
                    )}
                    <IconButton
                      icon={Download}
                      label="Export room"
                      className="export-room-button"
                      onClick={() => activeRoom && setDialog({ type: 'export', room: activeRoom })}
                    />
                    <IconButton
                      icon={focusMode ? Minimize2 : Maximize2}
                      label={focusMode ? 'Exit focus mode' : 'Enter focus mode'}
                      aria-pressed={focusMode}
                      className="focus-toggle"
                      onClick={() => setFocusMode((value) => !value)}
                    />
                    <IconButton
                      icon={Search}
                      label="Search messages"
                      onClick={() => setDialog({ type: 'search' })}
                    />
                    <IconButton
                      icon={Users}
                      label="Room members and details"
                      onClick={() => activeRoom && setDialog({ type: 'details', room: activeRoom })}
                    />
                    {activeRoom?.visibility === 'private' && (
                      <IconButton
                        icon={Share2}
                        label="Invite to room"
                        onClick={() => setDialog({ type: 'invite', room: activeRoom })}
                      />
                    )}
                  </div>
                </header>
                {networkError && (
                  <div className="network-banner" role="status">
                    <WifiOff size={16} />
                    <span>{networkError}</span>
                    <button onClick={reconnect}>Reconnect</button>
                  </div>
                )}
                <div className={`room-privacy-strip ${protectedRoom ? 'encrypted' : 'legacy'}`}>
                  <ShieldCheck size={15} />
                  <span>
                    {protectedRoom
                      ? keyReady
                        ? 'End-to-end encrypted · key on this device'
                        : 'Encrypted room · key needed on this device'
                      : 'Server-readable room · use a new private room for E2EE'}
                  </span>
                  {protectedRoom && (
                    <button onClick={() => setDialog({ type: 'roomKey', room: activeRoom })}>
                      {keyReady ? 'Key details' : 'Unlock room'}
                    </button>
                  )}
                </div>
                <div
                  className="conversation-body"
                  ref={listRef}
                  onScroll={() => {
                    const list = listRef.current;
                    nearBottom.current =
                      list.scrollHeight - list.scrollTop - list.clientHeight < 110;
                    if (nearBottom.current) setNewMessages(false);
                  }}
                  aria-label="Messages"
                >
                  {loading ? (
                    <div className="message-skeleton" role="status" aria-label="Loading messages">
                      <span />
                      <span />
                      <span />
                    </div>
                  ) : error ? (
                    <div className="conversation-error">
                      <ErrorNotice
                        onRetry={() => {
                          setLoading(true);
                          fetchMessages({ initial: true }).catch((error) => {
                            setError(error.message);
                            setLoading(false);
                          });
                        }}
                      >
                        {error}
                      </ErrorNotice>
                      {!isMember && activeRoom && (
                        <Button onClick={() => joinRoom(activeRoom)}>Join this room</Button>
                      )}
                    </div>
                  ) : (
                    <>
                      {history.has_more && (
                        <div className="load-earlier">
                          <Button variant="quiet" loading={loadingMore} onClick={loadEarlier}>
                            Load earlier messages
                          </Button>
                        </div>
                      )}
                      {!messages.length && !currentPending.length ? (
                        <EmptyState title="Start the conversation">
                          You’re in {activeRoom?.name || 'this room'}. Say hello, share a thought,
                          or bring a file to the table.
                        </EmptyState>
                      ) : (
                        <div className="message-list">
                          {[...messages, ...currentPending].map((message, index, all) => (
                            <React.Fragment key={messageId(message)}>
                              {(index === 0 ||
                                dateLabel(all[index - 1].timestamp) !==
                                  dateLabel(message.timestamp)) && (
                                <div className="date-separator">
                                  <span>{dateLabel(message.timestamp)}</span>
                                </div>
                              )}
                              <MessageBubble
                                message={message}
                                user={user}
                                onAction={messageAction}
                                onReaction={react}
                                onRetry={deliver}
                                onDismiss={dismissPending}
                              />
                            </React.Fragment>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
                {(newMessages || focusedMessage) && (
                  <button
                    className="new-messages-button"
                    onClick={() => (focusedMessage ? switchRoom(roomId) : scrollBottom(true))}
                  >
                    <ArrowDown size={15} />
                    {focusedMessage ? 'Back to latest messages' : 'New messages'}
                  </button>
                )}
                {dragging && (
                  <div className="drop-overlay">
                    <FileUp size={34} />
                    <strong>Drop a file into the conversation</strong>
                    <span>Up to {fileSize(maxFileBytes)}. Shared with room members.</span>
                  </div>
                )}
                <footer className="composer-area">
                  <AnimatePresence>
                    {reply && (
                      <motion.div key="reply-context" className="reply-composer" {...viewMotion}>
                        <div>
                          <span>
                            Replying to <strong>{reply.display_name || reply.sender}</strong>
                          </span>
                          <p>{reply.content?.slice(0, 120) || reply.file_info?.filename}</p>
                        </div>
                        <IconButton icon={X} label="Cancel reply" onClick={() => setReply(null)} />
                      </motion.div>
                    )}
                  </AnimatePresence>
                  {upload && (
                    <div className="upload-status" role="status">
                      <LoaderCircle size={15} className="spin" />
                      <span>Sharing {upload.name}</span>
                      <strong>{upload.progress}%</strong>
                      {protectedRoom && (
                        <Button variant="quiet" onClick={() => setDialog({ type: 'transfers' })}>
                          {t('Manage transfer')}
                        </Button>
                      )}
                      <div className="upload-progress">
                        <span style={{ transform: `scaleX(${upload.progress / 100})` }} />
                      </div>
                    </div>
                  )}
                  <form className="composer" onSubmit={send}>
                    <div className="composer-field">
                      <label className="sr-only" htmlFor="message-input">
                        Message {activeRoom?.name || 'this room'}
                      </label>
                      <textarea
                        id="message-input"
                        ref={inputRef}
                        value={draft}
                        onChange={(event) => updateDraft(event.target.value)}
                        onKeyDown={(event) => {
                          if (
                            event.key === 'Enter' &&
                            !event.shiftKey &&
                            !event.nativeEvent.isComposing
                          ) {
                            event.preventDefault();
                            send();
                          }
                          if (event.key === 'Escape') setReply(null);
                        }}
                        rows={2}
                        maxLength={maxChars}
                        placeholder={
                          !canCompose && protectedRoom
                            ? 'Unlock this room to send a message'
                            : isMember
                              ? `Message ${activeRoom?.name || 'the room'}…`
                              : 'Join this room to send a message'
                        }
                        disabled={!canCompose || Boolean(error)}
                        aria-describedby="composer-hint"
                      />
                    </div>
                    <div className="composer-toolbar">
                      <div className="composer-tools">
                        <IconButton
                          icon={Paperclip}
                          label="Attach a file"
                          disabled={!canCompose || Boolean(upload)}
                          onClick={() => fileRef.current?.click()}
                        />
                        <IconButton
                          icon={Smile}
                          label="Insert emoji"
                          aria-expanded={showEmoji}
                          disabled={!canCompose}
                          onClick={() => setShowEmoji((value) => !value)}
                        />
                        <button
                          type="button"
                          className="format-hint"
                          aria-label="Formatting help"
                          onClick={() => setDialog({ type: 'format' })}
                        >
                          <Type size={20} aria-hidden="true" />
                          <span className="format-label">{t('Formatting')}</span>
                        </button>
                        <button
                          type="button"
                          className="gif-button"
                          onClick={() => setDialog({ type: 'media' })}
                          disabled={!canCompose}
                        >
                          GIF
                        </button>
                      </div>
                      <Button
                        type="submit"
                        icon={Send}
                        disabled={!draft.trim() || !canCompose || Boolean(error)}
                        aria-label="Send message"
                      >
                        {t('Send')}
                      </Button>
                    </div>
                    {showEmoji && (
                      <div className="composer-emoji" role="group" aria-label="Insert emoji">
                        {EMOJIS.map((emoji) => (
                          <button
                            type="button"
                            key={emoji}
                            aria-label={`Insert ${emoji}`}
                            onClick={() => {
                              updateDraft((previous) => previous + emoji);
                              setShowEmoji(false);
                              inputRef.current?.focus();
                            }}
                          >
                            {emoji}
                          </button>
                        ))}
                      </div>
                    )}
                  </form>
                  <div className="composer-caption">
                    <span id="composer-hint">
                      Enter to send <span>·</span> Shift + Enter for a new line
                    </span>
                    <button onClick={() => setDialog({ type: 'about' })}>
                      <ShieldCheck size={12} />
                      {t('About privacy')}
                    </button>
                  </div>
                  <input
                    type="file"
                    className="sr-only"
                    ref={fileRef}
                    tabIndex={-1}
                    aria-label="Choose an attachment"
                    onChange={(event) => selectFile(event.target.files[0])}
                  />
                </footer>
              </section>
            )}
          </motion.div>
        </AnimatePresence>
      </main>
      <AnimatePresence mode="wait">
        {dialog?.type === 'tools' && (
          <Dialog
            open
            onClose={closeDialog}
            title={t('Workspace tools')}
            description={t('Keep your rooms portable, accessible and in your control.')}
          >
            <div className="activity-options">
              <Button variant="secondary" onClick={() => setDialog({ type: 'recovery' })}>
                {t('Room passport & devices')}
              </Button>
              <Button variant="secondary" onClick={() => setDialog({ type: 'offlineVault' })}>
                {t('Offline vault')}
              </Button>
              <Button variant="secondary" onClick={() => setDialog({ type: 'transfers' })}>
                {t('Encrypted transfers')}
              </Button>
              <Button variant="secondary" onClick={() => setDialog({ type: 'activity' })}>
                {t('Activity and connection')}
              </Button>
              <Button
                variant="secondary"
                disabled={!isMember}
                onClick={() => setDialog({ type: 'reader' })}
              >
                {t('Accessible reader')}
              </Button>
              <LanguageSelect />
            </div>
          </Dialog>
        )}
        {dialog?.type === 'recovery' && (
          <RecoveryDialog
            userId={user.id}
            onClose={closeDialog}
            onRecovered={async () => {
              await loadRooms();
              await fetchMessages({ initial: true });
            }}
          />
        )}
        {dialog?.type === 'offlineVault' && (
          <OfflineVaultDialog user={user} onClose={closeDialog} />
        )}
        {dialog?.type === 'transfers' && (
          <TransfersDialog
            userId={user.id}
            onClose={closeDialog}
            onCompleted={async () => {
              await loadRooms();
              await fetchMessages();
            }}
          />
        )}
        {dialog?.type === 'activity' && <ActivityDialog userId={user.id} onClose={closeDialog} />}
        {dialog?.type === 'reader' && (
          <ReaderDialog
            messages={messages}
            initialMessageId={dialog.message?.id || dialog.message?.message_id}
            onClose={closeDialog}
          />
        )}
        {dialog?.type === 'journey' && (
          <JourneyDialog message={dialog.message} onClose={closeDialog} />
        )}
        {dialog?.type === 'copyText' && (
          <CopyTextDialog key="copy-text" message={dialog.message} onClose={closeDialog} />
        )}
        {dialog?.type === 'guide' && (
          <WorkspaceGuide
            key="guide"
            userId={user.id}
            room={activeRoom}
            composerRef={inputRef}
            onClose={() => {
              guidedDialog.current = false;
              setGuideFollowup(null);
              setDialog(null);
            }}
            onAction={(action, lesson) => {
              setGuideFollowup(lesson);
              if (['files', 'saved', 'diagnostics', 'decisions'].includes(action)) {
                guidedDialog.current = false;
                navigate(roomLocation(roomId, action));
                setMobileConversation(true);
                setDialog(null);
              } else if (action === 'compose') {
                guidedDialog.current = false;
                navigate(roomLocation(roomId));
                setMobileConversation(true);
                setDialog(null);
              } else {
                guidedDialog.current = true;
                setDialog(
                  ['invite', 'roomKey', 'export'].includes(action)
                    ? { type: action, room: activeRoom }
                    : { type: action },
                );
              }
            }}
          />
        )}
        {dialog?.type === 'scan' && <ScanDialog key="scan" onClose={closeDialog} />}
        {dialog?.type === 'shareApp' && <ShareDialog key="share-app" onClose={closeDialog} />}
        {dialog?.type === 'roomKey' && (
          <RoomKeyDialog
            key="room-key"
            room={dialog.room}
            userId={user.id}
            onClose={closeDialog}
            onUnlocked={async () => {
              await loadRooms();
              await fetchMessages({ initial: true });
              setDialog(null);
              toast('Room unlocked on this device.');
            }}
          />
        )}
        {dialog?.type === 'install' && <InstallDialog key="install" onClose={closeDialog} />}
        {dialog?.type === 'commands' && (
          <CommandMenu
            key="commands"
            rooms={rooms}
            onClose={closeDialog}
            onRoom={(id) => {
              switchRoom(id);
              setDialog(null);
            }}
            onAction={(action) => {
              if (['files', 'saved', 'diagnostics', 'decisions'].includes(action)) {
                navigate(roomLocation(roomId, action));
                setMobileConversation(true);
                setDialog(null);
              } else if (action === 'focus') {
                navigate(roomLocation(roomId));
                setMobileConversation(true);
                setFocusMode(true);
                setDialog(null);
              } else setDialog({ type: action });
            }}
          />
        )}
        {dialog?.type === 'export' && (
          <ExportDialog key="export" room={dialog.room} onClose={closeDialog} toast={toast} />
        )}
        {dialog?.type === 'create' && (
          <CreateRoomDialog
            key="create"
            userId={user.id}
            onClose={closeDialog}
            onCreated={async (room) => {
              await loadRooms();
              switchRoom(room.id);
              setDialog(null);
              toast('Your room is ready.');
            }}
          />
        )}
        {dialog?.type === 'profile' && (
          <ProfileDialog
            key="profile"
            user={user}
            onClose={closeDialog}
            onUpdated={refreshSession}
            onLogout={onLogout}
            toast={toast}
          />
        )}
        {dialog?.type === 'details' && (
          <RoomDetailsDialog
            key="details"
            room={activeRoom || dialog.room}
            user={user}
            onClose={closeDialog}
            onLeave={async () => {
              await loadRooms();
              switchRoom('main');
              setDialog(null);
              toast('You left the room.');
            }}
            onInvite={() => setDialog({ type: 'invite', room: activeRoom })}
          />
        )}
        {dialog?.type === 'invite' && (
          <InviteDialog key="invite" room={dialog.room} onClose={closeDialog} />
        )}
        {dialog?.type === 'joinInvite' && (
          <InviteDialog
            key="join-invite"
            join
            room={{ id: dialog.roomId, invite_code: dialog.inviteCode }}
            onClose={() => {
              setDialog(null);
              navigate(roomLocation(roomId));
            }}
            onJoined={async (room) => {
              await loadRooms();
              switchRoom(room?.id || roomId);
              if (!room?.id || room.id === roomId) {
                setLoading(true);
                setError('');
                try {
                  await fetchMessages({ initial: true });
                } catch (error) {
                  setError(error.message);
                  setLoading(false);
                }
              }
              setDialog(null);
              toast('You joined the room.');
            }}
          />
        )}
        {dialog?.type === 'message' && (
          <MessageDialog
            key="message"
            action={dialog.action}
            message={dialog.message}
            onClose={closeDialog}
            onUpdated={async (updated) => {
              if (updated && typeof updated === 'object')
                setMessages((previous) =>
                  previous.map((message) =>
                    messageId(message) === messageId(updated) ? updated : message,
                  ),
                );
              else await fetchMessages();
              loadRooms();
              setDialog(null);
            }}
            toast={toast}
          />
        )}
        {dialog?.type === 'search' && (
          <SearchDialog
            key="search"
            onClose={closeDialog}
            onSelect={(message) => {
              switchRoom(message.room_id, messageId(message));
              setDialog(null);
            }}
          />
        )}
        {dialog?.type === 'media' && (
          <MediaDialog
            key="media"
            session={
              protectedRoom
                ? { ...session, capabilities: { ...session.capabilities, gif_provider: false } }
                : session
            }
            composerRef={inputRef}
            onClose={closeDialog}
            onInsert={(url) => {
              updateDraft((previous) => `${previous}${previous ? '\n' : ''}![](${url})`);
              setDialog(null);
            }}
          />
        )}
        {dialog?.type === 'about' && <AboutDialog key="about" onClose={closeDialog} />}
        {dialog?.type === 'format' && (
          <Dialog
            key="format"
            open
            onClose={closeDialog}
            title="A little formatting goes a long way"
            description="Use Markdown in your messages."
          >
            <div className="format-examples">
              {[
                ['**bold**', 'Bold emphasis'],
                ['*italic*', 'Italic text'],
                ['`inline code`', 'A small code snippet'],
                ['> quote', 'A quotation'],
                ['- list item', 'A bulleted list'],
                ['[label](https://example.com)', 'A link'],
              ].map(([syntax, help]) => (
                <div key={syntax}>
                  <code>{syntax}</code>
                  <span>{help}</span>
                </div>
              ))}
            </div>
            <p className="field-hint">
              Use three backticks on separate lines for a code block. Raw HTML is never rendered.
            </p>
          </Dialog>
        )}
      </AnimatePresence>
    </div>
  );
}
