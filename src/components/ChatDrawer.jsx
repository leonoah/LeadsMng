import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { fmtDateTime, formatPhone } from '../leadUtils.js';

/** Any WhatsApp conversation (lead or not): its history and a reply box. */
export default function ChatDrawer({ chatId, messages, isLead, onAddLead, onOpenLead, onClose }) {
  const [history, setHistory] = useState([]);
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const chatRef = useRef(null);

  useEffect(() => {
    api(`/api/chats/${encodeURIComponent(chatId)}/messages`).then(setHistory).catch(() => setHistory([]));
  }, [chatId]);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Saved history plus whatever arrived live since the drawer opened.
  const rows = useMemo(() => {
    const byId = new Map(history.map((m) => [m.id, m]));
    for (const m of messages) if (m.chatId === chatId) byId.set(m.id, m);
    return [...byId.values()].sort((a, b) => a.timestamp - b.timestamp);
  }, [history, messages, chatId]);

  useEffect(() => {
    if (chatRef.current) chatRef.current.scrollTop = chatRef.current.scrollHeight;
  }, [rows.length]);

  const last = rows[rows.length - 1];
  const incoming = [...rows].reverse().find((m) => !m.fromMe);
  const title = last?.chatName || incoming?.senderName || chatId.split('@')[0];
  const isGroup = last?.isGroup;
  const phone = incoming && incoming.numberResolved !== false ? formatPhone(incoming.senderNumber) : '';

  async function send(e) {
    e.preventDefault();
    if (!reply.trim()) return;
    setBusy(true);
    try {
      await api(`/api/chats/${encodeURIComponent(chatId)}/send`, { method: 'POST', body: { text: reply } });
      setReply('');
    } catch (err) {
      alert(`השליחה נכשלה: ${err.message}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer chat-drawer" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-head">
          <div>
            <h2>
              {isGroup && '👥 '}
              {title}
            </h2>
            {phone && !isGroup && <small className="muted ltr">{phone}</small>}
          </div>
          <button className="btn" onClick={onClose}>
            סגור
          </button>
        </div>

        {!isGroup && (
          <div className="row">
            {isLead ? (
              <button className="btn" onClick={onOpenLead}>
                פתח את כרטיס הליד
              </button>
            ) : (
              <button className="btn" onClick={onAddLead}>
                + הוסף כליד
              </button>
            )}
          </div>
        )}

        <div className="chat" ref={chatRef}>
          {rows.map((m) => (
            <div key={m.id} className={`bubble ${m.fromMe ? 'me' : ''}`}>
              {isGroup && !m.fromMe && <small className="muted">{m.senderName}</small>}
              <div>{m.body || <span className="muted">[{m.type}]</span>}</div>
              <small className="muted">{fmtDateTime.format(new Date(m.timestamp * 1000))}</small>
            </div>
          ))}
          {!rows.length && <p className="muted">אין הודעות שמורות.</p>}
        </div>
        <form className="row" onSubmit={send}>
          <input value={reply} onChange={(e) => setReply(e.target.value)} placeholder="כתוב הודעה בוואטסאפ..." autoFocus />
          <button className="btn primary" disabled={busy}>
            שלח
          </button>
        </form>
      </aside>
    </div>
  );
}
