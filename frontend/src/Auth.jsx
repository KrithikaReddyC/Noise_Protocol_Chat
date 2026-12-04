import { Translate, useI18n } from './i18n';
('use client');

import React, { useEffect, useId, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { ArrowLeft, ArrowRight, Eye, EyeOff, Link2, MessageSquare, Server } from 'lucide-react';
import { api } from './api.js';
import { Brand, Button, ErrorNotice, Field } from './ui.jsx';
import { useSafeMotion } from './motion';

const USERNAME = /^[A-Za-z0-9_.-]{3,32}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const errorText = (value) =>
  Array.isArray(value)
    ? value.join(' ')
    : typeof value === 'string'
      ? value
      : 'Please check this field.';

export default function Auth({ mode = 'login', navigate, onAuthenticated, limits = {}, invite }) {
  const { t } = useI18n();
  const signup = mode === 'signup';
  const minimum = Number(limits?.password_min_length) || 12;
  const safe = useSafeMotion();
  const formId = useId().replaceAll(':', '');
  const [values, setValues] = useState({ username: '', email: '', password: '' });
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [visible, setVisible] = useState(false);
  const [focusTarget, setFocusTarget] = useState(null);
  const refs = useRef({});
  const summaryRef = useRef(null);
  const inFlight = useRef(false);
  const search =
    typeof window !== 'undefined'
      ? window.location.search
      : invite
        ? '?invite=' + encodeURIComponent(invite)
        : '';

  useEffect(() => {
    setErrors({});
    setServerError('');
    setVisible(false);
    setValues((previous) => ({ ...previous, password: '' }));
  }, [mode]);

  useEffect(() => {
    if (serverError && !submitting) summaryRef.current?.focus();
  }, [serverError, submitting]);

  useEffect(() => {
    if (!focusTarget || submitting) return;
    refs.current[focusTarget]?.focus();
    setFocusTarget(null);
  }, [focusTarget, submitting]);

  function validate(name, value = values[name]) {
    if (name === 'username') {
      if (!value.trim()) return 'Enter your username.';
      if (!USERNAME.test(value.trim()))
        return 'Use 3–32 letters, numbers, dots, hyphens, or underscores.';
    }
    if (name === 'email' && signup && value.trim()) {
      if (value.trim().length > 254 || !EMAIL.test(value.trim()))
        return 'Enter a complete email address, or leave this field empty.';
    }
    if (name === 'password') {
      if (!value) return signup ? 'Create a password for your account.' : 'Enter your password.';
      if (signup && [...value].length < minimum)
        return `Use at least ${minimum} characters for your new password.`;
      if (signup && limits?.password_max_length && [...value].length > limits.password_max_length)
        return `Use no more than ${limits.password_max_length} characters.`;
    }
    return '';
  }

  function update(name, value) {
    setValues((previous) => ({ ...previous, [name]: value }));
    if (errors[name])
      setErrors((previous) => {
        const next = { ...previous };
        delete next[name];
        return next;
      });
    if (serverError) setServerError('');
  }

  function blur(name) {
    const message = validate(name);
    setErrors((previous) => {
      const next = { ...previous };
      if (message) next[name] = message;
      else delete next[name];
      return next;
    });
  }

  function focusError(next) {
    const name = ['username', 'email', 'password'].find((field) => next[field]);
    if (name) setFocusTarget(name);
  }

  async function submit(event) {
    event?.preventDefault();
    if (inFlight.current) return;
    const next = {};
    for (const name of signup ? ['username', 'email', 'password'] : ['username', 'password']) {
      const message = validate(name);
      if (message) next[name] = message;
    }
    setErrors(next);
    setServerError('');
    if (Object.keys(next).length) {
      focusError(next);
      return;
    }
    inFlight.current = true;
    setSubmitting(true);
    try {
      const data = { username: values.username.trim(), password: values.password };
      if (signup) data.email = values.email.trim();
      const result = await api(signup ? '/api/auth/signup' : '/api/auth/login', {
        method: 'POST',
        data,
      });
      await onAuthenticated(result);
    } catch (error) {
      const fieldErrors = {};
      for (const [name, value] of Object.entries(error.errors || {})) {
        if (['username', 'email', 'password'].includes(name)) fieldErrors[name] = errorText(value);
      }
      setErrors(fieldErrors);
      if (Object.keys(fieldErrors).length) focusError(fieldErrors);
      else setServerError(error.message || 'We could not sign you in. Please try again.');
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  }

  const inputProps = (name) => ({
    id: formId + '-' + name,
    name,
    value: values[name],
    ref: (element) => {
      refs.current[name] = element;
    },
    onChange: (event) => update(name, event.target.value),
    // A blur error can move the button between pointerdown and click. Button
    // actions validate on submit, so let their click complete before any layout change.
    onBlur: (event) => {
      if (!event.relatedTarget?.closest('button')) blur(name);
    },
    disabled: submitting,
    'aria-invalid': Boolean(errors[name]),
    'aria-describedby': formId + '-' + name + (errors[name] ? '-error' : '-hint'),
  });
  const otherPath = (signup ? '/login' : '/signup') + search;
  const go = (path) => (event) => {
    event.preventDefault();
    if (!submitting) navigate(path);
  };

  return (
    <div className="auth-page">
      <aside className="auth-rail" aria-label={t('About Noise')}>
        <div className="auth-rail-top">
          <Brand inverse />
          <a href={'/' + search} onClick={go('/' + search)} className="auth-back">
            <ArrowLeft size={16} aria-hidden="true" />
            <Translate text="Back to home" />
          </a>
        </div>
        <motion.div className="auth-editorial" {...safe}>
          <p className="eyebrow">
            <Translate text="YOUR PROJECT STARTS HERE" />
          </p>
          <h2>
            <Translate text="Every project." />
            <br />
            <Translate text="One place to" />
            <em>
              <Translate text="talk." />
            </em>
          </h2>
          <p>
            <Translate text="Rooms for your projects. Replies that keep their context. Files exactly where you discussed them." />
          </p>
          <div className="auth-rail-example" aria-hidden="true">
            <MessageSquare size={22} />
            <span>
              <Translate text="One shared place." />
              <br />
              <strong>
                <Translate text="A clearer next step." />
              </strong>
            </span>
          </div>
        </motion.div>
        <div className="auth-security-note">
          <Server size={20} aria-hidden="true" />
          <p>
            Noise secures its server-side transport. The service can read messages and files; this
            is not browser-to-browser end-to-end encryption.
          </p>
        </div>
      </aside>

      <main className="auth-panel" id="main-content" tabIndex={-1}>
        <div className="auth-panel-top">
          <a href={'/' + search} onClick={go('/' + search)} className="auth-mobile-home">
            <ArrowLeft size={16} aria-hidden="true" />
            <Translate text="Noise home" />
          </a>
          <span>{t(signup ? 'Already have an account?' : 'New to Noise?')}</span>
          <a href={otherPath} onClick={go(otherPath)} aria-disabled={submitting || undefined}>
            {t(signup ? 'Sign in' : 'Create an account')}
            <ArrowRight size={15} aria-hidden="true" />
          </a>
        </div>
        <motion.div className="auth-form-wrap" key={mode} {...safe}>
          <header className="auth-heading">
            <p className="eyebrow">
              {t(signup ? 'Make yourself at home' : 'Your workspace is waiting')}
            </p>
            <h1>{t(signup ? 'Start a good conversation.' : 'Good to see you again.')}</h1>
            <p>
              {t(
                signup
                  ? 'Create an account, find your room, and get the work moving.'
                  : 'Sign in to pick up where you left off.',
              )}
            </p>
          </header>
          {invite && (
            <div className="auth-invite-note">
              <Link2 size={18} aria-hidden="true" />
              <p>
                Your room invitation will be kept while you{' '}
                {signup ? 'create an account' : 'sign in'}.
              </p>
            </div>
          )}

          <form
            className="auth-form"
            onSubmit={submit}
            noValidate
            aria-busy={submitting}
            aria-label={signup ? 'Create account' : 'Sign in'}
          >
            {Object.keys(errors).length > 0 && (
              <div className="form-summary" role="alert">
                <strong>
                  <Translate text="Please check the following:" />
                </strong>
                <ul>
                  {Object.entries(errors).map(([name, message]) => (
                    <li key={name}>
                      <a
                        href={'#' + formId + '-' + name}
                        onClick={(event) => {
                          event.preventDefault();
                          refs.current[name]?.focus();
                        }}
                      >
                        {message}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {serverError && (
              <div ref={summaryRef} tabIndex={-1} className="auth-error-summary">
                <ErrorNotice onRetry={() => submit()}>{serverError}</ErrorNotice>
              </div>
            )}

            <Field
              label={t('Username')}
              id={formId + '-username'}
              required
              error={errors.username}
              hint="3–32 letters, numbers, dots, hyphens, or underscores."
            >
              <input
                {...inputProps('username')}
                type="text"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                required
                maxLength={32}
                placeholder={t('e.g. maya.chen')}
              />
            </Field>
            {signup && (
              <Field
                label={t('Email (optional)')}
                id={formId + '-email'}
                error={errors.email}
                hint="Leave this empty if you prefer. This project does not provide email recovery."
              >
                <input
                  {...inputProps('email')}
                  type="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  maxLength={254}
                  placeholder={t('you@example.com')}
                />
              </Field>
            )}
            <Field
              label={t('Password')}
              id={formId + '-password'}
              required
              error={errors.password}
              hint={
                signup
                  ? `At least ${minimum} characters. A long, unique passphrase works well.`
                  : 'Use the password you set for this account.'
              }
            >
              <div className="password-control">
                <input
                  {...inputProps('password')}
                  type={visible ? 'text' : 'password'}
                  autoComplete={signup ? 'new-password' : 'current-password'}
                  required
                  minLength={signup ? minimum : undefined}
                />
                <button
                  type="button"
                  className="password-toggle"
                  aria-label={t(visible ? 'Hide password' : 'Show password')}
                  aria-pressed={visible}
                  aria-controls={formId + '-password'}
                  disabled={submitting}
                  onClick={() => setVisible((value) => !value)}
                >
                  {visible ? (
                    <EyeOff size={19} aria-hidden="true" />
                  ) : (
                    <Eye size={19} aria-hidden="true" />
                  )}
                </button>
              </div>
            </Field>
            <Button type="submit" loading={submitting} icon={ArrowRight} className="auth-submit">
              {submitting
                ? signup
                  ? 'Creating your account…'
                  : 'Signing you in…'
                : signup
                  ? 'Create account'
                  : 'Sign in'}
            </Button>
            <p className="auth-switch">
              {signup
                ? 'Already part of the conversation?'
                : 'A fresh place for your next project?'}{' '}
              <a href={otherPath} onClick={go(otherPath)}>
                {t(signup ? 'Sign in' : 'Create an account')}
              </a>
            </p>
          </form>
          <p className="auth-terms">
            Your account belongs to this deployment of Noise. Only use a service you trust with your
            conversations.{' '}
            <a href={'/' + search + '#security'} onClick={go('/' + search + '#security')}>
              Read the privacy &amp; trust notes.
            </a>
          </p>
        </motion.div>
      </main>
    </div>
  );
}
