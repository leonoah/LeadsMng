import { useEffect, useState } from 'react';

export default function AutoReplyPanel({ settings, onSave }) {
  const cfg = settings.autoReply || {};
  const [message, setMessage] = useState(cfg.message || '');
  const [cooldown, setCooldown] = useState(cfg.cooldownHours ?? 24);

  useEffect(() => setMessage(cfg.message || ''), [cfg.message]);
  useEffect(() => setCooldown(cfg.cooldownHours ?? 24), [cfg.cooldownHours]);

  const save = (patch) => onSave({ autoReply: patch });
  const dirty = message !== (cfg.message || '') || Number(cooldown) !== cfg.cooldownHours;
  const noTerms = cfg.trigger !== 'all' && !settings.terms.length;

  function toggle(e) {
    const enabled = e.target.checked;
    if (
      enabled &&
      !window.confirm(
        'הפעלת מענה אוטומטי תשלח הודעות מהחשבון שלך.\nשליחה אוטומטית מגדילה את הסיכון שוואטסאפ תחסום את החשבון. להפעיל?',
      )
    )
      return;
    save({ enabled, message, cooldownHours: cooldown });
  }

  return (
    <div className={`card ${cfg.enabled ? 'card-on' : ''}`}>
      <h2>מענה אוטומטי</h2>
      <label className="check switch">
        <input type="checkbox" checked={Boolean(cfg.enabled)} onChange={toggle} />
        <b>{cfg.enabled ? 'פעיל' : 'כבוי'}</b>
      </label>

      <label className="field">
        למה לענות
        <select value={cfg.trigger || 'matches'} onChange={(e) => save({ trigger: e.target.value })}>
          <option value="matches">רק להודעות שמכילות טקסט חיפוש</option>
          <option value="all">לכל הודעה נכנסת</option>
        </select>
      </label>
      {noTerms && <p className="error-text">אין עדיין טקסט חיפוש, ולכן לא תישלח אף תשובה.</p>}

      <label className="field">
        טקסט התשובה
        <textarea rows={4} value={message} onChange={(e) => setMessage(e.target.value)} />
      </label>
      <p className="muted">
        אפשר להשתמש ב-<code>{'{name}'}</code> לשם השולח וב-<code>{'{number}'}</code> למספר שלו.
      </p>

      <label className="field">
        לא לענות שוב לאותו צ'אט במשך (שעות)
        <input type="number" min="0" max="720" value={cooldown} onChange={(e) => setCooldown(e.target.value)} />
      </label>

      <label className="check">
        <input type="checkbox" checked={Boolean(cfg.includeGroups)} onChange={(e) => save({ includeGroups: e.target.checked })} />
        לענות גם בקבוצות (לא מומלץ)
      </label>

      <button className="btn primary" disabled={!dirty} onClick={() => save({ message, cooldownHours: cooldown })}>
        שמור
      </button>
      <p className="muted">
        המערכת עונה רק להודעות חדשות שנכנסות בזמן שהיא פועלת, אף פעם לא להודעות שלך ולא להודעות ישנות.
      </p>
    </div>
  );
}
