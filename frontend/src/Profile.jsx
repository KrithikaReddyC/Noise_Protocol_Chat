import { Translate, useI18n, LanguageSelect } from './i18n';
('use client');

import React, { useContext, useEffect, useId, useRef, useState } from 'react';
import { Check, Eye, EyeOff, LogOut, Moon, Save, Sun } from 'lucide-react';
import { useReducedMotion } from 'motion/react';
import { Preferences } from './preferences';
import { api } from './api';
import { Avatar, Button, Dialog, ErrorNotice, Field } from './ui';

const SWATCHES = [
  { name: 'Forest', color: '#246b52' },
  { name: 'Cobalt', color: '#3264a5' },
  { name: 'Heather', color: '#76568f' },
  { name: 'Clay', color: '#9e6046' },
  { name: 'Olive', color: '#617139' },
  { name: 'Slate', color: '#526a74' },
  { name: 'Coral', color: '#a54858' },
  { name: 'Amber', color: '#89661e' },
];
const TABS = [
  { id: 'profile', label: 'Profile' },
  { id: 'appearance', label: 'Appearance' },
  { id: 'account', label: 'Account' },
];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const EMPTY_PASSWORDS = { current_password: '', new_password: '', confirm_password: '' };
const profileValues = (user) => ({
  display_name: user?.display_name || user?.username || '',
  email: user?.email || '',
  avatar_color: /^#[\da-f]{6}$/i.test(user?.avatar_color || '') ? user.avatar_color : '#246b52',
});
const readableError = (value) =>
  typeof value === 'string'
    ? value
    : Array.isArray(value)
      ? value.join(' ')
      : 'Please check this field.';

