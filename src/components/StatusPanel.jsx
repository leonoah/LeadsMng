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
