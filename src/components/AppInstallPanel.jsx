import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { disablePush, enablePush, isIos, isStandalone, pushEnabled, pushSupported } from '../pwa.js';

/** Settings card: install on the phone and turn on notifications + the red number on the icon. */
export default function AppInstallPanel() {
  const [installEvent, setInstallEvent] = useState(null);
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const standalone = isStandalone();

  useEffect(() => {
    pushEnabled().then(setOn).catch(() => {});
    const onPrompt = (e) => {
      e.preventDefault();
      setInstallEvent(e);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    return () => window.removeEventListener('beforeinstallprompt', onPrompt);
  }, []);

  async function run(fn, okText) {
    setBusy(true);
    setMsg('');
    try {
      await fn();
      setMsg(okText);
    } catch (e) {
      setMsg(e.message);
    } finally {
      setBusy(false);
      pushEnabled().then(setOn).catch(() => {});
    }
  }

  return (
    <section className="card">
      <h3>📱 אפליקציה בנייד</h3>
      {standalone ? (
        <p className="muted">האפליקציה מותקנת ופתוחה ממסך הבית.</p>
      ) : installEvent ? (
        <button className="btn primary" onClick={() => installEvent.prompt().then(() => setInstallEvent(null))}>
          התקנה על המכשיר
        </button>
      ) : isIos() ? (
        <ol className="steps">
          <li>פותחים את האתר ב־Safari.</li>
          <li>לוחצים על כפתור השיתוף (ריבוע עם חץ למעלה).</li>
          <li>בוחרים "הוספה למסך הבית" ולוחצים "הוסף".</li>
          <li>פותחים את LeadsMng ממסך הבית וחוזרים לכאן כדי להפעיל התראות.</li>
        </ol>
      ) : (
        <p className="muted">באנדרואיד: בתפריט של Chrome (שלוש הנקודות) בוחרים "התקנת אפליקציה" או "הוספה למסך הבית".</p>
      )}

      <h4>התראות ומונה הודעות חדשות</h4>
      <p className="muted">
        עיגול אדום עם מספר ההודעות החדשות יופיע על אייקון האפליקציה, ותקבל התראה על כל הודעה פרטית חדשה, גם כשהאפליקציה סגורה.
      </p>
      {!pushSupported() && isIos() && !standalone ? (
        <p className="muted">באייפון אפשר להפעיל התראות רק אחרי ההתקנה למסך הבית.</p>
      ) : on ? (
        <div className="row-actions">
          <span className="push-on">✓ פעיל במכשיר הזה</span>
          <button className="btn" disabled={busy} onClick={() => run(() => api('/api/push/test', { method: 'POST' }), 'נשלחה התראת בדיקה.')}>
            שלח התראת בדיקה
          </button>
          <button className="btn" disabled={busy} onClick={() => run(disablePush, 'ההתראות כובו במכשיר הזה.')}>
            כיבוי
          </button>
        </div>
      ) : (
        <button className="btn primary" disabled={busy} onClick={() => run(enablePush, 'ההתראות הופעלו ✅')}>
          הפעלת התראות ומונה על האייקון
        </button>
      )}
      {msg && <p className="muted">{msg}</p>}
    </section>
  );
}