export default function ProfileDialog({ user, onClose, onUpdated, onLogout, toast }) {
  const { t } = useI18n();
  const preferences = useContext(Preferences);
  const osReducedMotion = useReducedMotion();
  const prefix = 'settings-' + useId().replaceAll(':', '');
  const [tab, setTab] = useState('profile');
  const [initial, setInitial] = useState(() => profileValues(user));
  const [values, setValues] = useState(() => profileValues(user));
  const [account, setAccount] = useState(user);
  const [passwords, setPasswords] = useState(EMPTY_PASSWORDS);
  const [visiblePasswords, setVisiblePasswords] = useState({});
  const [profileErrors, setProfileErrors] = useState({});
  const [passwordErrors, setPasswordErrors] = useState({});
  const [loadError, setLoadError] = useState('');
  const [profileError, setProfileError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const [saving, setSaving] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [guard, setGuard] = useState(null);
  const [status, setStatus] = useState('');
  const [focusTarget, setFocusTarget] = useState(null);
  const fields = useRef({});
  const pending = useRef(false);
  const guardFocus = useRef(null);
  const profileErrorFocus = useRef(null);
  const passwordErrorFocus = useRef(null);
  const busy = saving || changingPassword || loggingOut;
  const profileDirty = Object.keys(initial).some((key) => values[key] !== initial[key]);
  const passwordDirty = Object.values(passwords).some(Boolean);
  const dirty = profileDirty || passwordDirty;

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setLoading(true);
    setLoadError('');
    api('/api/profile', { signal: controller.signal })
      .then((result) => {
        if (!active) return;
        const current = result.user || result.profile || user;
        const next = profileValues(current);
        setAccount(current);
        setInitial(next);
        setValues(next);
        setLoaded(true);
      })
      .catch((error) => {
        if (active) setLoadError(error.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [refresh]);

  useEffect(() => {
    if (guard) guardFocus.current?.focus();
  }, [guard]);
  useEffect(() => {
    if (busy || !focusTarget) return;
    fields.current[focusTarget]?.focus();
    setFocusTarget(null);
  }, [focusTarget, busy]);
  useEffect(() => {
    if (busy) return;
    if (tab === 'profile' && profileError) profileErrorFocus.current?.focus();
    if (tab === 'account' && passwordError) passwordErrorFocus.current?.focus();
  }, [profileError, passwordError, tab, busy]);

  function close() {
    if (pending.current) {
      setStatus('Please wait for the current action to finish.');
      return;
    }
    if (dirty) setGuard('close');
    else onClose();
  }

  function chooseTab(id) {
    if (!pending.current) {
      setTab(id);
      setGuard(null);
      setStatus('');
    }
  }

  function tabKeys(event, index) {
    let next;
    if (event.key === 'ArrowRight') next = (index + 1) % TABS.length;
    if (event.key === 'ArrowLeft') next = (index - 1 + TABS.length) % TABS.length;
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = TABS.length - 1;
    if (next !== undefined) {
      event.preventDefault();
      chooseTab(TABS[next].id);
      document.getElementById(prefix + '-tab-' + TABS[next].id)?.focus();
    }
  }

  function profileValidation(name, value = values[name]) {
    if (name === 'display_name' && (!value.trim() || [...value.trim()].length > 40))
      return 'Use a display name between 1 and 40 characters.';
    if (
      name === 'email' &&
      value.trim() &&
      (value.trim().length > 254 || !EMAIL.test(value.trim()))
    )
      return 'Enter a complete email address, or leave this empty.';
    if (name === 'avatar_color' && !/^#[\da-f]{6}$/i.test(value))
      return 'Choose an avatar color below.';
    return '';
  }

  function passwordValidation(name, value = passwords[name]) {
    if (!value)
      return name === 'current_password'
        ? 'Enter your current password.'
        : name === 'new_password'
          ? 'Create a new password.'
          : 'Re-enter your new password.';
    if (name === 'new_password' && [...value].length < 12)
      return 'Use at least 12 characters for your new password.';
    if ([...value].length > 256) return 'Use no more than 256 characters.';
    if (name === 'new_password' && value === passwords.current_password)
      return 'Choose a password different from your current one.';
    if (name === 'confirm_password' && value !== passwords.new_password)
      return 'The new passwords do not match.';
    return '';
  }

  function updateProfile(name, value) {
    setValues((previous) => ({ ...previous, [name]: value }));
    setProfileErrors((previous) => {
      const next = { ...previous };
      delete next[name];
      return next;
    });
    setProfileError('');
    setStatus('');
  }

  function updatePassword(name, value) {
    setPasswords((previous) => ({ ...previous, [name]: value }));
    setPasswordErrors((previous) => {
      const next = { ...previous };
      delete next[name];
      if (name === 'new_password') delete next.confirm_password;
      return next;
    });
    setPasswordError('');
    setStatus('');
  }

  function validateOnBlur(name, password = false) {
    const error = password ? passwordValidation(name) : profileValidation(name);
    const setter = password ? setPasswordErrors : setProfileErrors;
    setter((previous) => {
      const next = { ...previous };
      if (error) next[name] = error;
      else delete next[name];
      return next;
    });
  }

  function focusFirst(errors, order) {
    const name = order.find((key) => errors[key]);
    if (name) setFocusTarget(name);
  }

  async function saveProfile(event) {
    event?.preventDefault();
    if (pending.current || !loaded) return;
    const nextErrors = {};
    for (const name of ['display_name', 'email', 'avatar_color']) {
      const error = profileValidation(name);
      if (error) nextErrors[name] = error;
    }
    setProfileErrors(nextErrors);
    setProfileError('');
    if (Object.keys(nextErrors).length) {
      focusFirst(nextErrors, ['display_name', 'email', 'avatar_color']);
      return;
    }
    pending.current = true;
    setSaving(true);
    setStatus('');
    try {
      const result = await api('/api/profile', {
        method: 'PATCH',
        data: { ...values, display_name: values.display_name.trim(), email: values.email.trim() },
      });
      const current = result.user || result.profile;
      const saved = profileValues(current);
      setInitial(saved);
      setValues(saved);
      setAccount(current);
      setGuard(null);
      await onUpdated?.(result);
      setStatus('Your profile is saved.');
      toast?.('Profile updated.');
    } catch (error) {
      const errors = {};
      for (const [name, value] of Object.entries(error.errors || {}))
        if (['display_name', 'email', 'avatar_color'].includes(name))
          errors[name] = readableError(value);
      setProfileErrors(errors);
      if (Object.keys(errors).length) focusFirst(errors, ['display_name', 'email', 'avatar_color']);
      else setProfileError(error.message);
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  async function changePassword(event) {
    event?.preventDefault();
    if (pending.current) return;
    const nextErrors = {};
    for (const name of Object.keys(EMPTY_PASSWORDS)) {
      const error = passwordValidation(name);
      if (error) nextErrors[name] = error;
    }
    setPasswordErrors(nextErrors);
    setPasswordError('');
    if (Object.keys(nextErrors).length) {
      focusFirst(nextErrors, Object.keys(EMPTY_PASSWORDS));
      return;
    }
    pending.current = true;
    setChangingPassword(true);
    setStatus('');
    try {
      const result = await api('/api/profile/password', {
        method: 'POST',
        data: {
          current_password: passwords.current_password,
          new_password: passwords.new_password,
        },
      });
      setPasswords(EMPTY_PASSWORDS);
      setVisiblePasswords({});
      setGuard(null);
      await onUpdated?.(result);
      setStatus('Password changed. Other signed-in sessions were ended.');
      toast?.('Password changed. Other sessions were signed out.');
    } catch (error) {
      const errors = {};
      for (const [name, value] of Object.entries(error.errors || {}))
        if (Object.keys(EMPTY_PASSWORDS).includes(name)) errors[name] = readableError(value);
      setPasswordErrors(errors);
      if (Object.keys(errors).length) focusFirst(errors, Object.keys(EMPTY_PASSWORDS));
      else setPasswordError(error.message);
    } finally {
      pending.current = false;
      setChangingPassword(false);
    }
  }

  async function signOut() {
    if (pending.current) return;
    pending.current = true;
    setLoggingOut(true);
    setStatus('');
    try {
      await onLogout();
    } catch (error) {
      setStatus(error.message || 'We could not sign you out. Try again.');
      toast?.(error.message || 'Could not sign out.', true);
    } finally {
      pending.current = false;
      setLoggingOut(false);
    }
  }

  function passwordField(name, label, hint) {
    const id = prefix + '-' + name;
    return (
      <Field id={id} label={label} error={passwordErrors[name]} hint={hint} required>
        <div className="password-control">
          <input
            id={id}
            name={name}
            type={visiblePasswords[name] ? 'text' : 'password'}
            value={passwords[name]}
            ref={(element) => {
              fields.current[name] = element;
            }}
            onChange={(event) => updatePassword(name, event.target.value)}
            onBlur={() => validateOnBlur(name, true)}
            autoComplete={name === 'current_password' ? 'current-password' : 'new-password'}
            required
            maxLength={256}
            disabled={busy}
            aria-invalid={Boolean(passwordErrors[name])}
            aria-describedby={id + (passwordErrors[name] ? '-error' : '-hint')}
          />
          <button
            type="button"
            className="password-toggle"
            onClick={() =>
              setVisiblePasswords((previous) => ({ ...previous, [name]: !previous[name] }))
            }
            disabled={busy}
            aria-controls={id}
            aria-label={(visiblePasswords[name] ? 'Hide ' : 'Show ') + label.toLowerCase()}
            aria-pressed={Boolean(visiblePasswords[name])}
          >
            {visiblePasswords[name] ? (
              <EyeOff size={19} aria-hidden="true" />
            ) : (
              <Eye size={19} aria-hidden="true" />
            )}
          </button>
        </div>
      </Field>
    );
  }

  const swatches = SWATCHES.some(
    (item) => item.color.toLowerCase() === values.avatar_color.toLowerCase(),
  )
    ? SWATCHES
    : [...SWATCHES, { name: 'Current custom color', color: values.avatar_color }];
  const created = account?.created_at ? new Date(account.created_at) : null;
  const joined =
    created && !Number.isNaN(created.getTime())
      ? created.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
      : null;

  return (
    <Dialog
      open
      onClose={close}
      title={t('Profile & settings')}
      description={t('Your identity, account, and preferences in one place.')}
      className="profile-dialog"
    >
      <div className="profile-summary">
        <Avatar name={values.display_name || account?.username} color={values.avatar_color} />
        <div>
          <strong>{values.display_name || account?.username}</strong>
          <span>@{account?.username}</span>
          {joined && <small>Here since {joined}</small>}
        </div>
      </div>
      <LanguageSelect />
      <div className="settings-tabs" role="tablist" aria-label={t('Settings sections')}>
        {TABS.map((item, index) => (
          <button
            type="button"
            key={item.id}
            role="tab"
            id={prefix + '-tab-' + item.id}
            aria-controls={prefix + '-panel-' + item.id}
            aria-selected={tab === item.id}
            tabIndex={tab === item.id ? 0 : -1}
            disabled={busy}
            onClick={() => chooseTab(item.id)}
            onKeyDown={(event) => tabKeys(event, index)}
          >
            {t(item.label)}
          </button>
        ))}
      </div>
      {loading && (
        <p className="profile-loading" role="status">
          <Translate text="Loading your latest settings…" />
        </p>
      )}
      {loadError && (
        <ErrorNotice onRetry={() => setRefresh((value) => value + 1)}>{loadError}</ErrorNotice>
      )}

      <section
        className="settings-tab-panel"
        role="tabpanel"
        id={prefix + '-panel-profile'}
        aria-labelledby={prefix + '-tab-profile'}
        hidden={tab !== 'profile'}
        tabIndex={0}
      >
        <form className="profile-form" onSubmit={saveProfile} noValidate aria-busy={saving}>
          <div className="settings-section">
            <h3>
              <Translate text="How you appear" />
            </h3>
            <p>
              <Translate text="Use a name your collaborators will recognize." />
            </p>
            <Field
              id={prefix + '-display-name'}
              label={t('Display name')}
              required
              hint={t('1–40 characters. Your username stays the same.')}
              error={profileErrors.display_name}
            >
              <input
                id={prefix + '-display-name'}
                name="display_name"
                type="text"
                value={values.display_name}
                ref={(element) => {
                  fields.current.display_name = element;
                }}
                onChange={(event) => updateProfile('display_name', event.target.value)}
                onBlur={() => validateOnBlur('display_name')}
                required
                maxLength={40}
                autoComplete="nickname"
                disabled={busy || !loaded}
                aria-invalid={Boolean(profileErrors.display_name)}
                aria-describedby={
                  prefix + '-display-name' + (profileErrors.display_name ? '-error' : '-hint')
                }
              />
            </Field>
            <fieldset
              className="avatar-swatches"
              disabled={busy || !loaded}
              aria-describedby={profileErrors.avatar_color ? prefix + '-avatar-error' : undefined}
            >
              <legend>
                <Translate text="Avatar color" />
              </legend>
              <div>
                {swatches.map((swatch, index) => (
                  <button
                    type="button"
                    className="avatar-swatch"
                    key={swatch.color}
                    ref={(element) => {
                      if (index === 0) fields.current.avatar_color = element;
                    }}
                    onClick={() => updateProfile('avatar_color', swatch.color)}
                    aria-label={swatch.name + ' avatar color'}
                    aria-pressed={values.avatar_color.toLowerCase() === swatch.color.toLowerCase()}
                    style={{ '--swatch-color': swatch.color }}
                  >
                    <span
                      className="swatch-fill"
                      aria-hidden="true"
                      style={{ backgroundColor: swatch.color }}
                    />
                    {values.avatar_color.toLowerCase() === swatch.color.toLowerCase() && (
                      <Check size={17} aria-hidden="true" />
                    )}
                  </button>
                ))}
              </div>
              {profileErrors.avatar_color && (
                <p id={prefix + '-avatar-error'} className="field-error" role="alert">
                  {profileErrors.avatar_color}
                </p>
              )}
            </fieldset>
          </div>
          <div className="settings-section">
            <Field
              id={prefix + '-email'}
              label={t('Email (optional)')}
              hint={t('This project does not offer email-based password recovery.')}
              error={profileErrors.email}
            >
              <input
                id={prefix + '-email'}
                name="email"
                type="email"
                value={values.email}
                ref={(element) => {
                  fields.current.email = element;
                }}
                onChange={(event) => updateProfile('email', event.target.value)}
                onBlur={() => validateOnBlur('email')}
                maxLength={254}
                autoComplete="email"
                autoCapitalize="none"
                spellCheck={false}
                disabled={busy || !loaded}
                aria-invalid={Boolean(profileErrors.email)}
                aria-describedby={prefix + '-email' + (profileErrors.email ? '-error' : '-hint')}
              />
            </Field>
          </div>
          {profileError && (
            <div ref={profileErrorFocus} tabIndex={-1}>
              <ErrorNotice>{profileError}</ErrorNotice>
            </div>
          )}
          <div className="settings-actions">
            <span>
              {profileDirty ? 'You have unsaved profile changes.' : 'Your profile is up to date.'}
            </span>
            <Button
              type="submit"
              icon={Save}
              loading={saving}
              disabled={busy || !loaded || !profileDirty}
            >
              <Translate text="Save profile" />
            </Button>
          </div>
        </form>
      </section>

      <section
        className="settings-tab-panel"
        role="tabpanel"
        id={prefix + '-panel-appearance'}
        aria-labelledby={prefix + '-tab-appearance'}
        hidden={tab !== 'appearance'}
        tabIndex={0}
      >
        <div className="settings-section">
          <h3>
            <Translate text="Make it comfortable" />
          </h3>
          <p>
            <Translate text="These preferences apply immediately on this device." />
          </p>
          <div className="preference-row">
            <div>
              <strong>
                <Translate text="Appearance" />
              </strong>
              <p>
                <Translate text="Choose the surface that works for you." />
              </p>
            </div>
            <div className="preference-options" role="group" aria-label={t('Appearance theme')}>
              <Button
                variant={preferences?.theme === 'light' ? 'primary' : 'secondary'}
                icon={Sun}
                aria-pressed={preferences?.theme === 'light'}
                onClick={() => preferences?.setTheme('light')}
              >
                <Translate text="Light" />
              </Button>
              <Button
                variant={preferences?.theme === 'dark' ? 'primary' : 'secondary'}
                icon={Moon}
                aria-pressed={preferences?.theme === 'dark'}
                onClick={() => preferences?.setTheme('dark')}
              >
                <Translate text="Dark" />
              </Button>
            </div>
          </div>
          <div className="preference-row">
            <label htmlFor={prefix + '-reading-size'}>
              <strong>
                <Translate text="Reading size" />
              </strong>
              <span>
                <Translate text="Enlarge conversation text, filenames, and the composer." />
              </span>
            </label>
            <select
              id={prefix + '-reading-size'}
              value={preferences?.readingSize || '100'}
              onChange={(event) => preferences?.setReadingSize(event.target.value)}
            >
              <option value="100">
                <Translate text="Standard · 100%" />
              </option>
              <option value="115">
                <Translate text="Large · 115%" />
              </option>
              <option value="130">
                <Translate text="Larger · 130%" />
              </option>
            </select>
          </div>
          <div className="preference-row">
            <label htmlFor={prefix + '-contrast'}>
              <strong>
                <Translate text="High contrast" />
              </strong>
              <span>
                <Translate text="Opaque surfaces and stronger borders for easier reading." />
              </span>
            </label>
            <input
              id={prefix + '-contrast'}
              type="checkbox"
              checked={preferences?.contrast === 'high'}
              onChange={(event) =>
                preferences?.setContrast(event.target.checked ? 'high' : 'standard')
              }
            />
          </div>
          <div className="preference-row">
            <label htmlFor={prefix + '-motion'}>
              <strong>
                <Translate text="Reduce motion" />
              </strong>
              <span id={prefix + '-motion-hint'}>
                Follows your device setting. Turn on to always reduce motion.
                {osReducedMotion ? ' Your device already requests reduced motion.' : ''}
              </span>
            </label>
            <input
              id={prefix + '-motion'}
              type="checkbox"
              checked={Boolean(preferences?.reduceMotion)}
              onChange={(event) => preferences?.setReduceMotion(event.target.checked)}
              aria-describedby={prefix + '-motion-hint'}
            />
          </div>
          <div className="preference-row">
            <label htmlFor={prefix + '-effects'}>
              <strong>
                <Translate text="Reduce visual effects" />
              </strong>
              <span id={prefix + '-effects-hint'}>
                <Translate text="Use opaque surfaces and disable pointer depth. Useful on less powerful devices." />
              </span>
            </label>
            <input
              id={prefix + '-effects'}
              type="checkbox"
              checked={preferences?.effects === 'reduced'}
              onChange={(event) =>
                preferences?.setEffects(event.target.checked ? 'reduced' : 'full')
              }
              aria-describedby={prefix + '-effects-hint'}
            />
          </div>
        </div>
      </section>

      <section
        className="settings-tab-panel"
        role="tabpanel"
        id={prefix + '-panel-account'}
        aria-labelledby={prefix + '-tab-account'}
        hidden={tab !== 'account'}
        tabIndex={0}
      >
        <form
          className="profile-form"
          onSubmit={changePassword}
          noValidate
          aria-busy={changingPassword}
        >
          <div className="settings-section">
            <h3>
              <Translate text="Change your password" />
            </h3>
            <p>
              <Translate text="Choose a unique passphrase with at least 12 characters. Changing it signs out your other sessions." />
            </p>
            <input
              type="text"
              name="username"
              autoComplete="username"
              value={account?.username || ''}
              readOnly
              hidden
            />
            {passwordField(
              'current_password',
              'Current password',
              'Enter the password you currently use, even if it is shorter than 12 characters.',
            )}
            {passwordField(
              'new_password',
              'New password',
              'At least 12 characters; up to 256 characters.',
            )}
            {passwordField(
              'confirm_password',
              'Confirm new password',
              'Enter the same new password again.',
            )}
            {passwordError && (
              <div ref={passwordErrorFocus} tabIndex={-1}>
                <ErrorNotice>{passwordError}</ErrorNotice>
              </div>
            )}
            <div className="settings-actions">
              <Button type="submit" loading={changingPassword} disabled={busy || !passwordDirty}>
                <Translate text="Change password" />
              </Button>
            </div>
          </div>
        </form>
        <div className="settings-section">
          <h3>
            <Translate text="Your session" />
          </h3>
          <p className="account-meta">
            <Translate text="Signed in as" />
            <strong>@{account?.username}</strong>
            <Translate text="on this device." />
          </p>
          <Button variant="danger" icon={LogOut} disabled={busy} onClick={() => setGuard('logout')}>
            <Translate text="Sign out" />
          </Button>
        </div>
      </section>

      {status && (
        <p className="settings-status" role="status">
          {status}
        </p>
      )}
      {guard && (
        <div className="dirty-confirm" role="alert" aria-labelledby={prefix + '-guard-title'}>
          <strong id={prefix + '-guard-title'}>
            {guard === 'logout' ? 'Sign out of Noise?' : 'Keep your changes?'}
          </strong>
          <p>
            {guard === 'logout'
              ? dirty
                ? 'Your unsaved profile or password changes will be discarded. Saved conversations stay in your account.'
                : 'You will need to sign in again to open your workspace. Saved conversations stay in your account.'
              : 'Your profile or password form has unsaved changes. Keep editing, or discard them and close settings.'}
          </p>
          <div className="settings-actions">
            <Button
              ref={guardFocus}
              variant="secondary"
              disabled={busy}
              onClick={() => setGuard(null)}
            >
              {guard === 'logout' ? 'Stay signed in' : 'Keep editing'}
            </Button>
            <Button
              variant="danger"
              loading={loggingOut}
              disabled={busy && !loggingOut}
              onClick={guard === 'logout' ? signOut : onClose}
            >
              {guard === 'logout' ? 'Sign out' : 'Discard changes'}
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
