import React, { useEffect, useState } from 'react';
import { api } from './api';
import { Dialog, Button, ErrorNotice } from './ui';
import { localJourney } from './Journey.js';
import { useI18n } from './i18n';
export function JourneyDialog({ message, onClose }) {
  const { t, locale } = useI18n();
  const [events, setEvents] = useState([]),
    [local, setLocal] = useState(() => localJourney(message)),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(true);
  async function load() {
    setLoading(true);
    try {
      const data = await api(
        `/api/messages/${encodeURIComponent(message.id || message.message_id)}/journey`,
      );
      setEvents(data.events || data.journey?.events || []);
      setError('');
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    load();
    const update = () => setLocal([...localJourney(message)]);
    window.addEventListener('noise-journey-updated', update);
    return () => window.removeEventListener('noise-journey-updated', update);
  }, [message.id, message.client_id]);
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('Message journey')}
      description={t('Observed events only. Other members’ device timings are not available.')}
    >
      <Button onClick={load} loading={loading}>
        {t('Refresh')}
      </Button>
      {error && <ErrorNotice>{error}</ErrorNotice>}
      {[
        ['Server observations', events],
        ['This browser', local],
      ].map(([label, rows]) => (
        <section key={label}>
          <h3>{t(label)}</h3>
          {!rows.length ? (
            <p>{t('No observations available')}</p>
          ) : (
            <ol>
              {rows.map((e, i) => (
                <li key={`${e.stage || e.event}-${i}`} style={{ paddingBlock: 10 }}>
                  <strong>{t(e.stage || e.event || e.type)}</strong>
                  <br />
                  <small>
                    {e.at || e.timestamp
                      ? new Date(e.at || e.timestamp).toLocaleString(locale)
                      : t('Time unavailable')}
                    {Number.isFinite(e.duration_ms ?? e.round_trip_ms) &&
                      ` · ${(e.duration_ms ?? e.round_trip_ms).toFixed(1)} ms`}
                    {e.self_reported && ` · ${t('Device report')}`}
                    {e.user_id != null && <bdi>{` · ${t('Member')} ${e.user_id}`}</bdi>}
                  </small>
                </li>
              ))}
            </ol>
          )}
        </section>
      ))}
    </Dialog>
  );
}
