import React, { useEffect, useState } from 'react';
import { Pause, Play, Trash2 } from 'lucide-react';
import { Button, Dialog, ErrorNotice, fileSize } from './ui';
import { useI18n } from './i18n';
import { listTransfers, resumeTransfer, pauseTransfer, cancelTransfer } from './Uploads';
import './portability.css';
export function TransfersPanel({ userId, onCompleted = () => {} }) {
  const { t } = useI18n(),
    [items, setItems] = useState([]),
    [progress, setProgress] = useState({}),
    [errors, setErrors] = useState({}),
    [busy, setBusy] = useState({});
  useEffect(() => {
    let alive = true;
    const refresh = () =>
      listTransfers(userId)
        .then((rows) => {
          if (alive) setItems(rows);
        })
        .catch((e) => {
          if (alive) setErrors({ general: e.message });
        });
    refresh();
    window.addEventListener('noise-transfers-changed', refresh);
    return () => {
      alive = false;
      window.removeEventListener('noise-transfers-changed', refresh);
    };
  }, [userId]);
  async function run(item, action) {
    setErrors((prev) => ({ ...prev, [item.client_id]: '' }));
    setBusy((prev) => ({ ...prev, [item.client_id]: true }));
    try {
      if (action === 'resume') {
        await resumeTransfer(userId, item.client_id, (value) =>
          setProgress((prev) => ({ ...prev, [item.client_id]: value })),
        );
        await onCompleted();
      } else await cancelTransfer(userId, item.client_id);
    } catch (e) {
      setErrors((prev) => ({ ...prev, [item.client_id]: e.message }));
    } finally {
      setBusy((prev) => ({ ...prev, [item.client_id]: false }));
    }
  }
  return (
    <section aria-label={t('Encrypted transfers')}>
      {errors.general && <ErrorNotice>{errors.general}</ErrorNotice>}
      {!items.length && (
        <p>{t('No saved transfers. Encrypted file uploads appear here until confirmed.')}</p>
      )}
      {items.map((item) => (
        <article className="resumable-transfer" key={item.client_id}>
          <header>
            <strong dir="auto">{item.filename}</strong>
            <span>{fileSize(item.size)}</span>
          </header>
          <p>
            {t(
              'Ciphertext stored on this browser until completion or cancellation. Staging expires after 24 hours.',
            )}
          </p>
          {errors[item.client_id] && <p role="status">{errors[item.client_id]}</p>}
          <div
            className="upload-progress"
            role="progressbar"
            aria-label={t('Upload progress')}
            aria-valuenow={progress[item.client_id] || 0}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <span style={{ transform: `scaleX(${(progress[item.client_id] || 0) / 100})` }} />
          </div>
          <div className="portability-toolbar">
            {item.active ? (
              <Button
                variant="secondary"
                icon={Pause}
                onClick={() => pauseTransfer(item.client_id)}
              >
                {t('Pause transfer')}
              </Button>
            ) : (
              <Button
                icon={Play}
                disabled={busy[item.client_id]}
                onClick={() => run(item, 'resume')}
              >
                {t('Resume transfer')}
              </Button>
            )}
            <Button
              variant="quiet"
              icon={Trash2}
              disabled={item.active || busy[item.client_id]}
              onClick={() => run(item, 'cancel')}
            >
              {t('Cancel transfer')}
            </Button>
          </div>
        </article>
      ))}
    </section>
  );
}
export function TransfersDialog({ userId, onClose, onCompleted }) {
  const { t } = useI18n();
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('Encrypted transfers')}
      description={t('Pause, resume or remove an interrupted file without selecting it again.')}
    >
      <TransfersPanel userId={userId} onCompleted={onCompleted} />
    </Dialog>
  );
}
