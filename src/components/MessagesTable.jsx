import { useEffect, useState } from 'react';
import { formatPhone } from '../leadUtils.js';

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
