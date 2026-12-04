import React, { useEffect, useState } from 'react';
import { Button, Dialog, ErrorNotice, Field } from './ui';
import { useI18n } from './i18n';
import './portability.css';
const prefix = 'noise-activity-v1:';
export function readActivity(userId) {
  try {
    const stored = JSON.parse(localStorage.getItem(prefix + userId) || '{}');
    return { enabled: stored?.enabled === true, lowData: stored?.lowData === true };
  } catch {
    return { enabled: false, lowData: false };
  }
}
export function saveActivity(userId, value) {
  localStorage.setItem(
    prefix + userId,
    JSON.stringify({ enabled: Boolean(value.enabled), lowData: Boolean(value.lowData) }),
  );
  window.dispatchEvent(
    new CustomEvent('noise-activity-preferences', { detail: { userId: String(userId) } }),
  );
}
export async function notifyActivity() {
  if (!('Notification' in window) || Notification.permission !== 'granted') return false;
  const options = {
    body: 'You have new activity. Open Noise to catch up.',
    tag: 'noise-private-activity',
    icon: '/static/icons/icon-192.png',
    badge: '/static/brand.svg',
    renotify: false,
  };
  if ('serviceWorker' in navigator) {
    const registration = await navigator.serviceWorker.getRegistration();
    if (registration) {
      await registration.showNotification('Noise', options);
      return true;
    }
  }
  const notification = new Notification('Noise', options);
  notification.onclick = () => {
    window.focus();
    notification.close();
  };
  return true;
}
export function ActivityDialog({ userId, onClose }) {
  const { t } = useI18n(),
    [prefs, setPrefs] = useState(() => readActivity(userId)),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [permission, setPermission] = useState(() =>
      typeof Notification === 'undefined' ? 'unsupported' : Notification.permission,
    );
  function update(next) {
    const value = { ...prefs, ...next };
    try {
      saveActivity(userId, value);
      setPrefs(value);
      return true;
    } catch {
      setError('Could not save this preference. Check available browser storage.');
      return false;
    }
  }
  async function enable() {
    setError('');
    try {
      if (!('Notification' in window))
        throw new Error('Notifications are unavailable in this browser.');
      const result = await Notification.requestPermission();
      setPermission(result);
      if (result !== 'granted')
        throw new Error('Notifications were not allowed. You can change this in browser settings.');
      if (!update({ enabled: true })) return;
      setNotice('Private activity alerts enabled while Noise is open.');
    } catch (e) {
      setError(e.message);
    }
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('Activity and connection')}
      description={t('Useful alerts, without putting conversations on your lock screen.')}
    >
      <div className="activity-options">
        {error && <ErrorNotice>{t(error)}</ErrorNotice>}
        {notice && <p role="status">{t(notice)}</p>}
        <section className="activity-option">
          <h3>{t('Private activity notifications')}</h3>
          <p>
            {t(
              'Only “You have new activity” is shown. No message, room name, sender or key is included. Noise must stay open; closed-app push is not enabled.',
            )}
          </p>
          <p>
            {t('Browser permission')}: {permission}
          </p>
          {prefs.enabled ? (
            <Button variant="secondary" onClick={() => update({ enabled: false })}>
              {t('Turn off notifications')}
            </Button>
          ) : (
            <Button onClick={enable} disabled={permission === 'unsupported'}>
              {t('Enable private notifications')}
            </Button>
          )}
          {prefs.enabled && (
            <Button
              variant="quiet"
              onClick={() => notifyActivity().catch((e) => setError(e.message))}
            >
              {t('Send a test notification')}
            </Button>
          )}
        </section>
        <section className="activity-option">
          <h3>{t('Connection preference')}</h3>
          <Field label={t('Update frequency')}>
            <select
              aria-label={t('Update frequency')}
              value={prefs.lowData ? 'low' : 'normal'}
              onChange={(e) => update({ lowData: e.target.value === 'low' })}
            >
              <option value="normal">{t('Responsive · every 2 seconds while active')}</option>
              <option value="low">{t('Low data · every 10 seconds while active')}</option>
            </select>
          </Field>
          <p>
            {t(
              'Updates back off after connection errors. Hidden tabs check less often when alerts are enabled. Reconnecting checks immediately.',
            )}
          </p>
        </section>
      </div>
    </Dialog>
  );
}
