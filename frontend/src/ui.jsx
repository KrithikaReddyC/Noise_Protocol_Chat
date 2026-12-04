'use client';

import React, { useContext, useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence, useReducedMotion, useIsPresent } from 'motion/react';
import { Preferences } from './preferences';
import { useI18n } from './i18n';
import {
  motionTokens,
  springs,
  useSafeMotion,
  useMotionPreferences,
  buttonHover,
  buttonPress,
} from './motion';
import * as RadixDialog from '@radix-ui/react-dialog';
import { X, LoaderCircle, Check, AlertCircle, Hash, LockKeyhole, AudioLines } from 'lucide-react';

export function Brand({ small = false, inverse = false }) {
  return (
    <a className={`brand ${inverse ? 'inverse' : ''}`} href="/" aria-label="Noise home">
      <span className="brand-symbol">
        <AudioLines size={small ? 22 : 27} strokeWidth={2.2} />
      </span>
      {!small && (
        <span>
          noise<span className="brand-period">.</span>
        </span>
      )}
    </a>
  );
}
export function Avatar({ name, color, small = false, room = false, privateRoom = false }) {
  const safeColor = /^#[a-f\d]{6}$/i.test(color || '') ? color : undefined;
  return (
    <span
      className={`avatar ${small ? 'small' : ''} ${room ? 'room-avatar' : ''}`}
      style={safeColor ? { '--avatar-color': safeColor } : undefined}
      aria-hidden="true"
    >
      {room ? (
        privateRoom ? (
          <LockKeyhole size={18} />
        ) : (
          <Hash size={20} />
        )
      ) : (
        (name || '?').slice(0, 2).toUpperCase()
      )}
    </span>
  );
}
export function Button({
  children,
  icon: Icon,
  loading,
  variant = 'primary',
  className = '',
  ...props
}) {
  const { t } = useI18n();
  const prefs = useContext(Preferences);
  const { reduced: systemReduced } = useMotionPreferences();
  const osReduced = useReducedMotion() || systemReduced;
  const canMove = !osReduced && !prefs?.reduceMotion && !loading && !props.disabled;
  return (
    <motion.button
      type="button"
      whileHover={canMove ? buttonHover : undefined}
      whileTap={canMove ? buttonPress : undefined}
      transition={springs.snappy}
      className={`button ${variant} ${className}`}
      {...props}
      disabled={loading || props.disabled}
      aria-busy={loading || undefined}
    >
      {loading ? <LoaderCircle size={17} className="spin" /> : Icon ? <Icon size={17} /> : null}
      {typeof children === 'string' ? t(children) : children}
    </motion.button>
  );
}
export function IconButton({ icon: Icon, label, className = '', ...props }) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      className={`icon-button ${className}`}
      title={t(label)}
      aria-label={t(label)}
      {...props}
    >
      <Icon size={19} />
    </button>
  );
}
export function Field({ label, id, error, hint, children, required }) {
  const { t } = useI18n();
  return (
    <div className={`field ${error ? 'invalid' : ''}`}>
      <label htmlFor={id}>
        {t(label)}
        {required ? <span className="required"> *</span> : null}
      </label>
      {children}
      {error ? (
        <p id={id + '-error'} className="field-error" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p id={id + '-hint'} className="field-hint">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
export function ErrorNotice({ children, onRetry }) {
  return (
    <div className="error-notice" role="alert">
      <AlertCircle size={18} />
      <div>
        {children}
        {onRetry && (
          <button type="button" className="text-button" onClick={onRetry}>
            Try again
          </button>
        )}
      </div>
    </div>
  );
}
export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  className = '',
  footer,
  returnFocus,
}) {
  const { t } = useI18n();
  const safeMotion = useSafeMotion();
  const isPresent = useIsPresent();
  const opener = useRef(document.activeElement);
  const restoreFocus = () =>
    requestAnimationFrame(() => {
      const target =
        (typeof returnFocus === 'function' ? returnFocus() : returnFocus) || opener.current;
      if (target?.isConnected) target.focus({ preventScroll: true });
    });
  useEffect(
    () => () => {
      restoreFocus();
    },
    [],
  );
  return (
    <RadixDialog.Root
      open={open}
      onOpenChange={(value) => {
        if (!value) onClose();
      }}
    >
      {open && (
        <RadixDialog.Portal key="dialog-portal" forceMount>
          <RadixDialog.Overlay asChild>
            <motion.div
              className="dialog-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: motionTokens.duration.fast }}
            />
          </RadixDialog.Overlay>
          <RadixDialog.Content
            asChild
            onEscapeKeyDown={(event) => event.stopPropagation()}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              restoreFocus();
            }}
            onOpenAutoFocus={(event) => {
              const active = document.activeElement;
              if (active?.getAttribute('data-no-autofocus')) event.preventDefault();
            }}
          >
            <motion.section
              data-presence={isPresent ? 'present' : 'exiting'}
              className={`dialog ${className}`}
              {...safeMotion}
            >
              <header className="dialog-header">
                <div>
                  <RadixDialog.Title>{t(title)}</RadixDialog.Title>
                  <RadixDialog.Description>{t(description) || ' '}</RadixDialog.Description>
                </div>
                <IconButton icon={X} label="Close dialog" onClick={onClose} />
              </header>
              <div className="dialog-body">{children}</div>
              {footer && <footer className="dialog-footer">{footer}</footer>}
            </motion.section>
          </RadixDialog.Content>
        </RadixDialog.Portal>
      )}
    </RadixDialog.Root>
  );
}
export function EmptyState({ icon: Icon = Hash, title, children, action }) {
  return (
    <div className="empty-state">
      <span className="empty-icon">
        <Icon size={25} />
      </span>
      <h2>{title}</h2>
      <p>{children}</p>
      {action}
    </div>
  );
}
export function Toasts({ items, dismiss }) {
  const safeMotion = useSafeMotion();
  return (
    <div className="toasts" aria-live="polite" aria-atomic="false">
      <AnimatePresence>
        {items.map((item) => (
          <motion.div
            key={item.id}
            className={`toast ${item.error ? 'error' : ''}`}
            role="status"
            {...safeMotion}
          >
            <span>{item.error ? <AlertCircle size={18} /> : <Check size={18} />}</span>
            <p>{item.message}</p>
            <IconButton icon={X} label="Dismiss notification" onClick={() => dismiss(item.id)} />
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
export function useMedia(query) {
  const [matches, setMatches] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const media = matchMedia(query);
    const change = () => setMatches(media.matches);
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, [query]);
  return matches;
}
export function timeLabel(value) {
  return new Date(value).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}
export function dateLabel(value) {
  const date = new Date(value);
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return 'Today';
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString([], {
    month: 'long',
    day: 'numeric',
    year: today.getFullYear() !== date.getFullYear() ? 'numeric' : undefined,
  });
}
export function fileSize(bytes) {
  return bytes < 1024
    ? bytes + ' B'
    : bytes < 1024 * 1024
      ? (bytes / 1024).toFixed(1) + ' KB'
      : (bytes / 1024 / 1024).toFixed(1) + ' MB';
}
