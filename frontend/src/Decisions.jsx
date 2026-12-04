import React, { useEffect, useState } from 'react';
import { api, isEncryptedRoom } from './api';
import { sealDecision, openDecision, validateDecision } from './DecisionsCrypto';
import { Button, ErrorNotice } from './ui';
import { useI18n } from './i18n';
import './Decisions.css';
const empty = { title: '', assignee: '', due: '', status: 'open' };
export function DecisionsBoard({ room, user, onNavigate, sourceMessage, onSourceConsumed }) {
  const { t } = useI18n();
  const [items, setItems] = useState([]),
    [members, setMembers] = useState([]),
    [edit, setEdit] = useState(null),
    [value, setValue] = useState(empty),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true);
  const path = `/api/rooms/${encodeURIComponent(room.id)}/decisions`;
  async function load() {
    setLoading(true);
    try {
      const [data, people] = await Promise.all([
        api(path),
        api(`/api/rooms/${encodeURIComponent(room.id)}/members`),
      ]);
      setMembers(people.members);
      setItems(
        await Promise.all(
          data.decisions.map(async (row) => ({
            ...row,
            value: isEncryptedRoom(room)
              ? await openDecision(user.id, room, row)
              : validateDecision(JSON.parse(row.content)),
          })),
        ),
      );
      setError('');
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    load();
  }, [room.id]);
  useEffect(() => {
    if (sourceMessage) {
      setEdit({ source_message_id: sourceMessage.id || sourceMessage.message_id });
      setValue({ ...empty, title: (sourceMessage.content || '').slice(0, 500) });
      onSourceConsumed?.();
    }
  }, [sourceMessage]);
  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const id = edit.id || crypto.randomUUID(),
        revision = edit.revision ? edit.revision + 1 : 1;
      const payload = isEncryptedRoom(room)
        ? { e2ee: await sealDecision(user.id, room, id, edit.source_message_id, revision, value) }
        : { content: JSON.stringify(value) };
      await api(edit.id ? `${path}/${id}` : path, {
        method: edit.id ? 'PUT' : 'POST',
        data: edit.id
          ? { revision: edit.revision, ...payload }
          : { id, source_message_id: edit.source_message_id || null, ...payload },
      });
      setEdit(null);
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="decisions-board">
      <header>
        <div>
          <span className="eyebrow">{room.name}</span>
          <h2>{t('Shared decisions')}</h2>
        </div>
        <Button
          onClick={() => {
            setEdit({});
            setValue(empty);
          }}
        >
          {t('New decision')}
        </Button>
        <Button variant="ghost" onClick={load}>
          {t('Refresh')}
        </Button>
      </header>
      {error && <ErrorNotice onRetry={load}>{error}</ErrorNotice>}
      {edit && (
        <form className="decision-editor" onSubmit={save}>
          <label>
            {t('Title')}
            <textarea
              aria-label={t('Title')}
              required
              maxLength={500}
              value={value.title}
              onChange={(e) => setValue({ ...value, title: e.target.value })}
              dir="auto"
            />
          </label>
          <label>
            {t('Assignee')}
            <select
              aria-label={t('Assignee')}
              value={value.assignee}
              onChange={(e) => setValue({ ...value, assignee: e.target.value })}
            >
              <option value="">{t('Unassigned')}</option>
              {members.map((m) => (
                <option key={m.id} value={String(m.id)}>
                  {m.display_name || m.username}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t('Due date')}
            <input
              type="date"
              aria-label={t('Due date')}
              value={value.due}
              onChange={(e) => setValue({ ...value, due: e.target.value })}
            />
          </label>
          <label>
            {t('Status')}
            <select
              aria-label={t('Status')}
              value={value.status}
              onChange={(e) => setValue({ ...value, status: e.target.value })}
            >
              {[
                ['open', 'Open'],
                ['progress', 'In progress'],
                ['done', 'Done'],
              ].map(([k, v]) => (
                <option key={k} value={k}>
                  {t(v)}
                </option>
              ))}
            </select>
          </label>
          <div>
            <Button type="submit" loading={busy}>
              {t('Save decision')}
            </Button>
            <Button variant="ghost" onClick={() => setEdit(null)}>
              {t('Cancel')}
            </Button>
          </div>
        </form>
      )}
      {loading ? (
        <p role="status">{t('Loading…')}</p>
      ) : !items.length ? (
        <p>{t('No decisions yet')}</p>
      ) : (
        <ul className="decision-list">
          {items.map((row) => (
            <li key={row.id}>
              <span className="decision-status">
                {t(
                  { open: 'Open', progress: 'In progress', done: 'Done' }[row.value.status] ||
                    'Open',
                )}
              </span>
              <h3 dir="auto">{row.value.title}</h3>
              <p>
                {members.find((m) => String(m.id) === row.value.assignee)?.display_name ||
                  members.find((m) => String(m.id) === row.value.assignee)?.username ||
                  t('Unassigned')}
                {row.value.due && ` · ${row.value.due}`}
              </p>
              <div>
                <Button
                  variant="ghost"
                  onClick={() => {
                    setEdit(row);
                    setValue(row.value);
                  }}
                >
                  {t('Edit')}
                </Button>
                {row.source_message_id && (
                  <Button
                    variant="ghost"
                    onClick={() => onNavigate?.(room.id, row.source_message_id)}
                  >
                    {t('View original message')}
                  </Button>
                )}
                {row.author_id === user.id && (
                  <Button
                    variant="ghost"
                    onClick={async () => {
                      try {
                        await api(`${path}/${row.id}`, {
                          method: 'DELETE',
                          data: { revision: row.revision },
                        });
                        await load();
                      } catch (e) {
                        setError(e.message);
                      }
                    }}
                  >
                    {t('Delete')}
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
