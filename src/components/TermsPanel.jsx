import { useEffect, useState } from 'react';
import { apiHref } from '../api.js';

export default function TermsPanel({ settings, onSave, matchCount }) {
  const [input, setInput] = useState('');
  const [history, setHistory] = useState(settings.historyPerChat);

  useEffect(() => setHistory(settings.historyPerChat), [settings.historyPerChat]);

  function add(e) {
    e.preventDefault();
    const parts = input.split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
    if (!parts.length) return;
    onSave({ terms: [...settings.terms, ...parts] });
    setInput('');
  }

  function remove(term) {
    onSave({ terms: settings.terms.filter((t) => t !== term) });
  }

  return (
    <div className="card">
      <h2>טקסט חיפוש</h2>
      <p className="muted">הודעה תופיע ב"הודעות שנמצאו" אם היא מכילה לפחות אחד מהטקסטים (בלי תלות באותיות גדולות/קטנות).</p>
      <form onSubmit={add} className="row">
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder='לדוגמה: מחיר, הצעת מחיר, ליד' />
        <button className="btn primary" type="submit">
          הוסף
        </button>
      </form>
      <div className="chips">
        {settings.terms.map((t) => (
          <span key={t} className="chip">
            {t}
            <button onClick={() => remove(t)} title="הסר">
              ×
            </button>
          </span>
        ))}
        {!settings.terms.length && <span className="muted">עדיין לא הוגדר טקסט חיפוש</span>}
      </div>
      {settings.terms.length > 0 && <p className="muted">{matchCount} הודעות תואמות</p>}

      <hr />
      <h3>הגדרות</h3>
      <label className="check">
        <input
          type="checkbox"
          checked={settings.autoExcel}
          onChange={(e) => onSave({ autoExcel: e.target.checked })}
        />
        <span>
          עדכן אוטומטית קובץ אקסל עם ההודעות שנמצאו
          <br />
          <code>data/matches.xlsx</code>
        </span>
      </label>
      {settings.autoExcel && (
        <a className="link" href={apiHref('/api/auto-excel')}>
          הורד את הקובץ המתעדכן
        </a>
      )}
      <label className="check">
        <input
          type="checkbox"
          checked={settings.includeGroups}
          onChange={(e) => onSave({ includeGroups: e.target.checked })}
        />
        כולל הודעות מקבוצות
      </label>
      <label className="field">
        כמה הודעות אחרונות לטעון מכל צ'אט בהתחברות
        <div className="row">
          <input type="number" min="0" max="5000" value={history} onChange={(e) => setHistory(e.target.value)} />
          <button className="btn" onClick={() => onSave({ historyPerChat: history })} disabled={Number(history) === settings.historyPerChat}>
            שמור
          </button>
        </div>
      </label>
    </div>
  );
}
