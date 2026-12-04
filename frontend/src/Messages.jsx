'use client';

import React, { memo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import * as Dropdown from '@radix-ui/react-dropdown-menu';
import { motion } from 'motion/react';
import { useSafeMotion, motionTokens } from './motion';
import {
  MoreHorizontal,
  Reply,
  Pencil,
  Trash2,
  SmilePlus,
  Info,
  History,
  Download,
  FileText,
  Image as ImageIcon,
  Copy,
  Check,
  Clock3,
  AlertCircle,
  RefreshCw,
  ExternalLink,
  ShieldCheck,
  CornerUpLeft,
  Bookmark,
  BookmarkCheck,
  Link2,
} from 'lucide-react';
import { Avatar, IconButton, fileSize, timeLabel } from './ui';
import { downloadAttachment } from './api';
import { useI18n } from './i18n';

export const EMOJIS = ['👍', '❤️', '😂', '😮', '🙏', '🔥', '👏', '🎉'];
export function messageId(message) {
  return message.id || message.message_id;
}
function CodeBlock({ children }) {
  const [copied, setCopied] = useState(false);
  const content = React.Children.toArray(children)
    .map((child) => (typeof child === 'string' ? child : child?.props?.children || ''))
    .join('');
  return (
    <div className="code-block">
      <button
        type="button"
        className="code-copy"
        aria-label="Copy code"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(content);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          } catch {
            setCopied(false);
          }
        }}
      >
        {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Copied' : 'Copy'}
      </button>
      <pre>{children}</pre>
    </div>
  );
}
function ExternalMedia({ src, alt }) {
  const [show, setShow] = useState(false);
  let host;
  try {
    const parsed = new URL(src);
    if (parsed.protocol !== 'https:') return <span>{alt || 'Image'} (HTTPS link required)</span>;
    host = parsed.hostname;
  } catch {
    return <span>{alt || 'Image unavailable'}</span>;
  }
  return show ? (
    <img
      src={src}
      alt={alt || 'Shared external image'}
      loading="lazy"
      className="external-image"
      onError={(event) => {
        event.currentTarget.alt = 'This image could not be loaded';
      }}
    />
  ) : (
    <button className="external-media" onClick={() => setShow(true)}>
      <ImageIcon size={18} />
      <span>
        Show shared image<small>Loads content from {host}</small>
      </span>
      <ExternalLink size={14} />
    </button>
  );
}
export function Markdown({ content }) {
  return (
    <div className="markdown" dir="auto">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        skipHtml
        components={{
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noopener noreferrer nofollow">
              {children}
            </a>
          ),
          img: ({ src, alt }) => <ExternalMedia src={src} alt={alt} />,
          pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
          table: ({ children }) => (
            <div className="markdown-table" tabIndex={0} role="region" aria-label="Message table">
              <table>{children}</table>
            </div>
          ),
        }}
      >
        {content || ''}
      </ReactMarkdown>
    </div>
  );
}
export function FileAttachment({ file, compact = false }) {
  const [imageFailed, setImageFailed] = useState(false);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const download = async (event) => {
    if (!file.encrypted) return;
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await downloadAttachment(file);
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  };
  const valid = file?.url && /^\/(api\/)?files\//.test(file.url);
  if (!valid) return <span className="muted">Attachment unavailable</span>;
  const image = file.mime_type?.startsWith('image/') && !imageFailed;
  return (
    <div className={'attachment ' + (compact ? 'compact' : '')}>
      {image && !compact && !file.encrypted && (
        <a href={file.url} target="_blank" rel="noopener">
          <img
            src={file.url + '?inline=1'}
            alt={file.filename}
            loading="lazy"
            onError={() => setImageFailed(true)}
          />
        </a>
      )}
      <a
        className="file-download"
        href={file.url}
        download
        onClick={download}
        aria-disabled={busy || file.locked}
        aria-label={`Download ${file.filename}`}
      >
        <span className="file-icon">
          {image ? <ImageIcon size={21} /> : <FileText size={21} />}
        </span>
        <span className="file-description">
          <strong>{file.filename}</strong>
          <small>
            {fileSize(file.size)} ·{' '}
            {busy ? 'Decrypting…' : file.encrypted ? 'Decrypt & download' : 'Download'}
          </small>
        </span>
        <Download size={17} />
      </a>
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
const Bubble = memo(function Bubble({ message, user, onAction, onReaction, onRetry, onDismiss }) {
  const { t } = useI18n();
  const safeMotion = useSafeMotion(motionTokens.distance.xs);
  const selectedAction = useRef(null);
  const menuRef = useRef(null);
  const [reactionMenu, setReactionMenu] = useState(false);
  const focusFirstItem = () =>
    requestAnimationFrame(() => menuRef.current?.querySelector('[role=menuitem]')?.focus());
  const id = messageId(message);
  const own = String(message.sender_id) === String(user.id);
  const parent = message.parent;
  const pending = message.delivery === 'sending';
  const failed = message.delivery === 'failed';
  const deleted = Boolean(message.deleted);
  const display = message.display_name || message.sender || user.display_name || user.username;
  const reactions = message.reactions || {};
  const menuItems = [
    {
      action: 'decision',
      icon: Check,
      label: 'Create decision',
      show: !deleted && !message.locked && !pending && !failed,
    },
    { action: 'journey', icon: History, label: 'Message journey', show: !pending && !failed },
    {
      action: 'reader',
      icon: FileText,
      label: 'Accessible reader',
      show: !deleted && !message.locked,
    },
    { action: 'reply', icon: Reply, label: 'Reply', show: !deleted && !message.locked },
    { action: 'react', icon: SmilePlus, label: 'Add reaction', show: !deleted && !message.locked },
    {
      action: 'save',
      icon: message.is_saved ? BookmarkCheck : Bookmark,
      label: message.is_saved ? 'Remove from saved' : 'Save message',
      show: !deleted,
    },
    {
      action: 'copyText',
      icon: Copy,
      label: 'Copy message text',
      show: !deleted && !message.locked && !message.file_info,
    },
    { action: 'copyLink', icon: Link2, label: 'Copy message link', show: !deleted },
    {
      action: 'edit',
      icon: Pencil,
      label: 'Edit message',
      show: own && !deleted && !message.file_info && !message.locked,
    },
    { action: 'history', icon: History, label: 'Edit history', show: own && message.edited },
    { action: 'info', icon: Info, label: 'Message details', show: true },
    {
      action: 'delete',
      icon: Trash2,
      label: 'Delete message',
      show: own && !deleted,
      danger: true,
    },
  ];
  return (
    <motion.article
      id={'message-' + id}
      className={`message-row ${own ? 'own' : ''} ${failed ? 'failed' : ''}`}
      {...safeMotion}
      aria-label={`${own ? 'You' : display}, ${timeLabel(message.timestamp)}`}
    >
      {!own && <Avatar name={display} color={message.avatar_color} small />}
      <div className="message-column">
        <div className="message-meta">
          <strong>{own ? 'You' : display}</strong>
          <time dateTime={message.timestamp}>{timeLabel(message.timestamp)}</time>
          {message.edited && !deleted && <span>edited</span>}
          {message.is_saved && !deleted && <BookmarkCheck size={13} aria-label="Saved message" />}
        </div>
        <div className={`message-bubble ${deleted ? 'deleted' : ''}`}>
          {message.parent_id && (
            <button className="reply-quote" onClick={() => onAction('parent', message)}>
              <CornerUpLeft size={15} />
              <span>
                <strong>{parent?.display_name || parent?.sender || 'Earlier message'}</strong>
                <span>
                  {parent?.deleted
                    ? 'Message deleted'
                    : parent?.content?.slice(0, 120) || 'View the original message'}
                </span>
              </span>
            </button>
          )}
          {deleted ? (
            <p className="deleted-message">
              <Trash2 size={15} />
              This message was deleted.
            </p>
          ) : (
            <>
              {message.file_info ? (
                <FileAttachment file={message.file_info} />
              ) : (
                <Markdown content={message.content} />
              )}
            </>
          )}
        </div>
        {!deleted && Object.keys(reactions).length > 0 && (
          <div className="reactions" aria-label="Reactions">
            {Object.entries(reactions)
              .filter(([, people]) => people.length)
              .map(([emoji, people]) => (
                <button
                  key={emoji}
                  className={people.includes(user.username) ? 'reacted' : ''}
                  aria-label={`${emoji} ${people.length} reactions${people.includes(user.username) ? ', remove your reaction' : ', add reaction'}`}
                  title={people.join(', ')}
                  onClick={() =>
                    onReaction(message, emoji, people.includes(user.username) ? 'remove' : 'add')
                  }
                >
                  <span>{emoji}</span>
                  {people.length}
                </button>
              ))}
          </div>
        )}
        {pending && (
          <span className="delivery">
            <Clock3 size={12} />
            Sending…
          </span>
        )}
        {failed && (
          <div className="delivery-error" role="alert">
            <span>
              <AlertCircle size={13} />
              {message.error || 'Not sent'}
            </span>
            <button onClick={() => onRetry(message)}>
              <RefreshCw size={13} />
              Retry
            </button>
            <button onClick={() => onDismiss(message)}>Dismiss</button>
          </div>
        )}
        {own && !pending && !failed && !deleted && (
          <span className="delivery">
            <Check size={12} />
            Sent
          </span>
        )}
      </div>
      {!pending && !failed && (
        <div className="message-tools">
          <Dropdown.Root
            onOpenChange={(open) => {
              if (open) {
                setReactionMenu(false);
                selectedAction.current = null;
              }
            }}
          >
            <Dropdown.Trigger asChild>
              <IconButton icon={MoreHorizontal} label="Message actions" />
            </Dropdown.Trigger>
            <Dropdown.Portal>
              <Dropdown.Content
                ref={menuRef}
                onEscapeKeyDown={(event) => event.stopPropagation()}
                className={`dropdown-menu ${reactionMenu ? 'reaction-options' : ''}`}
                aria-label={reactionMenu ? 'Choose a reaction' : 'Message actions'}
                sideOffset={5}
                align={own ? 'end' : 'start'}
                onCloseAutoFocus={(event) => {
                  const action = selectedAction.current;
                  selectedAction.current = null;
                  if (action === 'reply') {
                    event.preventDefault();
                    onAction('focusReply', message);
                  } else if (action && !['save', 'copyLink', 'copyText'].includes(action))
                    event.preventDefault();
                }}
              >
                {reactionMenu ? (
                  <>
                    <Dropdown.Item
                      className="dropdown-item reaction-back"
                      onSelect={(event) => {
                        event.preventDefault();
                        setReactionMenu(false);
                        focusFirstItem();
                      }}
                    >
                      <CornerUpLeft size={16} />
                      Back to message actions
                    </Dropdown.Item>
                    {EMOJIS.map((emoji) => (
                      <Dropdown.Item
                        className="emoji-choice"
                        key={emoji}
                        aria-label={`React ${emoji}`}
                        onSelect={() => onReaction(message, emoji, 'add')}
                      >
                        {emoji}
                      </Dropdown.Item>
                    ))}
                  </>
                ) : (
                  menuItems
                    .filter((item) => item.show)
                    .map(({ action, icon: Icon, label, danger }) => (
                      <Dropdown.Item
                        key={action}
                        className={`dropdown-item ${danger ? 'danger' : ''}`}
                        onSelect={(event) => {
                          if (action === 'react') {
                            event.preventDefault();
                            setReactionMenu(true);
                            focusFirstItem();
                          } else {
                            selectedAction.current = action;
                            onAction(action, message);
                          }
                        }}
                      >
                        <Icon size={16} />
                        {t(label)}
                      </Dropdown.Item>
                    ))
                )}
              </Dropdown.Content>
            </Dropdown.Portal>
          </Dropdown.Root>
        </div>
      )}
    </motion.article>
  );
});
export default Bubble;
