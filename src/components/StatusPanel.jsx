import { useState } from 'react';
import { api } from '../api.js';

const LABELS = {
  starting: { text: 'מתחבר לוואטסאפ...', cls: 'warn' },
  qr: { text: 'ממתין לסריקת QR', cls: 'warn' },
  authenticated: { text: 'מאומת, טוען...', cls: 'warn' },
  ready: { text: 'מחובר', cls: 'ok' },
  disconnected: { text: 'מנותק', cls: 'bad' },
  error: { text: 'שגיאה', cls: 'bad' },
};

export default function StatusPanel({ status, compact, onAction }) {
  const label = LABELS[status.status] || { text: status.status, cls: 'warn' };
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);

  if (compact) {
    return (
      <div className={`pill ${label.cls}`}>
        <span className="dot" />
        {label.text}
        {status.me && ` · ${status.me.name || ''} ${status.me.number ? `(${status.me.number})` : ''}`}
      </div>
    );
  }

  async function run(path, method = 'POST', confirmText) {
    if (confirmText && !window.confirm(confirmText)) return;
    try {
      await api(path, { method });
      onAction?.();
    } catch (e) {
      alert(e.message);
    }
  }

  async function pair(e) {
    e.preventDefault();
    await pairWith(phone);
  }

  async function pairWith(number) {
    setBusy(true);
    try {
      await api('/api/pairing-code', { method: 'POST', body: { phone: number } });
    } catch (err) {
      alert(err.message);
    } finally {
      setBusy(false);
    }
  }

  const fmtCode = (c) => (c?.length === 8 ? `${c.slice(0, 4)}-${c.slice(4)}` : c);

  return (
    <div className="card">
      <h2>חיבור לוואטסאפ</h2>
      {status.status === 'qr' && status.qr && (
        <div className="qr">
          <img src={status.qr} alt="QR code" />
          <ol>
            <li>פתח את וואטסאפ בטלפון</li>
            <li>הגדרות ← מכשירים מקושרים ← קישור מכשיר</li>
            <li>סרוק את הקוד</li>
          </ol>
        </div>
      )}
      {status.status === 'qr' && status.pairingCode && (
        <div className="pairing">
          <p>הקלד בטלפון את הקוד:</p>
          <div className="pairing-code ltr">{fmtCode(status.pairingCode)}</div>
          <ol>
            <li>וואטסאפ ← הגדרות ← מכשירים מקושרים ← קישור מכשיר</li>
            <li>
              למטה: <b>קישור באמצעות מספר טלפון</b> (Link with phone number instead)
            </li>
            <li>הקלד את הקוד. הקוד מתחלף כל 3 דקות.</li>
          </ol>
          <button className="link-btn" onClick={() => pairWith('')}>
            חזרה לסריקת QR
          </button>
        </div>
      )}
      {status.status === 'qr' && !status.pairingCode && (
        <form className="row pairing" onSubmit={pair}>
          <span className="muted small">ה-QR לא עובד? קישור עם מספר טלפון:</span>
          <input className="ltr" placeholder="972501234567" value={phone} onChange={(e) => setPhone(e.target.value)} />
          <button className="btn" disabled={busy || !phone.trim()}>
            קבל קוד
          </button>
        </form>
      )}
      {status.status === 'starting' && status.pairingPhone && <p className="muted">מכין קוד קישור למספר {status.pairingPhone}...</p>}
      {status.status === 'starting' && (
        <p className="muted">
          פותח את WhatsApp Web ברקע, זה לוקח כמה שניות...
          {status.loading > 0 && ` (${status.loading}%)`}
        </p>
      )}
      {status.status === 'ready' && (
        <p>
          מחובר בתור <b>{status.me?.name}</b> ({status.me?.number}). הודעות חדשות נקלטות אוטומטית.
        </p>
      )}
      {status.history && (
        <div className="progress">
          <div>
            טוען היסטוריה: {status.history.done}/{status.history.total} צ'אטים
          </div>
          <progress value={status.history.done} max={status.history.total || 1} />
        </div>
      )}
      {status.error && <p className="error-text">{status.error}</p>}
      {status.status === 'error' && (
        <button className="btn" onClick={() => run('/api/restart')}>
          נסה להתחבר שוב
        </button>
      )}
      {status.status === 'ready' && (
        <div className="row">
          <button className="btn" onClick={() => run('/api/history/reload')} disabled={Boolean(status.history)}>
            טען היסטוריה מחדש
          </button>
          <button className="btn danger" onClick={() => run('/api/logout', 'POST', 'לנתק את החשבון מהמערכת?')}>
            התנתק
          </button>
        </div>
      )}
    </div>
  );
}
