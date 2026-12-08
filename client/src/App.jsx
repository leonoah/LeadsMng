import { useEffect, useMemo, useState } from 'react';
import { io } from 'socket.io-client';
import { api, exportUrl } from './api.js';
import { filterMessages } from '../../server/src/matcher.js';
import StatusPanel from './components/StatusPanel.jsx';
import TermsPanel from './components/TermsPanel.jsx';
import MessagesTable from './components/MessagesTable.jsx';
import AutoReplyPanel from './components/AutoReplyPanel.jsx';
import AutoReplyLog from './components/AutoReplyLog.jsx';

export default function App() {
  const [status, setStatus] = useState({ status: 'starting' });
  const [settings, setSettings] = useState({ terms: [], historyPerChat: 50, includeGroups: true, autoExcel: true });
  const [messages, setMessages] = useState([]);
  const [chats, setChats] = useState([]);
  const [tab, setTab] = useState('matches');
  const [q, setQ] = useState('');
  const [chatId, setChatId] = useState('');
  const [error, setError] = useState('');
  const [replies, setReplies] = useState([]);

  async function loadAll() {
    try {
      const [s, m, c, r] = await Promise.all([
        api('/api/settings'),
        api('/api/messages'),
        api('/api/chats'),
        api('/api/auto-replies'),
      ]);
      setSettings(s);
      setReplies(r);
      setMessages(m.messages);
      setChats(c);
      setError('');
    } catch (e) {
      setError(`אין חיבור לשרת: ${e.message}`);
    }
  }

  useEffect(() => {
    loadAll();
    const socket = io();
    socket.on('status', setStatus);
    socket.on('settings', setSettings);
    socket.on('reload', loadAll);
    socket.on('message', (m) =>
      setMessages((prev) => [m, ...prev.filter((x) => x.id !== m.id)].sort((a, b) => b.timestamp - a.timestamp)),
    );
    socket.on('auto-reply', (r) => setReplies((prev) => [r, ...prev].slice(0, 200)));
    socket.on('connect', () => setError(''));
    socket.on('connect_error', () => setError('אין חיבור לשרת. האם השרת רץ? (npm run dev)'));
    return () => socket.disconnect();
  }, []);

  async function saveSettings(patch) {
    try {
      setSettings(await api('/api/settings', { method: 'PUT', body: patch }));
    } catch (e) {
      setError(e.message);
    }
  }

  const visible = useMemo(
    () => filterMessages(messages, { scope: tab === 'matches' ? 'matches' : 'all', terms: settings.terms, q, chatId }),
    [messages, tab, settings.terms, q, chatId],
  );
  const matchCount = useMemo(
    () => (settings.terms.length ? filterMessages(messages, { scope: 'matches', terms: settings.terms }).length : 0),
    [messages, settings.terms],
  );

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="logo">💬</span>
          <div>
            <h1>LeadsMng</h1>
            <small>מעקב אחרי הודעות וואטסאפ לפי טקסט חיפוש</small>
          </div>
        </div>
        <StatusPanel status={status} compact />
      </header>

      {error && <div className="alert">{error}</div>}

      <main className="layout">
        <aside className="sidebar">
          <StatusPanel status={status} onAction={loadAll} />
          <TermsPanel settings={settings} onSave={saveSettings} matchCount={matchCount} />
          <AutoReplyPanel settings={settings} onSave={saveSettings} />
        </aside>

        <section className="content">
          <div className="tabs">
            <button className={tab === 'matches' ? 'active' : ''} onClick={() => setTab('matches')}>
              הודעות שנמצאו <span className="badge">{matchCount}</span>
            </button>
            <button className={tab === 'all' ? 'active' : ''} onClick={() => setTab('all')}>
              כל ההודעות <span className="badge">{messages.length}</span>
            </button>
            <button className={tab === 'replies' ? 'active' : ''} onClick={() => setTab('replies')}>
              תשובות אוטומטיות <span className="badge">{replies.filter((r) => r.ok).length}</span>
            </button>
          </div>

          {tab === 'replies' ? (
            <AutoReplyLog rows={replies} />
          ) : (
          <>
          <div className="toolbar">
            <input
              type="search"
              placeholder="סינון מהיר: טקסט, שם, טלפון..."
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <select value={chatId} onChange={(e) => setChatId(e.target.value)}>
              <option value="">כל הצ'אטים</option>
              {chats.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.isGroup ? '👥 ' : ''}
                  {c.name} ({c.count})
                </option>
              ))}
            </select>
            <a
              className={`btn primary ${visible.length ? '' : 'disabled'}`}
              href={visible.length ? exportUrl({ scope: tab, q, chatId }) : undefined}
            >
              ⬇ ייצוא לאקסל ({visible.length})
            </a>
          </div>

          {tab === 'matches' && !settings.terms.length ? (
            <div className="empty">הגדר טקסט חיפוש בצד ימין כדי לראות כאן את ההודעות שמכילות אותו.</div>
          ) : (
            <MessagesTable rows={visible} terms={settings.terms} />
          )}
          </>
          )}
        </section>
      </main>
    </div>
  );
}
