import { useEffect, useMemo, useState } from 'react';
import { formatPhone, timeAgo } from '../leadUtils.js';
import useIsMobile from '../useIsMobile.js';

const PAGE = 200;

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function Highlight({ text, terms }) {
  if (!terms?.length || !text) return text || null;
  const re = new RegExp(`(${terms.map(escapeRegExp).join('|')})`, 'gi');
  const lower = terms.map((t) => t.toLowerCase());
  return text.split(re).map((part, i) => (lower.includes(part.toLowerCase()) ? <mark key={i}>{part}</mark> : part));
}

const fmt = new Intl.DateTimeFormat('he-IL', { dateStyle: 'short', timeStyle: 'short' });

export default function MessagesTable({ rows, terms, leadIds, onAddLead, onOpenChat, unread = {} }) {
  const [limit, setLimit] = useState(PAGE);
  useEffect(() => setLimit(PAGE), [rows.length === 0]);
  const mobile = useIsMobile();

  // On phones: one row per conversation, like the WhatsApp chat list.
  const convos = useMemo(() => {
    if (!mobile) return [];
    const by = new Map();
    for (const m of rows) {
      const c = by.get(m.chatId);
      if (!c) by.set(m.chatId, { last: m, count: 1 });
      else {
        c.count++;
        if (m.timestamp > c.last.timestamp) c.last = m;
      }
    }
    return [...by.values()].sort((a, b) => (unread[b.last.chatId] ? 1 : 0) - (unread[a.last.chatId] ? 1 : 0) || b.last.timestamp - a.last.timestamp);
  }, [rows, mobile, unread]);

  if (mobile) {
    if (!convos.length) return <div className="empty">אין הודעות להצגה.</div>;
    return (
      <ul className="m-list">
        {convos.slice(0, limit).map(({ last: m, count }) => {
          const n = unread[m.chatId] || 0;
          const name = m.chatName || formatPhone(m.senderNumber);
          return (
            <li key={m.chatId} className={`m-row ${n ? 'unread' : ''}`} onClick={() => onOpenChat?.(m.chatId)}>
              <div className={`avatar ${leadIds?.has(m.chatId) ? 'lead' : ''}`}>{m.isGroup ? '👥' : (name || '?').trim().charAt(0)}</div>
              <div className="m-main">
                <div className="m-line">
                  <span className="m-name">{name}</span>
                  <span className="m-time">{timeAgo(m.timestamp)}</span>
                </div>
                <div className="m-line">
                  <span className="m-preview">
                    {m.fromMe ? '✓ ' : m.isGroup && m.senderName ? `${m.senderName}: ` : ''}
                    {m.body ? <Highlight text={m.body} terms={terms} /> : `[${m.type}]`}
                  </span>
                  {n > 0 && <span className="unread-dot">{n}</span>}
                </div>
                <div className="m-tags">
                  {leadIds?.has(m.chatId) ? <span className="m-flag">✓ ליד</span> : null}
                  {count > 1 && <span className="m-flag">{count} הודעות</span>}
                  {onAddLead && !m.isGroup && !leadIds?.has(m.chatId) && (
                    <button
                      className="link-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        onAddLead(m.chatId);
                      }}
                    >
                      + הוסף כליד
                    </button>
                  )}
                </div>
              </div>
            </li>
          );
        })}
        {convos.length > limit && (
          <li className="m-more">
            <button className="btn" onClick={() => setLimit((n) => n + PAGE)}>הצג עוד</button>
          </li>
        )}
      </ul>
    );
  }

  if (!rows.length) return <div className="empty">אין הודעות להצגה.</div>;

  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>תאריך</th>
            <th>צ'אט</th>
            <th>שולח</th>
            <th>הודעה</th>
            {onAddLead && <th>ליד</th>}
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, limit).map((m) => (
            <tr
              key={m.id}
              className={`${m.fromMe ? 'mine' : ''} ${onOpenChat ? 'clickable' : ''}`}
              title={onOpenChat ? 'לחץ כדי לפתוח את השיחה ולענות' : undefined}
              onClick={() => onOpenChat?.(m.chatId)}
            >
              <td className="nowrap">{fmt.format(new Date(m.timestamp * 1000))}</td>
              <td>
                {m.isGroup && <span title="קבוצה">👥 </span>}
                {m.chatName}
                {!m.fromMe && unread[m.chatId] > 0 && <span className="unread-dot" title="הודעות חדשות בשיחה">{unread[m.chatId]}</span>}
              </td>
              <td>
                <div>{m.senderName}</div>
                {!m.fromMe && m.numberResolved !== false && <small className="muted ltr">{formatPhone(m.senderNumber)}</small>}
              </td>
              <td className="body">
                {m.body ? <Highlight text={m.body} terms={terms} /> : <span className="muted">[{m.type}]</span>}
                {m.hasMedia && m.body && <span className="muted"> 📎</span>}
              </td>
              {onAddLead && (
                <td className="nowrap">
                  {m.isGroup ? null : leadIds?.has(m.chatId) ? (
                    <span className="muted small">✓ ליד</span>
                  ) : (
                    <button
                      className="link-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        onAddLead(m.chatId);
                      }}
                    >
                      + הוסף כליד
                    </button>
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length > limit && (
        <button className="btn more" onClick={() => setLimit(limit + PAGE)}>
          הצג עוד ({rows.length - limit} נותרו)
        </button>
      )}
    </div>
  );
}
