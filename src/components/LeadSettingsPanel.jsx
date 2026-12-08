import { useEffect, useState } from 'react';

export default function LeadSettingsPanel({ settings, onSave }) {
  const cfg = settings.leads || {};
  const [rules, setRules] = useState(cfg.sourceRules || []);
  const [sla, setSla] = useState(cfg.slaMinutes ?? 60);

  useEffect(() => setRules(cfg.sourceRules || []), [JSON.stringify(cfg.sourceRules)]);
  useEffect(() => setSla(cfg.slaMinutes ?? 60), [cfg.slaMinutes]);
  const [startDate, setStartDate] = useState(cfg.startDate || '');
  useEffect(() => setStartDate(cfg.startDate || ''), [cfg.startDate]);
  // Midnight of the chosen day in your own time zone, so the server's time zone doesn't matter.
  const saveStart = (d) =>
    save({ startDate: d, startAt: d ? Math.floor(new Date(`${d}T00:00:00`).getTime() / 1000) : null });

  const save = (patch) => onSave({ leads: patch });
  const setRule = (i, k, v) => setRules(rules.map((r, j) => (j === i ? { ...r, [k]: v } : r)));

  return (
    <div className="card">
      <h2>הגדרות לידים</h2>
      <label className="field">
        מתי ליצור ליד אוטומטית
        <select value={cfg.autoCreate || 'matches'} onChange={(e) => save({ autoCreate: e.target.value })}>
          <option value="matches">הודעה פרטית עם טקסט חיפוש או טקסט מודעה</option>
          <option value="all">כל איש קשר חדש שכותב לי בפרטי</option>
          <option value="off">לא ליצור אוטומטית</option>
        </select>
      </label>

      <label className="field">
        תאריך התחלה ללידים (רק הודעות מהתאריך הזה והלאה ייצרו ליד)
        <div className="row">
          <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          <button className="btn primary" disabled={startDate === (cfg.startDate || '')} onClick={() => saveStart(startDate)}>
            שמור
          </button>
          {cfg.startDate && (
            <button className="btn" onClick={() => saveStart('')}>
              בלי הגבלה
            </button>
          )}
        </div>
        <small className="muted">
          שינוי התאריך בונה מחדש את רשימת הלידים. לידים שעבדת עליהם (הערה, סטטוס, פגישה) לא נמחקים.
        </small>
      </label>

      <h3>זיהוי מודעות אינסטגרם</h3>
      <p className="muted">
        במודעת "שליחת הודעה בוואטסאפ" יש טקסט מוכן מראש שהלקוח שולח. רשום אותו כאן, וכל ליד שמגיע איתו יסומן במקור ובקמפיין
        שהגדרת.
      </p>
      {rules.map((r, i) => (
        <div key={i} className="rule">
          <input placeholder="הטקסט מהמודעה" value={r.text} onChange={(e) => setRule(i, 'text', e.target.value)} />
          <div className="row">
            <input placeholder="מקור" value={r.source} onChange={(e) => setRule(i, 'source', e.target.value)} />
            <input placeholder="קמפיין" value={r.campaign} onChange={(e) => setRule(i, 'campaign', e.target.value)} />
            <button className="btn" onClick={() => setRules(rules.filter((_, j) => j !== i))} title="הסר">
              ✕
            </button>
          </div>
        </div>
      ))}
      <div className="row">
        <button className="btn" onClick={() => setRules([...rules, { text: '', source: 'אינסטגרם', campaign: '' }])}>
          + מודעה
        </button>
        <button className="btn primary" onClick={() => save({ sourceRules: rules })}>
          שמור
        </button>
      </div>

      <label className="field">
        להתריע על ליד שמחכה למענה יותר מ (דקות)
        <div className="row">
          <input type="number" min="0" value={sla} onChange={(e) => setSla(e.target.value)} />
          <button className="btn" disabled={Number(sla) === cfg.slaMinutes} onClick={() => save({ slaMinutes: sla })}>
            שמור
          </button>
        </div>
      </label>
    </div>
  );
}
