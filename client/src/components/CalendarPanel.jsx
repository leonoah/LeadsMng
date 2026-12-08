import { useEffect, useState } from 'react';
import { api } from '../api.js';

export default function CalendarPanel({ settings, onSave, google, onGoogle }) {
  const cfg = settings.calendar || {};
  const [draft, setDraft] = useState(cfg);
  const [clientId, setClientId] = useState(google.clientId || '');
  const [clientSecret, setClientSecret] = useState('');

  useEffect(() => setDraft(cfg), [JSON.stringify(cfg)]);
  useEffect(() => setClientId(google.clientId || ''), [google.clientId]);

  const set = (k, v) => setDraft({ ...draft, [k]: v });
  const dirty = JSON.stringify(draft) !== JSON.stringify(cfg);
  const redirectUri = `${location.protocol}//${location.hostname}:3001/api/google/callback`;

  async function saveCreds() {
    onGoogle(await api('/api/google/credentials', { method: 'PUT', body: { clientId, clientSecret } }));
    setClientSecret('');
  }

  async function disconnect() {
    if (!window.confirm('לנתק את יומן Google?')) return;
    onGoogle(await api('/api/google/disconnect', { method: 'POST' }));
  }

  const connectHref = `/api/google/connect?returnTo=${encodeURIComponent(location.origin + location.pathname)}`;

  return (
    <div className={`card ${google.connected ? 'card-on' : ''}`}>
      <h2>יומן Google</h2>
      {google.connected ? (
        <p>
          ✅ מחובר{google.email ? ` (${google.email})` : ''}.{' '}
          <button className="link-btn danger-text" onClick={disconnect}>
            נתק
          </button>
        </p>
      ) : (
        <>
          <p className="muted">
            הגדרה חד-פעמית: צור OAuth Client ב-Google Cloud (ההוראות ב-README) עם כתובת ההפניה:
            <br />
            <code>{redirectUri}</code>
          </p>
          <label className="field">
            Client ID
            <input className="ltr" value={clientId} onChange={(e) => setClientId(e.target.value)} />
          </label>
          <label className="field">
            Client Secret {google.configured && <span className="muted">(שמור, השאר ריק כדי לא לשנות)</span>}
            <input className="ltr" type="password" value={clientSecret} onChange={(e) => setClientSecret(e.target.value)} />
          </label>
          <div className="row">
            <button className="btn" onClick={saveCreds} disabled={!clientId || (!clientSecret && !google.configured)}>
              שמור פרטים
            </button>
            <a className={`btn primary ${google.configured ? '' : 'disabled'}`} href={connectHref}>
              התחבר ליומן Google
            </a>
          </div>
        </>
      )}

      <hr />
      <h3>הגדרות פגישה</h3>
      <div className="grid2">
        <label className="field">
          משך ברירת מחדל (דקות)
          <input type="number" value={draft.durationMinutes ?? 30} onChange={(e) => set('durationMinutes', e.target.value)} />
        </label>
        <label className="field">
          יומן (calendar ID)
          <input className="ltr" value={draft.calendarId || ''} onChange={(e) => set('calendarId', e.target.value)} />
        </label>
      </div>
      <label className="field">
        כותרת האירוע
        <input value={draft.title || ''} onChange={(e) => set('title', e.target.value)} />
      </label>
      <label className="field">
        מיקום (אופציונלי)
        <input value={draft.location || ''} onChange={(e) => set('location', e.target.value)} />
      </label>
      <label className="check">
        <input type="checkbox" checked={Boolean(draft.addMeet)} onChange={(e) => set('addMeet', e.target.checked)} />
        להוסיף קישור Google Meet
      </label>

      <label className="check">
        <input type="checkbox" checked={Boolean(draft.sendConfirmation)} onChange={(e) => set('sendConfirmation', e.target.checked)} />
        לשלוח ללקוח אישור בוואטסאפ
      </label>
      {draft.sendConfirmation && (
        <textarea rows={3} value={draft.confirmationMessage || ''} onChange={(e) => set('confirmationMessage', e.target.value)} />
      )}
      <label className="check">
        <input type="checkbox" checked={Boolean(draft.sendReminder)} onChange={(e) => set('sendReminder', e.target.checked)} />
        תזכורת בוואטסאפ
        <input
          type="number"
          className="inline-num"
          value={draft.reminderHours ?? 24}
          onChange={(e) => set('reminderHours', e.target.value)}
        />
        שעות לפני הפגישה
      </label>
      {draft.sendReminder && (
        <textarea rows={3} value={draft.reminderMessage || ''} onChange={(e) => set('reminderMessage', e.target.value)} />
      )}
      <p className="muted">
        משתנים: <code>{'{name}'}</code> <code>{'{date}'}</code> <code>{'{time}'}</code> <code>{'{link}'}</code> (קישור Meet){' '}
        <code>{'{location}'}</code>
      </p>
      <button className="btn primary" disabled={!dirty} onClick={() => onSave({ calendar: draft })}>
        שמור
      </button>
    </div>
  );
}
