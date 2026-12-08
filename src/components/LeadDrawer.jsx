import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import MeetingSection from './MeetingSection.jsx';
import { fmtDateTime, toLocalInput, fromLocalInput, waLink, leadFlags, timeAgo, formatPhone } from '../leadUtils.js';

export default function LeadDrawer({ id, statuses, settings, google, onClose, onChange, onRemoved }) {
  const [data, setData] = useState(null);
  const [note, setNote] = useState('');
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const chatRef = useRef(null);
  const url = `/api/leads/${encodeURIComponent(id)}`;

  async function load() {
    try {
      setData(await api(url));
    } catch (e) {
      alert(e.message);
      onClose();
    }
  }

  useEffect(() => {
    load();
    const t = setInterval(load, 10000); // keep the conversation fresh
    return () => clearInterval(t);
  }, [id]);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (chatRef.current) chatRef.current.scrollTop = chatRef.current.scrollHeight;
  }, [data?.messages?.length]);

  async function patch(body) {
    const lead = await api(url, { method: 'PATCH', body });
    setData((d) => ({ ...d, lead }));
    onChange(lead);
  }

  async function addNote(e) {
    e.preventDefault();
    if (!note.trim()) return;
    const lead = await api(`${url}/notes`, { method: 'POST', body: { text: note } });
    setNote('');
    setData((d) => ({ ...d, lead }));
    onChange(lead);
  }

  async function delNote(at) {
    const lead = await api(`${url}/notes/${at}`, { method: 'DELETE' });
    setData((d) => ({ ...d, lead }));
    onChange(lead);
  }

  async function send(e) {
    e.preventDefault();
    if (!reply.trim()) return;
    setBusy(true);
    try {
      await api(`${url}/send`, { method: 'POST', body: { text: reply } });
      setReply('');
      setTimeout(load, 1500);
    } catch (err) {
      alert(`השליחה נכשלה: ${err.message}`);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!window.confirm('למחוק את הליד? ההודעות עצמן לא יימחקו.')) return;
    await api(url, { method: 'DELETE' });
    onRemoved?.(id);
    onClose();
  }

  const lead = data?.lead;
  const flags = lead ? leadFlags(lead, settings.leads?.slaMinutes ?? 60) : {};

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer" onClick={(e) => e.stopPropagation()}>
        {!lead ? (
          <p className="muted">טוען...</p>
        ) : (
          <>
            <div className="drawer-head">
              <div className="lead-head">
                <input
                  key={lead.name}
                  className="title-input"
                  defaultValue={lead.name}
                  placeholder="✎ הוסף שם ללקוח"
                  title="לחץ כדי לערוך את השם"
                  onBlur={(e) => e.target.value.trim() !== (lead.name || '') && patch({ name: e.target.value.trim() })}
                  onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                />
                <div className="lead-sub">
                  {lead.numberResolved === false ? (
                    <span className="muted small">מספר הטלפון עוד לא זוהה (וואטסאפ מסתיר אותו). הוא יתעדכן כשהמערכת מחוברת.</span>
                  ) : (
                    <a className="ltr link" href={waLink(lead.number)} target="_blank" rel="noreferrer">
                      📞 {formatPhone(lead.number)}
                    </a>
                  )}
                  {lead.profileName && lead.profileName !== lead.name && (
                    <span className="muted small">שם בפרופיל וואטסאפ: {lead.profileName}</span>
                  )}
                </div>
              </div>
              <button className="btn" onClick={onClose}>
                ✕
              </button>
            </div>

            {flags.waitingSince && (
              <div className={`flag ${flags.overdue ? 'bad' : ''}`}>⏳ מחכה למענה {timeAgo(flags.waitingSince)}</div>
            )}

            <div className="grid2">
              <label className="field">
                סטטוס
                <select value={lead.status} onChange={(e) => patch({ status: e.target.value })}>
                  {statuses.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                לחזור אליו ב
                <input
                  type="datetime-local"
                  value={toLocalInput(lead.followUpAt)}
                  onChange={(e) => patch({ followUpAt: fromLocalInput(e.target.value) })}
                />
              </label>
              <label className="field">
                מקור
                <input defaultValue={lead.source} onBlur={(e) => e.target.value !== lead.source && patch({ source: e.target.value })} />
              </label>
              <label className="field">
                קמפיין
                <input defaultValue={lead.campaign} onBlur={(e) => e.target.value !== lead.campaign && patch({ campaign: e.target.value })} />
              </label>
            </div>
            <p className="muted small">פנייה ראשונה: {fmtDateTime.format(new Date(lead.createdAt * 1000))}</p>

            <MeetingSection
              lead={lead}
              settings={settings}
              google={google}
              onLead={(l) => {
                setData((d) => ({ ...d, lead: l }));
                onChange(l);
              }}
            />

            <h3>הערות</h3>
            <form className="row" onSubmit={addNote}>
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="הוסף הערה..." />
              <button className="btn primary">הוסף</button>
            </form>
            <ul className="notes">
              {lead.notes.map((n) => (
                <li key={n.at}>
                  <span className="muted small">{fmtDateTime.format(new Date(n.at * 1000))}</span>
                  <div>{n.text}</div>
                  <button className="link-btn" onClick={() => delNote(n.at)}>
                    מחק
                  </button>
                </li>
              ))}
            </ul>

            <h3>שיחה</h3>
            <div className="chat" ref={chatRef}>
              {data.messages.map((m) => (
                <div key={m.id} className={`bubble ${m.fromMe ? 'me' : ''}`}>
                  <div>{m.body || <span className="muted">[{m.type}]</span>}</div>
                  <small className="muted">{fmtDateTime.format(new Date(m.timestamp * 1000))}</small>
                </div>
              ))}
              {!data.messages.length && <p className="muted">אין הודעות שמורות.</p>}
            </div>
            <form className="row" onSubmit={send}>
              <input value={reply} onChange={(e) => setReply(e.target.value)} placeholder="כתוב תשובה בוואטסאפ..." />
              <button className="btn primary" disabled={busy}>
                שלח
              </button>
            </form>

            <button className="link-btn danger-text" onClick={remove}>
              מחק ליד
            </button>
          </>
        )}
      </aside>
    </div>
  );
}
