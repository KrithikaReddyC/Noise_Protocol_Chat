import React, { useEffect, useId, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bookmark,
  BookmarkCheck,
  CheckCheck,
  Download,
  FileText,
  Hash,
  KeyRound,
  LockKeyhole,
  RotateCcw,
  Send,
  ShieldCheck,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { Button, ErrorNotice, IconButton } from './ui';
import { saveBlob } from './api';
import { useSafeMotion } from './motion';
import './experience.css';

const initialMessages = [
  {
    id: 'maya',
    author: 'Maya',
    content: 'The prototype is ready. What should we show first?',
    own: false,
  },
  {
    id: 'theo',
    author: 'Theo',
    content: 'Let’s show the idea, the conversation, and what stays private.',
    own: true,
  },
];
const previewNotes =
  '# Our next good conversation\n\n- Keep the question in context.\n- Save the useful parts.\n- Share the work, not the noise.\n\nThis is a sample file from the local landing-page sandbox.\n';
const previewTabs = [
  ['chat', 'Conversation'],
  ['saved', 'Saved'],
  ['files', 'Files'],
];
export function InteractiveWorkspace() {
  const [tab, setTab] = useState('chat'),
    [messages, setMessages] = useState(initialMessages),
    [saved, setSaved] = useState(['maya']),
    [draft, setDraft] = useState(''),
    [status, setStatus] = useState('');
  const base = useId(),
    input = useRef(null),
    safe = useSafeMotion(5);
  useEffect(() => {
    setSaved((previous) => previous.filter((id) => messages.some((message) => message.id === id)));
  }, [messages]);
  const toggleSave = (id) => {
    setSaved((previous) =>
      previous.includes(id) ? previous.filter((item) => item !== id) : [...previous, id],
    );
    setStatus(
      saved.includes(id)
        ? 'Removed from the sandbox collection.'
        : 'Saved in the sandbox. Open the Saved tab to find it.',
    );
  };
  const changeTab = (value) => {
    setTab(value);
    setStatus('');
  };
  const send = (event) => {
    event.preventDefault();
    if (!draft.trim()) return;
    const id = crypto.randomUUID();
    setMessages((previous) => [
      ...previous.slice(-5),
      { id, author: 'You', content: draft.trim(), own: true },
    ]);
    setDraft('');
    setStatus('Added locally. The sandbox keeps the latest six thoughts; nothing is sent.');
    input.current?.focus();
  };
  const reset = () => {
    setMessages(initialMessages);
    setSaved(['maya']);
    setDraft('');
    setTab('chat');
    setStatus('Sandbox reset.');
  };
  const shown = tab === 'saved' ? messages.filter((item) => saved.includes(item.id)) : messages;
  return (
    <div
      className="product-preview desk-preview hands-on-preview"
      aria-label="Interactive local workspace sandbox"
    >
      <div className="sandbox-topline">
        <span className="sandbox-live-mark" aria-hidden="true" />
        <strong>Make yourself at home.</strong>
        <span>Local sandbox</span>
        <IconButton icon={RotateCcw} label="Reset workspace sandbox" onClick={reset} />
      </div>
      <div className="sandbox-room">
        <span className="sandbox-room-icon">
          <Hash size={21} />
        </span>
        <div>
          <strong>Creative studio</strong>
          <small>Try the feeling. No account needed.</small>
        </div>
        <span className="sandbox-scope">Nothing is sent</span>
      </div>
      <div className="sandbox-tabs" role="tablist" aria-label="Workspace sandbox views">
        {previewTabs.map(([id, label], index) => (
          <button
            key={id}
            id={base + '-tab-' + id}
            role="tab"
            aria-selected={tab === id}
            aria-controls={base + '-panel-' + id}
            tabIndex={tab === id ? 0 : -1}
            onClick={() => changeTab(id)}
            onKeyDown={(event) => {
              let next;
              if (event.key === 'ArrowRight') next = (index + 1) % previewTabs.length;
              if (event.key === 'ArrowLeft')
                next = (index + previewTabs.length - 1) % previewTabs.length;
              if (event.key === 'Home') next = 0;
              if (event.key === 'End') next = previewTabs.length - 1;
              if (next !== undefined) {
                event.preventDefault();
                changeTab(previewTabs[next][0]);
                document.getElementById(base + '-tab-' + previewTabs[next][0])?.focus();
              }
            }}
          >
            {id === 'saved' ? (
              <Bookmark size={15} />
            ) : id === 'files' ? (
              <FileText size={15} />
            ) : (
              <Hash size={15} />
            )}
            {label}
            {id === 'saved' && (
              <span>{messages.filter((message) => saved.includes(message.id)).length}</span>
            )}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id={base + '-panel-' + tab}
        aria-labelledby={base + '-tab-' + tab}
        className="sandbox-panel"
        tabIndex={0}
      >
        {tab === 'files' ? (
          <motion.div className="sandbox-file-panel" key="files" {...safe}>
            <span className="sandbox-file-art">
              <FileText size={38} />
            </span>
            <h3>A little context goes a long way.</h3>
            <p>Shared files stay close to the conversation. Try downloading this sample.</p>
            <Button
              icon={Download}
              variant="secondary"
              onClick={() => {
                saveBlob(
                  new Blob([previewNotes], { type: 'text/markdown' }),
                  'noise-sample-notes.md',
                );
                setStatus('Sample notes downloaded.');
              }}
            >
              Download sample notes
            </Button>
            <small>Sample Markdown · generated on this device</small>
          </motion.div>
        ) : (
          <div className="sandbox-thread">
            {!shown.length ? (
              <div className="sandbox-empty">
                <Bookmark size={28} />
                <h3>Keep a useful thought.</h3>
                <p>Save a message in Conversation, then find it here.</p>
                <Button variant="secondary" onClick={() => changeTab('chat')}>
                  Back to conversation
                </Button>
              </div>
            ) : (
              <AnimatePresence initial={false}>
                {shown.map((message) => (
                  <motion.article
                    key={message.id}
                    className={'sandbox-message ' + (message.own ? 'own' : '')}
                    {...safe}
                  >
                    <span className="sandbox-author">
                      {message.author}
                      {message.own && <CheckCheck size={13} aria-label="Local preview message" />}
                    </span>
                    <div className="sandbox-bubble">
                      <p>{message.content}</p>
                      <button
                        onClick={() => toggleSave(message.id)}
                        aria-label={`${saved.includes(message.id) ? 'Unsave' : 'Save'} preview message from ${message.author}`}
                        aria-pressed={saved.includes(message.id)}
                      >
                        {saved.includes(message.id) ? (
                          <BookmarkCheck size={16} />
                        ) : (
                          <Bookmark size={16} />
                        )}
                      </button>
                    </div>
                  </motion.article>
                ))}
              </AnimatePresence>
            )}
          </div>
        )}
      </div>
      {tab === 'chat' && (
        <form className="sandbox-composer" onSubmit={send}>
          <label className="sr-only" htmlFor={base + '-draft'}>
            Try a sandbox message
          </label>
          <input
            ref={input}
            id={base + '-draft'}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            maxLength={180}
            placeholder="Leave a thought here…"
            autoComplete="off"
          />
          <Button
            icon={Send}
            type="submit"
            disabled={!draft.trim()}
            aria-label="Send sandbox message"
          >
            Send
          </Button>
        </form>
      )}
      <p className="sandbox-status" role="status">
        {status ||
          'Try sending a thought, saving it, or opening a sample file. Resets when you leave.'}
      </p>
    </div>
  );
}

const encoder = new TextEncoder(),
  decoder = new TextDecoder();
const aad = encoder.encode('noise-local-encryption-demo-v1');
function hex(bytes) {
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}
export function EncryptionExperience() {
  const [message, setMessage] = useState('Meet me where the ideas begin.'),
    [packet, setPacket] = useState(null),
    [opened, setOpened] = useState(''),
    [altered, setAltered] = useState(false),
    [rejected, setRejected] = useState(false),
    [busy, setBusy] = useState(''),
    [error, setError] = useState('');
  const sequence = useRef(0),
    key = useRef(null),
    base = useId(),
    safe = useSafeMotion(5);
  useEffect(
    () => () => {
      sequence.current++;
      key.current = null;
    },
    [],
  );
  const reset = () => {
    sequence.current++;
    key.current = null;
    setPacket(null);
    setOpened('');
    setAltered(false);
    setRejected(false);
    setBusy('');
    setError('');
  };
  const seal = async (event) => {
    event.preventDefault();
    if (!message.trim() || busy) return;
    const token = ++sequence.current;
    setBusy('seal');
    setError('');
    setOpened('');
    setRejected(false);
    try {
      if (!window.isSecureContext || !crypto.subtle)
        throw new Error(
          'This demo needs HTTPS or localhost and a browser with Web Crypto support.',
        );
      const secret = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
        'encrypt',
        'decrypt',
      ]);
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const bytes = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv, additionalData: aad, tagLength: 128 },
        secret,
        encoder.encode(message.trim()),
      );
      if (token !== sequence.current) return;
      key.current = secret;
      setPacket({ iv, bytes: new Uint8Array(bytes) });
      setAltered(false);
    } catch (error) {
      if (token === sequence.current)
        setError(error.message || 'Encryption is unavailable. Try another supported browser.');
    } finally {
      if (token === sequence.current) setBusy('');
    }
  };
  const open = async () => {
    if (!packet || busy) return;
    const token = ++sequence.current;
    setBusy('open');
    setError('');
    setOpened('');
    setRejected(false);
    try {
      const bytes = packet.bytes.slice();
      if (altered) bytes[0] ^= 1;
      const clear = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: packet.iv, additionalData: aad, tagLength: 128 },
        key.current,
        bytes,
      );
      if (token === sequence.current) setOpened(decoder.decode(clear));
    } catch {
      if (token === sequence.current) {
        if (altered) setRejected(true);
        else setError('The packet could not be verified. Reset the demo and try again.');
      }
    } finally {
      if (token === sequence.current) setBusy('');
    }
  };
  return (
    <div
      className="encryption-experience"
      id="try-encryption"
      aria-label="Local browser encryption demonstration"
    >
      <div className="experience-caption">
        <span>
          <Sparkles size={15} />A small experiment in trust
        </span>
        <span>Real encryption. Entirely local.</span>
      </div>
      <div className="encryption-demo-grid">
        <form onSubmit={seal} className="encrypt-write">
          <span className="experiment-step">01 / YOUR WORDS</span>
          <label htmlFor={base + '-message'}>Something worth keeping private.</label>
          <textarea
            id={base + '-message'}
            value={message}
            onChange={(event) => {
              reset();
              setMessage(event.target.value);
            }}
            maxLength={280}
            rows={3}
            aria-describedby={base + '-privacy'}
          />
          <Button
            type="submit"
            loading={busy === 'seal'}
            disabled={!message.trim() || Boolean(busy)}
            icon={LockKeyhole}
          >
            {packet ? 'Seal a fresh packet' : 'Encrypt this message'}
          </Button>
          <small id={base + '-privacy'}>
            Your text and demo key stay in this tab. Nothing is sent or saved.
          </small>
        </form>
        <div className="encrypt-packet">
          <span className="experiment-step">02 / SEALED CONTENT</span>
          <div className="cipher-heading">
            <LockKeyhole size={19} />
            <strong>{packet ? 'Words become ciphertext.' : 'A different shape of private.'}</strong>
          </div>
          <div className="cipher-window" aria-label="Encrypted demo packet">
            <AnimatePresence mode="wait" initial={false}>
              <motion.code key={packet ? hex(packet.iv) : 'empty'} {...safe}>
                {packet
                  ? hex(
                      altered
                        ? Uint8Array.from(packet.bytes, (byte, index) =>
                            index === 0 ? byte ^ 1 : byte,
                          )
                        : packet.bytes,
                    )
                  : 'Your encrypted packet will appear here.'}
              </motion.code>
            </AnimatePresence>
          </div>
          <div className="cipher-controls">
            <label>
              <input
                type="checkbox"
                checked={altered}
                disabled={!packet || Boolean(busy)}
                onChange={(event) => {
                  setAltered(event.target.checked);
                  setOpened('');
                  setRejected(false);
                }}
              />
              <span>Alter one byte</span>
            </label>
            <Button
              variant="secondary"
              icon={KeyRound}
              onClick={open}
              disabled={!packet || Boolean(busy)}
              loading={busy === 'open'}
            >
              Try to decrypt
            </Button>
          </div>
          <small>
            {packet
              ? `${packet.bytes.length} encrypted bytes · AES-256-GCM`
              : 'Use the controls to see how tampering is detected.'}
          </small>
        </div>
      </div>
      <div
        className={'encryption-outcome ' + (rejected ? 'rejected' : opened ? 'verified' : '')}
        role="status"
        aria-live="polite"
      >
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={rejected ? 'rejected' : opened ? 'opened' : 'waiting'} {...safe}>
            {rejected ? (
              <>
                <ShieldAlert size={25} />
                <div>
                  <strong>Changed packet. Access refused.</strong>
                  <p>
                    Authentication failed. The altered content was not opened. Uncheck “Alter one
                    byte” to try the original.
                  </p>
                </div>
              </>
            ) : opened ? (
              <>
                <ShieldCheck size={25} />
                <div>
                  <strong>Verified. Back to your words.</strong>
                  <p>{opened}</p>
                </div>
              </>
            ) : (
              <>
                <KeyRound size={25} />
                <div>
                  <strong>Try it. Then try to break it.</strong>
                  <p>Encrypt your thought, open it, then alter a byte and try again.</p>
                </div>
              </>
            )}
          </motion.div>
        </AnimatePresence>
        <IconButton icon={RotateCcw} label="Reset encryption experiment" onClick={reset} />
      </div>
      {error && <ErrorNotice>{error}</ErrorNotice>}
      <p className="experiment-scope">
        A local demonstration of AES-GCM, the browser encryption used by new private rooms. Real
        rooms also bind messages to their room and sender. This demo does not send through the Noise
        relay or verify another person’s identity.
      </p>
    </div>
  );
}
