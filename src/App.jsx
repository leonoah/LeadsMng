import { useEffect, useMemo, useState } from 'react';
import { io } from 'socket.io-client';
import { api, exportUrl, API_URL, AuthError, getToken, setToken } from './api.js';
import { filterMessages } from '../server/matcher.js';
import StatusPanel from './components/StatusPanel.jsx';
import TermsPanel from './components/TermsPanel.jsx';
import MessagesTable from './components/MessagesTable.jsx';
import AutoReplyPanel from './components/AutoReplyPanel.jsx';
import AutoReplyLog from './components/AutoReplyLog.jsx';
import LeadsBoard from './components/LeadsBoard.jsx';
import LeadSettingsPanel from './components/LeadSettingsPanel.jsx';
import CalendarPanel from './components/CalendarPanel.jsx';
import ChatDrawer from './components/ChatDrawer.jsx';
import AppInstallPanel from './components/AppInstallPanel.jsx';
import { setBadge } from './pwa.js';

const DEFAULT_SETTINGS = { terms: [], historyPerChat: 50, includeGroups: true, autoExcel: true, autoReply: {}, leads: {}, calendar: {} };

export default function App() {
  const [view, setView] = useState('leads');
  const [status, setStatus] = useState({ status: 'starting' });
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [messages, setMessages] = useState([]);
  const [chats, setChats] = useState([]);
  const [leads, setLeads] = useState([]);
  const [statuses, setStatuses] = useState([]);
  const [replies, setReplies] = useState([]);
  const [tab, setTab] = useState('matches');
  const [q, setQ] = useState('');
  const [chatId, setChatId] = useState('');
  const [error, setError] = useState('');
  const [google, setGoogle] = useState({});
  const [needLogin, setNeedLogin] = useState(false);
  const [password, setPassword] = useState('');
  const [session, setSession] = useState(0); // bump to reconnect after login
  const [openChat, setOpenChat] = useState(null); // chatId shown in the chat drawer
  const [openLead, setOpenLead] = useState(null); // lead to open when switching to the board
  const [toast, setToast] = useState('');
  const [unread, setUnread] = useState({ total: 0, chats: {} }); // new messages since you last opened each chat

  useEffect(() => setBadge(unread.total), [unread.total]);

  /** Opening a conversation (chat or lead) marks it as read. */
  function markRead(id) {
    if (!id || !unread.chats[id]) return;
    setUnread((u) => {
      const chats = { ...u.chats };
      const n = chats[id] || 0;
      delete chats[id];
      return { total: Math.max(0, u.total - n), chats };
    });
    api(`/api/chats/${encodeURIComponent(id)}/read`, { method: 'POST' }).then(setUnread).catch(() => {});
  }

  async function markAllRead() {
    try {
      setUnread(await api('/api/unread/read-all', { method: 'POST' }));
    } catch (e) {
      alert(e.message);
    }
  }

  // Tapping a notification opens that conversation.
  useEffect(() => {
    const chat = new URLSearchParams(location.search).get('chat');
    if (chat) {
      setOpenChat(chat);
      history.replaceState(null, '', location.pathname);
    }
    const onSw = (e) => e.data?.type === 'open-chat' && e.data.chatId && setOpenChat(e.data.chatId);
    navigator.serviceWorker?.addEventListener('message', onSw);
    return () => navigator.serviceWorker?.removeEventListener('message', onSw);
  }, []);

  useEffect(() => {
    if (openChat) markRead(openChat);
  }, [openChat, unread.chats[openChat]]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 7000);
    return () => clearTimeout(t);
  }, [toast]);

  async function loadLeads() {
    setLeads(await api('/api/leads'));
  }

  async function loadAll() {
    try {
      const [s, m, c, r, l, meta, g, u] = await Promise.all([
        api('/api/settings'),
        api('/api/messages'),
        api('/api/chats'),
        api('/api/auto-replies'),
        api('/api/leads'),
        api('/api/leads/meta'),
        api('/api/google/status'),
        api('/api/unread'),
      ]);
      setUnread(u);
      setGoogle(g);
      setSettings(s);
      setMessages(m.messages);
      setChats(c);
      setReplies(r);
      setLeads(l);
      setStatuses(meta.statuses);
      setError('');
    } catch (e) {
      if (e instanceof AuthError) setNeedLogin(true);
      else setError(`אין חיבור לשרת: ${e.message}`);
    }
  }

  function upsertLead(lead) {
    setLeads((prev) => {
      const i = prev.findIndex((x) => x.id === lead.id);
      if (i === -1) return [lead, ...prev];
      const next = [...prev];
      next[i] = { ...prev[i], ...lead };
      return next;
    });
  }

  useEffect(() => {
    // Back from Google's consent screen: open the settings and clean the URL.
    if (new URLSearchParams(location.search).get('google') === 'connected') {
      setView('settings');
      history.replaceState(null, '', location.pathname);
    }
    loadAll();
    const socket = io(API_URL || undefined, { auth: { token: getToken() } });
    socket.on('status', setStatus);
    socket.on('settings', setSettings);
    socket.on('reload', loadAll);
    socket.on('message', (m) =>
      setMessages((prev) => [m, ...prev.filter((x) => x.id !== m.id)].sort((a, b) => b.timestamp - a.timestamp)),
    );
    socket.on('lead', upsertLead);
    socket.on('google', setGoogle);
    socket.on('unread', setUnread);
    socket.on('lead-removed', (id) => setLeads((prev) => prev.filter((l) => l.id !== id)));
    socket.on('leads-reload', loadLeads);
    socket.on('leads-recomputed', ({ removed, added, kept }) => {
      const parts = [`רשימת הלידים עודכנה לפי מילות החיפוש: ${removed} הוסרו, ${added} נוספו`];
      if (kept) parts.push(`${kept} שלא תואמים נשמרו כי עבדת עליהם`);
      setToast(parts.join('. '));
    });
    socket.on('auto-reply', (r) => setReplies((prev) => [r, ...prev].slice(0, 200)));
    socket.on('connect', () => setError(''));
    socket.on('connect_error', (err) => {
      if (err.message === 'unauthorized') setNeedLogin(true);
      else setError('אין חיבור לשרת. האם השרת רץ? (npm run dev)');
    });
    return () => socket.disconnect();
  }, [session]);

  async function login(e) {
    e.preventDefault();
    setToken(password);
    try {
      await api('/api/status');
      setNeedLogin(false);
      setPassword('');
      setSession((n) => n + 1);
    } catch (err) {
      setToken('');
      alert(err instanceof AuthError ? 'סיסמה שגויה' : err.message);
    }
  }


  async function saveSettings(patch) {
    try {
      setSettings(await api('/api/settings', { method: 'PUT', body: patch }));
    } catch (e) {
      setError(e.message);
    }
  }

  async function addLead(chatId) {
    try {
      upsertLead(await api('/api/leads', { method: 'POST', body: { chatId } }));
    } catch (e) {
      alert(e.message);
    }
  }

  const leadIds = useMemo(() => new Set(leads.map((l) => l.id)), [leads]);
  const leadsUnread = useMemo(() => leads.reduce((n, l) => n + (unread.chats[l.id] || 0), 0), [leads, unread]);
  const visible = useMemo(
    () => filterMessages(messages, { scope: tab === 'matches' ? 'matches' : 'all', terms: settings.terms, q, chatId }),
    [messages, tab, settings.terms, q, chatId],
  );
  const matchCount = useMemo(
    () => (settings.terms.length ? filterMessages(messages, { scope: 'matches', terms: settings.terms }).length : 0),
    [messages, settings.terms],
  );
  const needsQr = status.status === 'qr' || status.status === 'error' || status.status === 'disconnected';

  if (needLogin) {
    return (
      <div className="login">
        <form className="card" onSubmit={login}>
          <h2>LeadsMng</h2>
          <p className="muted">השרת מוגן בסיסמה (ACCESS_TOKEN).</p>
          <input type="password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} placeholder="סיסמה" />
          <button className="btn primary">כניסה</button>
        </form>
      </div>
    );
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="logo">💬</span>
          <div>
            <h1>LeadsMng</h1>
            <small>ניהול לידים מוואטסאפ</small>
          </div>
        </div>
        <nav className="nav">
          <button className={view === 'leads' ? 'active' : ''} onClick={() => { setOpenLead(null); setView('leads'); }}>
            <span className="nav-ico">📋</span>
            לידים <span className="badge">{leads.length}</span>
            {leadsUnread > 0 && <span className="badge unread">{leadsUnread}</span>}
          </button>
          <button className={view === 'messages' ? 'active' : ''} onClick={() => setView('messages')}>
            <span className="nav-ico">💬</span>
            הודעות {unread.total > 0 && <span className="badge unread">{unread.total > 99 ? '99+' : unread.total}</span>}
          </button>
          <button className={view === 'settings' ? 'active' : ''} onClick={() => setView('settings')}>
            <span className="nav-ico">⚙️</span>
            הגדרות
          </button>
        </nav>
        <StatusPanel status={status} compact />
      </header>

      {error && <div className="alert">{error}</div>}

      {needsQr && view !== 'settings' && (
        <div className="qr-banner">
          <StatusPanel status={status} onAction={loadAll} />
        </div>
      )}

      {view === 'leads' && (
        <LeadsBoard
          key={openLead || 'board'}
          leads={leads}
          statuses={statuses}
          settings={settings}
          google={google}
          onChange={upsertLead}
          onRemove={(id) => setLeads((prev) => prev.filter((l) => l.id !== id))}
          unread={unread.chats}
          onOpen={markRead}
          messages={messages}
          initialSelected={openLead}
        />
      )}

      {view === 'settings' && (
        <main className="settings-grid">
          <StatusPanel status={status} onAction={loadAll} />
          <AppInstallPanel />
          <TermsPanel settings={settings} onSave={saveSettings} matchCount={matchCount} />
          <LeadSettingsPanel settings={settings} onSave={saveSettings} />
          <CalendarPanel settings={settings} onSave={saveSettings} google={google} onGoogle={setGoogle} />
          <AutoReplyPanel settings={settings} onSave={saveSettings} />
        </main>
      )}

      {view === 'messages' && (
        <main className="page">
          <section className="content">
            <div className="tabs">
              <button className={tab === 'matches' ? 'active' : ''} onClick={() => setTab('matches')}>
                הודעות שנמצאו <span className="badge">{matchCount}</span>
              </button>
              <button className={tab === 'all' ? 'active' : ''} onClick={() => setTab('all')}>
                כל ההודעות <span className="badge">{messages.length}</span>
              </button>
              {unread.total > 0 && (
                <button className="link-btn mark-read" onClick={markAllRead}>
                  סמן הכל כנקרא ({unread.total})
                </button>
              )}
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
                  <div className="empty">הגדר טקסט חיפוש בהגדרות כדי לראות כאן את ההודעות שמכילות אותו.</div>
                ) : (
                  <MessagesTable rows={visible} terms={settings.terms} leadIds={leadIds} unread={unread.chats} onAddLead={addLead} onOpenChat={setOpenChat} />
                )}
              </>
            )}
          </section>
        </main>
      )}
      {openChat && (
        <ChatDrawer
          chatId={openChat}
          messages={messages}
          isLead={leadIds.has(openChat)}
          onAddLead={() => addLead(openChat)}
          onOpenLead={() => {
            setOpenLead(openChat);
            setOpenChat(null);
            setView('leads');
          }}
          onClose={() => setOpenChat(null)}
        />
      )}
      {toast && (
        <div className="toast" onClick={() => setToast('')}>
          {toast}
        </div>
      )}
    </div>
  );
}
