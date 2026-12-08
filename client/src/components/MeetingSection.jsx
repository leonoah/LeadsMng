import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { fmtDateTime, toLocalInput, fromLocalInput } from '../leadUtils.js';

const fmtTime = new Intl.DateTimeFormat('he-IL', { hour: '2-digit', minute: '2-digit' });

function defaultStart() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(10, 0, 0, 0);
  return Math.floor(d.getTime() / 1000);
}

export default function MeetingSection({ lead, settings, google, onLead }) {
  const cfg = settings.calendar || {};
  const [open, setOpen] = useState(false);
  const [start, setStart] = useState(defaultStart());
  const [duration, setDuration] = useState(cfg.durationMinutes || 30);
  const [confirm, setConfirm] = useState(cfg.sendConfirmation ?? true);
  const [dayEvents, setDayEvents] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const url = `/api/leads/${encodeURIComponent(lead.id)}/meeting`;

  // Show what is already in the calendar on the chosen day.
  useEffect(() => {
    if (!open || !google.connected || !start) return;
    const d = new Date(start * 1000);
    d.setHours(0, 0, 0, 0);
    const from = Math.floor(d.getTime() / 1000);
    api(`/api/calendar/events?from=${from}&to=${from + 86400}`)
      .then(setDayEvents)
      .catch((e) => setDayEvents({ error: e.message }));
  }, [open, google.connected, new Date(start * 1000).toDateString()]);

  const end = start + duration * 60;
  const clash = Array.isArray(dayEvents) && dayEvents.find((e) => !e.allDay && e.start < end && e.end > start);

  async function book() {
    setBusy(true);
    setMsg('');
    try {
      const r = await api(url, { method: 'POST', body: { start, durationMinutes: duration, sendConfirmation: confirm } });
      onLead(r.lead);
      setOpen(false);
      if (r.confirmation && !r.confirmation.ok) setMsg(`הפגישה נקבעה, אבל האישור בוואטסאפ לא נשלח: ${r.confirmation.error}`);
      else setMsg(r.confirmation ? 'הפגישה נקבעה ונשלח אישור בוואטסאפ ✅' : 'הפגישה נקבעה ✅');
    } catch (e) {
      setMsg(`שגיאה: ${e.message}`);
    } finally {
      setBusy(false);
    }
  }

  async function cancel() {
    if (!window.confirm('לבטל את הפגישה ולמחוק אותה מהיומן? (הלקוח לא מקבל הודעה)')) return;
    setBusy(true);
    try {
      onLead(await api(url, { method: 'DELETE' }));
      setMsg('הפגישה בוטלה');
    } catch (e) {
      setMsg(`שגיאה: ${e.message}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="meeting">
      <h3>פגישה</h3>
      {lead.meeting?.start && !open && (
        <div className="meeting-box">
          📅 <b>{fmtDateTime.format(new Date(lead.meeting.start * 1000))}</b>
          {lead.meeting.reminded && <span className="muted small"> · נשלחה תזכורת</span>}
          <div className="row">
            {lead.meeting.htmlLink && (
              <a className="link" href={lead.meeting.htmlLink} target="_blank" rel="noreferrer">
                פתח ביומן
              </a>
            )}
            {lead.meeting.meetLink && (
              <a className="link" href={lead.meeting.meetLink} target="_blank" rel="noreferrer">
                Meet
              </a>
            )}
            <button className="link-btn" onClick={() => setOpen(true)} disabled={!google.connected}>
              שנה מועד
            </button>
            <button className="link-btn danger-text" onClick={cancel} disabled={busy || !google.connected}>
              בטל פגישה
            </button>
          </div>
        </div>
      )}

      {!google.connected ? (
        <p className="muted">כדי לקבוע פגישות, חבר את יומן Google בהגדרות.</p>
      ) : !open ? (
        !lead.meeting?.start && (
          <button className="btn primary" onClick={() => setOpen(true)}>
            📅 קבע פגישה
          </button>
        )
      ) : (
        <div className="meeting-form">
          <div className="grid2">
            <label className="field">
              מועד
              <input type="datetime-local" value={toLocalInput(start)} onChange={(e) => setStart(fromLocalInput(e.target.value))} />
            </label>
            <label className="field">
              משך (דקות)
              <input type="number" min="5" step="5" value={duration} onChange={(e) => setDuration(Number(e.target.value))} />
            </label>
          </div>
          {Array.isArray(dayEvents) && (
            <div className="day-events">
              <b className="small">ביומן באותו יום:</b>
              {!dayEvents.length && <span className="muted small"> פנוי</span>}
              {dayEvents.map((e) => (
                <div key={e.id} className={`small ${!e.allDay && e.start < end && e.end > start ? 'error-text' : 'muted'}`}>
                  {e.allDay ? 'כל היום' : `${fmtTime.format(new Date(e.start * 1000))}–${fmtTime.format(new Date(e.end * 1000))}`} · {e.title}
                </div>
              ))}
            </div>
          )}
          {dayEvents?.error && <p className="error-text small">{dayEvents.error}</p>}
          {clash && <p className="error-text small">⚠️ מתנגש עם "{clash.title}"</p>}
          <label className="check">
            <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />
            לשלוח ללקוח אישור בוואטסאפ
          </label>
          <div className="row">
            <button className="btn primary" onClick={book} disabled={busy || !start}>
              {busy ? 'קובע...' : 'קבע ביומן'}
            </button>
            <button className="btn" onClick={() => setOpen(false)}>
              ביטול
            </button>
          </div>
        </div>
      )}
      {msg && <p className="small">{msg}</p>}
    </div>
  );
}
