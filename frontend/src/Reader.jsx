import React, { useEffect, useRef, useState } from 'react';
import { Dialog, Button } from './ui';
import { useI18n } from './i18n';
export function ReaderDialog({ messages = [], initialMessageId, onClose }) {
  const { t, locale } = useI18n();
  const readable = messages.filter((m) => !m.deleted && !m.locked && m.content);
  const [index, setIndex] = useState(() =>
      Math.max(
        0,
        readable.findIndex((m) => (m.id || m.message_id) === initialMessageId),
      ),
    ),
    [line, setLine] = useState(1.8),
    [word, setWord] = useState(0.08),
    [voices, setVoices] = useState([]),
    [voice, setVoice] = useState(''),
    [speaking, setSpeaking] = useState(false);
  const content = useRef();
  const current = readable[Math.min(index, Math.max(0, readable.length - 1))];
  const stop = () => {
    window.speechSynthesis?.cancel();
    setSpeaking(false);
  };
  useEffect(() => {
    const synth = window.speechSynthesis;
    if (!synth) return;
    const load = () => setVoices(synth.getVoices().filter((v) => v.localService === true));
    load();
    synth.addEventListener('voiceschanged', load);
    return () => {
      synth.cancel();
      synth.removeEventListener('voiceschanged', load);
    };
  }, []);
  useEffect(() => {
    stop();
  }, [index]);
  function move(amount) {
    setIndex((i) => Math.max(0, Math.min(readable.length - 1, i + amount)));
    content.current?.focus();
  }
  function speak() {
    stop();
    const local =
      voices.find((v) => v.voiceURI === voice) ||
      voices.find((v) => v.lang.startsWith(locale)) ||
      voices[0];
    if (!local?.localService || !current) return;
    const utterance = new SpeechSynthesisUtterance(current.content);
    utterance.voice = local;
    utterance.lang = local.lang;
    utterance.onend = utterance.onerror = () => setSpeaking(false);
    setSpeaking(true);
    window.speechSynthesis.speak(utterance);
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('Accessible reader')}
      description={t(
        'Use previous and next to read loaded messages. Read aloud uses only a local device voice.',
      )}
    >
      <div className="reader-controls">
        <Button disabled={index <= 0} onClick={() => move(-1)}>
          {t('Previous message')}
        </Button>
        <span role="status">
          {readable.length ? index + 1 : 0} / {readable.length}
        </span>
        <Button disabled={index >= readable.length - 1} onClick={() => move(1)}>
          {t('Next message')}
        </Button>
      </div>
      <label className="field">
        {t('Line spacing')}
        <input
          type="range"
          min="1.4"
          max="2.8"
          step="0.1"
          value={line}
          onChange={(e) => setLine(Number(e.target.value))}
        />
      </label>
      <label className="field">
        {t('Word spacing')}
        <input
          type="range"
          min="0"
          max="0.5"
          step="0.02"
          value={word}
          onChange={(e) => setWord(Number(e.target.value))}
        />
      </label>
      <article
        ref={content}
        tabIndex={0}
        aria-label={t('Message')}
        dir="auto"
        className="reader-message"
        style={{
          lineHeight: line,
          wordSpacing: `${word}em`,
          whiteSpace: 'pre-wrap',
          padding: '24px 0',
          fontSize: '1.2rem',
          overflowWrap: 'anywhere',
        }}
        onKeyDown={(e) => {
          if (e.altKey || e.ctrlKey || e.metaKey) return;
          if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
            e.preventDefault();
            move(1);
          }
          if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
            e.preventDefault();
            move(-1);
          }
        }}
      >
        {current?.content || t('No readable messages loaded')}
      </article>
      <label className="field">
        {t('Local voice')}
        <select
          value={voice}
          onChange={(e) => {
            stop();
            setVoice(e.target.value);
          }}
        >
          <option value="">{t('Automatic local voice')}</option>
          {voices.map((v) => (
            <option key={v.voiceURI} value={v.voiceURI}>
              {v.name} ({v.lang})
            </option>
          ))}
        </select>
      </label>
      <Button disabled={!voices.length || !current} onClick={speaking ? stop : speak}>
        {t(speaking ? 'Stop reading' : 'Read aloud')}
      </Button>
      {!voices.length && (
        <p>{t('No local voice is available. You can still read every message here.')}</p>
      )}
    </Dialog>
  );
}
