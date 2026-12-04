import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, BookOpen, Check, Copy, RotateCcw, LockKeyhole } from 'lucide-react';
import { Translate, useI18n } from './i18n';
import { Button, Dialog, ErrorNotice } from './ui';
import { walkthroughSteps as steps } from './walkthrough';
import './dialog-polish.css';

export function WorkspaceGuide({ userId, room, onClose, onAction, composerRef }) {
  const { t } = useI18n(),
    storageKey = 'noise_explore_v1:' + userId,
    positionKey = 'noise_explore_position_v2:' + userId;
  const [complete, setComplete] = useState(() => {
    try {
      const value = JSON.parse(localStorage.getItem(storageKey) || '[]');
      return Array.isArray(value)
        ? [...new Set(value.filter((id) => steps.some((step) => step.id === id)))]
        : [];
    } catch {
      return [];
    }
  });
  const [active, setActive] = useState(() => {
    try {
      const saved = steps.findIndex((step) => step.id === localStorage.getItem(positionKey));
      if (saved >= 0) return saved;
    } catch {}
    const next = steps.findIndex((step) => !complete.includes(step.id));
    return next < 0 ? 0 : next;
  });
  const heading = useRef(null),
    first = useRef(true),
    focusComposer = useRef(false),
    current = steps[active];
  useEffect(() => {
    try {
      localStorage.setItem(positionKey, current.id);
    } catch {}
    if (first.current) {
      first.current = false;
      return;
    }
    heading.current?.closest('.dialog-body')?.scrollTo({ top: 0, behavior: 'instant' });
    heading.current?.focus({ preventScroll: true });
  }, [active, current.id, positionKey]);
  const save = (next) => {
    setComplete(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {}
  };
  const unavailable =
    (current.needsRoom && !(room?.is_member && room?.encryption_mode === 'browser-aesgcm-v1')) ||
    (current.member && !room?.is_member);
  function open(action = current.action) {
    focusComposer.current = action === 'compose';
    onAction(action, { title: current.title });
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('A little guide to your space')}
      description={t('One small task at a time. We will show you where to click.')}
      className="workspace-guide easy-guide"
      returnFocus={() => (focusComposer.current ? composerRef?.current : null)}
      footer={
        <div className="easy-guide-footer">
          <label className="guide-complete">
            <input
              type="checkbox"
              checked={complete.includes(current.id)}
              onChange={(event) =>
                save(
                  event.target.checked
                    ? [...complete, current.id]
                    : complete.filter((id) => id !== current.id),
                )
              }
            />
            <span>{t('I’ve tried this step')}</span>
          </label>
          <div className="guide-navigation">
            <Button
              variant="secondary"
              disabled={active === 0}
              onClick={() => setActive((index) => index - 1)}
            >
              {t('Previous')}
            </Button>
            <Button
              onClick={() =>
                active === steps.length - 1 ? onClose() : setActive((index) => index + 1)
              }
            >
              {t(active === steps.length - 1 ? 'Finish guide' : 'Next step')}
            </Button>
          </div>
        </div>
      }
    >
      <div className="easy-guide-progress">
        <BookOpen size={20} />
        <div>
          <strong>
            {complete.length} {t('of')} {steps.length} {t('explored')}
          </strong>
          <p>{t('Tick the box only after you have tried the lesson.')}</p>
        </div>
        <button
          className="text-action"
          onClick={() => {
            save([]);
            setActive(0);
          }}
          title={t('Reset only the guide checklist')}
        >
          <RotateCcw size={14} />
          {t('Reset')}
        </button>
      </div>
      <div className="guide-progress-track" aria-hidden="true">
        <span style={{ transform: `scaleX(${complete.length / steps.length})` }} />
      </div>
      <label className="easy-guide-picker">
        {t('Jump to a lesson')}
        <select
          aria-label={t('Choose a lesson')}
          value={current.id}
          onChange={(event) => setActive(steps.findIndex((step) => step.id === event.target.value))}
        >
          {[...new Set(steps.map((step) => step.group))].map((group) => (
            <optgroup label={t(group)} key={group}>
              {steps
                .filter((step) => step.group === group)
                .map((step) => (
                  <option key={step.id} value={step.id}>
                    {String(steps.indexOf(step) + 1).padStart(2, '0')} · {t(step.title)}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
      </label>
      <section className="guide-detail easy-guide-detail" aria-label={t(current.title)}>
        <p className="eyebrow">
          {t('Lesson')} {active + 1} {t('of')} {steps.length} · {t(current.group)}
        </p>
        <h3 ref={heading} tabIndex={-1}>
          {t(current.title)}
        </h3>
        <p className="easy-guide-location">
          <span>{t('Find it here')}</span>
          <strong>{t(current.where)}</strong>
        </p>
        <h4>{t('Do this')}</h4>
        <ol className="easy-guide-clicks">
          {current.clicks.map((line, index) => (
            <li key={index}>
              <span aria-hidden="true">{index + 1}</span>
              <p>{t(line)}</p>
            </li>
          ))}
        </ol>
        <div className="easy-guide-success">
          <Check size={20} />
          <div>
            <h4>{t('You should see')}</h4>
            <p>{t(current.success)}</p>
          </div>
        </div>
        {unavailable ? (
          <div className="guide-prerequisite">
            <LockKeyhole size={18} />
            <p>
              {t(
                'First, open a new encrypted private room. Main Room is public. The button below helps you make a practice room.',
              )}
            </p>
            <Button variant="secondary" onClick={() => open('create')}>
              {t('Create a private room')}
            </Button>
          </div>
        ) : (
          <div className="guide-lesson-actions">
            {current.prepare && (
              <Button variant="secondary" onClick={() => open(current.prepare.action)}>
                {t(current.prepare.label)}
              </Button>
            )}
            <Button icon={ArrowRight} onClick={() => open()}>
              {t(current.label)}
            </Button>
          </div>
        )}
        <p className="easy-guide-return-note">
          {t(
            'When a window opens, close its X to come back here. On a full page, use Back to walkthrough at the top.',
          )}
        </p>
        <details className="easy-guide-help">
          <summary>{t('Need a hand?')}</summary>
          <p>{t(current.help)}</p>
        </details>
      </section>
    </Dialog>
  );
}
export function CopyTextDialog({ message, onClose }) {
  const { t } = useI18n();
  const [error, setError] = useState(''),
    [copied, setCopied] = useState(false);
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('Take this thought with you')}
      description={t('Copy the readable text from this message.')}
      className="copy-message-dialog"
    >
      <label className="field-label" htmlFor="copy-message-content">
        <Translate text="Message text" />
      </label>
      <textarea
        id="copy-message-content"
        value={message.content}
        readOnly
        rows={6}
        onFocus={(event) => event.target.select()}
      />
      {error && <ErrorNotice>{error}</ErrorNotice>}
      <Button
        icon={copied ? Check : Copy}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(message.content);
            setCopied(true);
            setError('');
          } catch {
            setError('Select the text above and use your keyboard’s Copy command.');
          }
        }}
      >
        {copied ? 'Copied' : 'Copy text'}
      </Button>
      <p className="sharing-note">
        <Translate text="A clipboard copy is readable on this device. It is not sent to Noise." />
      </p>
    </Dialog>
  );
}
