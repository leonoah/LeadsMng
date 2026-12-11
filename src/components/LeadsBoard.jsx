import { useEffect, useMemo, useState } from 'react';
import { api, apiHref } from '../api.js';
import { STATUS_COLORS, leadFlags, timeAgo, fmtDateTime, formatPhone, leadTitle } from '../leadUtils.js';
import LeadDrawer from './LeadDrawer.jsx';
import useIsMobile from '../useIsMobile.js';

export default function LeadsBoard({ leads, statuses, settings, google, onChange, onRemove, initialSelected = null, unread = {}, onOpen, messages = [] }) {
  const mobile = useIsMobile();
  const [statusFilter, setStatusFilter] = useState('all');
  const [q, setQ] = useState('');
  const [onlyAttention, setOnlyAttention] = useState(false);
  const [selected, setSelected] = useState(initialSelected);
  const [dragOver, setDragOver] = useState(null);
  const [, tick] = useState(0);

  useEffect(() => {
    if (selected) onOpen?.(selected);
  }, [selected, unread[selected]]);
  const sla = settings.leads?.slaMinutes ?? 60;

  async function removeLead(e, lead) {
    e.stopPropagation();
    if (!window.confirm(`למחוק את הליד ${leadTitle(lead)}? ההודעות עצמן לא יימחקו.`)) return;
    try {
      await api(`/api/leads/${encodeURIComponent(lead.id)}`, { method: 'DELETE' });
      onRemove?.(lead.id);
    } catch (err) {
      alert(err.message);
    }
  }

  // Re-render every minute so "waiting" times and flags stay current.
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 60000);
    return () => clearInterval(t);
  }, []);

  const rows = useMemo(() => {
    const query = q.trim().toLowerCase();
    return leads
      .map((l) => ({ ...l, ...leadFlags(l, sla) }))
      .filter((l) => {
        if (onlyAttention && !l.overdue && !l.followUpDue) return false;
        if (!query) return true;
        return `${l.name} ${l.profileName || ''} ${l.number} ${formatPhone(l.number)} ${l.campaign} ${l.source} ${l.firstMessage}`.toLowerCase().includes(query);
      });
  }, [leads, q, onlyAttention, sla]);

  const attention = useMemo(
    () => leads.filter((l) => {
      const f = leadFlags(l, sla);
      return f.overdue || f.followUpDue;
    }).length,
    [leads, sla],
  );

  async function move(id, status) {
    onChange({ id, status }); // optimistic
    try {
      onChange(await api(`/api/leads/${encodeURIComponent(id)}`, { method: 'PATCH', body: { status } }));
    } catch (e) {
      alert(e.message);
    }
  }

  // Newest message per chat, for the WhatsApp-style preview line on phones.
  const lastByChat = useMemo(() => {
    const out = {};
    for (const m of messages) if (!out[m.chatId] || m.timestamp > out[m.chatId].timestamp) out[m.chatId] = m;
    return out;
  }, [messages]);

  async function rescan() {
    await api('/api/leads/rescan', { method: 'POST' });
  }

  const drawer = selected && (
    <LeadDrawer
      id={selected}
      statuses={statuses}
      settings={settings}
      google={google}
      onClose={() => setSelected(null)}
      onChange={onChange}
      onRemoved={(id) => {
        setSelected(null);
        onRemove?.(id);
      }}
    />
  );

  if (mobile) {
    const statusLabel = Object.fromEntries(statuses.map((s) => [s.id, s.label]));
    const list = rows
      .filter((l) => statusFilter === 'all' || l.status === statusFilter)
      .map((l) => ({ ...l, last: lastByChat[l.id] }))
      .sort((a, b) => (unread[b.id] ? 1 : 0) - (unread[a.id] ? 1 : 0) || (b.last?.timestamp || b.createdAt) - (a.last?.timestamp || a.createdAt));
    const chip = (id, label, count, color) => (
      <button key={id} className={`chip ${statusFilter === id ? 'active' : ''}`} onClick={() => setStatusFilter(id)} style={color ? { '--chip': color } : undefined}>
        {label} <span className="chip-count">{count}</span>
      </button>
    );
    return (
      <div className="m-leads">
        <div className="m-search">
          <input type="search" placeholder="🔍 חיפוש ליד" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="m-chips">
          {chip('all', 'הכל', rows.length)}
          <button className={`chip warn ${onlyAttention ? 'active' : ''}`} onClick={() => setOnlyAttention((v) => !v)}>
            ⏳ דורשים טיפול <span className="chip-count">{attention}</span>
          </button>
          {statuses.map((s) => chip(s.id, s.label, rows.filter((l) => l.status === s.id).length, STATUS_COLORS[s.id]))}
        </div>

        {!list.length && <div className="empty">{leads.length ? 'אין לידים שמתאימים לסינון.' : 'עדיין אין לידים. ליד נוצר אוטומטית כשמגיעה הודעה פרטית שמכילה טקסט חיפוש.'}</div>}

        <ul className="m-list">
          {list.map((l) => {
            const title = leadTitle(l);
            const n = unread[l.id] || 0;
            const when = l.last?.timestamp || l.createdAt;
            const preview = l.last ? `${l.last.fromMe ? '✓ ' : ''}${l.last.body || '📎'}` : l.firstMessage;
            return (
              <li key={l.id} className={`m-row ${n ? 'unread' : ''}`} onClick={() => setSelected(l.id)}>
                <div className="avatar" style={{ background: STATUS_COLORS[l.status] }}>
                  {(title || '?').trim().charAt(0)}
                </div>
                <div className="m-main">
                  <div className="m-line">
                    <span className="m-name">{title}</span>
                    <span className="m-time">{timeAgo(when)}</span>
                  </div>
                  <div className="m-line">
                    <span className="m-preview">{preview}</span>
                    {n > 0 && <span className="unread-dot">{n}</span>}
                  </div>
                  <div className="m-tags">
                    <span className="m-status" style={{ color: STATUS_COLORS[l.status] }}>● {statusLabel[l.status]}</span>
                    {l.overdue && <span className="m-flag bad">⏳ {timeAgo(l.waitingSince)}</span>}
                    {l.followUpAt && <span className={`m-flag ${l.followUpDue ? 'bad' : ''}`}>🔔 {fmtDateTime.format(new Date(l.followUpAt * 1000))}</span>}
                    {l.meeting?.start && <span className="m-flag">📅 {fmtDateTime.format(new Date(l.meeting.start * 1000))}</span>}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>

        <div className="m-footer">
          <button className="link-btn" onClick={rescan}>סריקת הודעות קיימות</button>
          {leads.length > 0 && <a className="link-btn" href={apiHref('/api/leads/export')}>ייצוא לאקסל</a>}
        </div>
        {drawer}
      </div>
    );
  }

  return (
    <div className="board-page">
      <div className="toolbar board-toolbar">
        <input type="search" placeholder="חיפוש ליד: שם, טלפון, קמפיין..." value={q} onChange={(e) => setQ(e.target.value)} />
        <label className="check">
          <input type="checkbox" checked={onlyAttention} onChange={(e) => setOnlyAttention(e.target.checked)} />
          רק לידים שדורשים טיפול
          {attention > 0 && <span className="badge alert-badge">{attention}</span>}
        </label>
        <button className="btn" onClick={rescan} title="יוצר לידים מהודעות שכבר נשמרו, לפי ההגדרות הנוכחיות">
          סרוק הודעות קיימות
        </button>
        <a className={`btn primary ${leads.length ? '' : 'disabled'}`} href={apiHref('/api/leads/export')}>
          ⬇ ייצוא לידים לאקסל
        </a>
      </div>

      {!leads.length && (
        <div className="empty">
          עדיין אין לידים. ליד נוצר אוטומטית כשמגיעה הודעה פרטית שמכילה טקסט חיפוש או טקסט של מודעה (בהגדרות).
        </div>
      )}

      <div className="board">
        {statuses.map((s) => {
          const col = rows.filter((l) => l.status === s.id);
          return (
            <div
              key={s.id}
              className={`column ${dragOver === s.id ? 'drag-over' : ''}`}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(s.id);
              }}
              onDragLeave={() => setDragOver(null)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(null);
                const id = e.dataTransfer.getData('text/plain');
                if (id) move(id, s.id);
              }}
            >
              <div className="column-head" style={{ borderTopColor: STATUS_COLORS[s.id] }}>
                {s.label} <span className="badge">{col.length}</span>
              </div>
              {col.map((l) => (
                <div
                  key={l.id}
                  className={`lead-card ${l.overdue ? 'overdue' : ''} ${unread[l.id] ? 'has-unread' : ''}`}
                  draggable
                  onDragStart={(e) => e.dataTransfer.setData('text/plain', l.id)}
                  onClick={() => setSelected(l.id)}
                >
                  <div className="lead-top">
                    <div className="lead-name">{leadTitle(l)}</div>
                    {unread[l.id] > 0 && <span className="unread-dot" title="הודעות חדשות">{unread[l.id]}</span>}
                    <button className="trash-btn" title="מחק ליד" aria-label="מחק ליד" onClick={(e) => removeLead(e, l)}>
                      🗑
                    </button>
                  </div>
                  {(l.name || l.profileName) && l.numberResolved !== false && <div className="muted ltr">{formatPhone(l.number)}</div>}
                  <div className="tags">
                    <span className="tag">{l.source}</span>
                    {l.campaign && <span className="tag">{l.campaign}</span>}
                    {l.offTerms && (
                      <span className="tag warn" title="לא תואם למילות החיפוש הנוכחיות, נשמר כי עבדת עליו (הערה, סטטוס, פגישה או שם)">
                        לא תואם לחיפוש
                      </span>
                    )}
                  </div>
                  {l.waitingSince && (
                    <div className={l.overdue ? 'flag bad' : 'flag'}>⏳ מחכה למענה {timeAgo(l.waitingSince)}</div>
                  )}
                  {l.followUpAt && (
                    <div className={l.followUpDue ? 'flag bad' : 'flag'}>🔔 לחזור: {fmtDateTime.format(new Date(l.followUpAt * 1000))}</div>
                  )}
                  {l.meeting?.start && <div className="flag">📅 {fmtDateTime.format(new Date(l.meeting.start * 1000))}</div>}
                  <div className="muted small">נכנס {timeAgo(l.createdAt)}</div>
                </div>
              ))}
            </div>
          );
        })}
      </div>

      {drawer}
    </div>
  );
}
