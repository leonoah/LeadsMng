import express from 'express';
import cors from 'cors';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import * as store from './store.js';
import { filterMessages, findMatches } from './matcher.js';
import { buildWorkbook, writeAutoExcel, AUTO_EXCEL_FILE } from './excel.js';
import * as wa from './whatsapp.js';
import { getLog as getAutoReplyLog } from './autoreply.js';
import * as leads from './leads.js';
import * as google from './google.js';
import { buildLeadsWorkbook } from './excel.js';
import * as unread from './unread.js';
import * as push from './push.js';
import { ACCESS_TOKEN, requireToken, socketAuth, isLocalHost } from './auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3001;
const HOST = process.env.HOST || '127.0.0.1'; // local only by default: your messages stay on this computer
// Address of this server as seen from the browser (used for the Google sign-in redirect).
const PUBLIC_URL = (process.env.PUBLIC_URL || `http://localhost:${PORT}`).replace(/\/$/, '');
// Address of the UI when it is hosted elsewhere (for example on Vercel). Allowed for CORS and Google redirects.
const FRONTEND_URL = (process.env.FRONTEND_URL || '').replace(/\/$/, '');

if (!isLocalHost(HOST) && !ACCESS_TOKEN) {
  console.error('[server] Refusing to listen on a public address without ACCESS_TOKEN. Set ACCESS_TOKEN=<a long password>.');
  process.exit(1);
}

function allowedOrigin(origin) {
  if (!origin) return true;
  try {
    const u = new URL(origin);
    return ['localhost', '127.0.0.1'].includes(u.hostname) || (FRONTEND_URL && u.origin === new URL(FRONTEND_URL).origin);
  } catch {
    return false;
  }
}
const corsOptions = { origin: (origin, cb) => cb(null, allowedOrigin(origin)) };

// whatsapp-web.js starts some promises without awaiting them: log their errors instead of crashing.
process.on('unhandledRejection', (err) => console.error('[server] unhandled:', err));

const app = express();
app.use(cors(corsOptions));
app.use(express.json());
app.get('/api/health', (req, res) => res.json({ ok: true }));
app.use(requireToken);
const server = http.createServer(app);
const io = new Server(server, { cors: corsOptions });
io.use(socketAuth);

// ---------- Auto-updated Excel file (data/matches.xlsx) ----------
let excelTimer = null;
function refreshAutoExcel() {
  const s = store.getSettings();
  if (!s.autoExcel || !s.terms.length) return;
  clearTimeout(excelTimer);
  excelTimer = setTimeout(async () => {
    try {
      const rows = filterMessages(store.getMessages(), { scope: 'matches', terms: s.terms });
      await writeAutoExcel(rows);
    } catch (err) {
      console.warn('[excel] auto update failed:', err.message);
    }
  }, 1500);
}

// ---------- WhatsApp events -> browser ----------
wa.events.on('status', (st) => io.emit('status', st));
// ---------- New-messages counter ----------
const unreadNow = () => unread.compute(store.getMessages());
const emitUnread = () => io.emit('unread', unreadNow());

wa.events.on('message', (m) => {
  io.emit('message', m);
  const counts = unreadNow();
  io.emit('unread', counts);
  if (!m.fromMe && !m.isGroup && counts.chats[m.chatId]) {
    const text = m.body || (m.hasMedia ? '📎 קובץ מצורף' : 'הודעה חדשה');
    push
      .send({ title: m.chatName || m.senderName || 'הודעה חדשה', body: text.slice(0, 180), tag: m.chatId, chatId: m.chatId, badge: counts.total })
      .catch((err) => console.warn('[push]', err.message));
  }
  if (findMatches(m.body, store.getSettings().terms).length) refreshAutoExcel();
});
wa.events.on('lead', (lead) => {
  io.emit('lead', lead);
  if (!leads.isRealName(lead.name) || lead.numberResolved === false) enrichAll(); // a new lead without a name yet
});
wa.events.on('auto-reply', (entry) => io.emit('auto-reply', entry));
wa.events.on('history-loaded', async () => {
  io.emit('reload');
  await enrichAll(); // names/numbers for older leads
  refreshAutoExcel();
});

io.on('connection', (socket) => socket.emit('status', wa.getStatus()));

// ---------- REST API ----------
app.get('/api/status', (req, res) => res.json(wa.getStatus()));

app.get('/api/messages', (req, res) => {
  const { scope = 'all', q = '', chatId = '' } = req.query;
  const rows = filterMessages(store.getMessages(), { scope, q, chatId, terms: store.getSettings().terms });
  res.json({ total: rows.length, messages: rows });
});

app.get('/api/unread', (req, res) => res.json(unreadNow()));

app.post('/api/unread/read-all', (req, res) => {
  unread.markAllRead();
  emitUnread();
  res.json(unreadNow());
});

app.post('/api/chats/:chatId/read', (req, res) => {
  // Up to the newest message in the chat, even if the phone's clock is a bit ahead of the server's.
  const latest = store.getChatMessages(req.params.chatId).reduce((t, m) => Math.max(t, m.timestamp), 0);
  unread.markRead(req.params.chatId, Math.max(Math.floor(Date.now() / 1000), latest));
  emitUnread();
  res.json(unreadNow());
});

app.get('/api/push/key', (req, res) => res.json({ publicKey: push.publicKey(), devices: push.count() }));

app.post('/api/push/subscribe', (req, res) => {
  try {
    push.subscribe(req.body);
    res.json({ ok: true, devices: push.count() });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/push/unsubscribe', (req, res) => {
  push.unsubscribe(req.body?.endpoint);
  res.json({ ok: true, devices: push.count() });
});

app.post('/api/push/test', async (req, res) => {
  await push.send({ title: 'LeadsMng', body: 'ההתראות עובדות ✅', tag: 'test', badge: unreadNow().total });
  res.json({ ok: true, devices: push.count() });
});

app.get('/api/chats', (req, res) => res.json(store.getChats()));

app.get('/api/chats/:chatId/messages', (req, res) => res.json(store.getChatMessages(req.params.chatId)));

app.post('/api/chats/:chatId/send', async (req, res) => {
  const text = String(req.body?.text || '').trim();
  if (!text) return res.status(400).json({ error: 'Empty message' });
  try {
    await wa.sendText(req.params.chatId, text);
    res.json({ ok: true });
  } catch (err) {
    res.status(409).json({ error: err.message });
  }
});

app.get('/api/settings', (req, res) => res.json(store.getSettings()));

app.put('/api/settings', (req, res) => {
  const body = req.body || {};
  const s = store.updateSettings(body);
  io.emit('settings', s);
  refreshAutoExcel();
  // New search texts or lead rules: rebuild the leads list to match them.
  if (body.terms !== undefined || body.leads !== undefined) recomputeLeads();
  res.json(s);
});

// ---------- Leads ----------
const leadCfg = () => store.getSettings().leads;
const leadOut = (l) => (l ? leads.withFlags(l, leadCfg()) : null);
function emitLead(l) {
  if (l) io.emit('lead', leadOut(l));
}

function rescanLeads() {
  const msgs = store.getMessages().reverse(); // oldest first
  for (const m of msgs) wa.trackLead(m, false);
}

/** Removes leads that no longer match, adds new matches, and tells the UI what happened. */
function recomputeLeads() {
  const byChat = new Map();
  for (const m of store.getMessages()) {
    if (!byChat.has(m.chatId)) byChat.set(m.chatId, []);
    byChat.get(m.chatId).push(m);
  }
  const s = store.getSettings();
  const before = new Set(leads.getLeads(s.leads).map((l) => l.id));
  const { removed } = leads.pruneLeads(byChat, s.leads, s.terms);
  rescanLeads();
  const added = leads.getLeads(s.leads).filter((l) => !before.has(l.id)).length;
  const offTerms = leads.getLeads(s.leads).filter((l) => l.offTerms).length;
  io.emit('leads-reload');
  io.emit('leads-recomputed', { removed: removed.length, added, kept: offTerms });
  enrichAll();
}

app.get('/api/leads/meta', (req, res) => res.json({ statuses: leads.STATUSES }));

app.get('/api/leads', (req, res) => res.json(leads.getLeads(leadCfg())));

app.get('/api/leads/export', async (req, res) => {
  const wb = await buildLeadsWorkbook(leads.getLeads(leadCfg()), leads.STATUSES);
  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="leads-${stamp}.xlsx"`);
  await wb.xlsx.write(res);
  res.end();
});

app.post('/api/leads/rescan', (req, res) => {
  rescanLeads();
  enrichAll();
  io.emit('leads-reload');
  res.json({ ok: true });
});

app.post('/api/leads', (req, res) => {
  const { chatId } = req.body || {};
  const msgs = store.getChatMessages(chatId);
  const first = msgs.find((m) => !m.fromMe) || msgs[0];
  if (!first) return res.status(404).json({ error: 'Chat not found' });
  const lead = leads.createManual(first, leadCfg());
  for (const m of msgs) wa.trackLead(m, false);
  emitLead(lead);
  res.json(leadOut(lead));
});

// Fills in a missing name / phone number from WhatsApp (contact name, profile name, and @lid -> phone).
async function enrichLead(lead) {
  if (wa.getStatus().status !== 'ready') return lead;
  const needName = !lead.nameManual && !leads.isRealName(lead.name);
  const needNumber = lead.numberResolved === false;
  if (!needName && !needNumber && lead.profileName !== undefined) return lead;
  try {
    const info = await wa.contactInfo(lead.id);
    const patch = { profileName: info.pushname || '' };
    if (needName && (info.name || info.pushname)) {
      Object.assign(leads.getLead(lead.id), { name: info.name || info.pushname });
    }
    if (needNumber && info.number) patch.number = info.number;
    if (needName && !info.name && !info.pushname) patch.profileName = '';
    const updated = leads.updateLead(lead.id, patch);
    emitLead(updated);
    return updated;
  } catch {
    return lead;
  }
}

/** Fills names and phone numbers from WhatsApp for every lead that is missing them, in the background. */
let enriching = null;
let enrichAgain = false;
function enrichAll() {
  if (enriching) {
    enrichAgain = true;
    return enriching;
  }
  enriching = (async () => {
    do {
      enrichAgain = false;
      if (wa.getStatus().status !== 'ready') break;
      for (const l of leads.getLeads(leadCfg())) {
        const missing = (!l.nameManual && !leads.isRealName(l.name)) || l.numberResolved === false || l.profileName === undefined;
        if (missing) await enrichLead(l);
      }
    } while (enrichAgain);
  })().finally(() => {
    enriching = null;
  });
  return enriching;
}

app.get('/api/leads/:id', async (req, res) => {
  let lead = leads.getLead(req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  lead = await enrichLead(lead);
  res.json({ lead: leadOut(lead), messages: store.getChatMessages(req.params.id) });
});

app.patch('/api/leads/:id', (req, res) => {
  const lead = leads.updateLead(req.params.id, req.body || {});
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  emitLead(lead);
  res.json(leadOut(lead));
});

app.post('/api/leads/:id/notes', (req, res) => {
  const lead = leads.addNote(req.params.id, req.body?.text);
  if (!lead) return res.status(400).json({ error: 'Empty note or unknown lead' });
  emitLead(lead);
  res.json(leadOut(lead));
});

app.delete('/api/leads/:id/notes/:at', (req, res) => {
  const lead = leads.deleteNote(req.params.id, req.params.at);
  emitLead(lead);
  res.json(leadOut(lead));
});

app.delete('/api/leads/:id', (req, res) => {
  leads.removeLead(req.params.id);
  io.emit('lead-removed', req.params.id);
  res.json({ ok: true });
});

app.post('/api/leads/:id/send', async (req, res) => {
  const text = String(req.body?.text || '').trim();
  if (!text) return res.status(400).json({ error: 'Empty message' });
  try {
    await wa.sendText(req.params.id, text);
    res.json({ ok: true });
  } catch (err) {
    res.status(409).json({ error: err.message });
  }
});

// ---------- Google Calendar ----------
const calCfg = () => store.getSettings().calendar;
const GOOGLE_REDIRECT = `${PUBLIC_URL}/api/google/callback`;
const isLocalUrl = (u) => {
  try {
    return allowedOrigin(new URL(u).origin);
  } catch {
    return false;
  }
};

app.get('/api/google/status', (req, res) => res.json({ ...google.getStatus(), redirectUri: GOOGLE_REDIRECT }));

app.put('/api/google/credentials', (req, res) => res.json(google.setCredentials(req.body || {})));

app.post('/api/google/disconnect', (req, res) => res.json(google.disconnect()));

// Opened in the browser: redirects to Google's consent screen.
app.get('/api/google/connect', (req, res) => {
  const returnTo = isLocalUrl(req.query.returnTo) ? req.query.returnTo : FRONTEND_URL || `${PUBLIC_URL}/`;
  try {
    res.redirect(google.authUrl(GOOGLE_REDIRECT, returnTo));
  } catch (err) {
    res.status(400).send(err.message);
  }
});

app.get('/api/google/callback', async (req, res) => {
  try {
    const back = await google.handleCallback(req.query);
    io.emit('google', { ...google.getStatus(), redirectUri: GOOGLE_REDIRECT });
    res.redirect(`${back}${back.includes('?') ? '&' : '?'}google=connected`);
  } catch (err) {
    res.status(400).send(`<p dir="rtl">החיבור ליומן Google נכשל: ${String(err.message).replace(/</g, '&lt;')}</p>`);
  }
});

app.get('/api/calendar/events', async (req, res) => {
  try {
    res.json(await google.listEvents(calCfg(), Number(req.query.from), Number(req.query.to)));
  } catch (err) {
    res.status(409).json({ error: err.message });
  }
});

app.post('/api/leads/:id/meeting', async (req, res) => {
  const lead = leads.getLead(req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  const cfg = calCfg();
  const start = Math.floor(Number(req.body?.start));
  const duration = Number(req.body?.durationMinutes) || cfg.durationMinutes;
  if (!start) return res.status(400).json({ error: 'Missing start time' });
  const name = lead.name || lead.number;
  try {
    if (lead.meeting?.eventId) await google.deleteEvent(cfg, lead.meeting.eventId); // rescheduling
    const ev = await google.createEvent(cfg, {
      title: (req.body?.title || cfg.title).replaceAll('{name}', name),
      description: [`טלפון: +${lead.number}`, `וואטסאפ: https://wa.me/${lead.number}`, lead.campaign && `קמפיין: ${lead.campaign}`, req.body?.notes]
        .filter(Boolean)
        .join('\n'),
      start,
      end: start + duration * 60,
      addMeet: req.body?.addMeet ?? cfg.addMeet,
      location: cfg.location,
    });
    const meeting = { ...ev, start, end: start + duration * 60, bookedAt: Math.floor(Date.now() / 1000), reminded: false };
    const updated = leads.updateLead(lead.id, { meeting, status: 'meeting' });
    let confirmation = null;
    if (req.body?.sendConfirmation ?? cfg.sendConfirmation) {
      const text = google.renderMeetingMessage(cfg.confirmationMessage, { name: lead.name, start, link: ev.meetLink, location: cfg.location }, cfg.timeZone);
      try {
        await wa.sendText(lead.id, text);
        confirmation = { ok: true };
      } catch (err) {
        confirmation = { ok: false, error: err.message };
      }
    }
    emitLead(updated);
    res.json({ lead: leadOut(updated), confirmation });
  } catch (err) {
    res.status(409).json({ error: err.message });
  }
});

app.delete('/api/leads/:id/meeting', async (req, res) => {
  const lead = leads.getLead(req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  try {
    if (lead.meeting?.eventId) await google.deleteEvent(calCfg(), lead.meeting.eventId);
    const updated = leads.updateLead(lead.id, { meeting: null, ...(lead.status === 'meeting' ? { status: 'talking' } : {}) });
    emitLead(updated);
    res.json(leadOut(updated));
  } catch (err) {
    res.status(409).json({ error: err.message });
  }
});

// WhatsApp reminders before meetings, checked every minute.
setInterval(async () => {
  const cfg = calCfg();
  if (!cfg.sendReminder || wa.getStatus().status !== 'ready') return;
  for (const lead of leads.getLeads(store.getSettings().leads)) {
    if (!google.reminderDue(lead.meeting, cfg.reminderHours)) continue;
    const text = google.renderMeetingMessage(cfg.reminderMessage, { name: lead.name, start: lead.meeting.start, link: lead.meeting.meetLink, location: cfg.location }, cfg.timeZone);
    try {
      await wa.sendText(lead.id, text);
      emitLead(leads.updateLead(lead.id, { meeting: { ...lead.meeting, reminded: true } }));
      console.log(`[reminder] sent to ${lead.name || lead.number}`);
    } catch (err) {
      console.warn('[reminder] failed:', err.message);
    }
  }
}, 60 * 1000);

app.get('/api/auto-replies', (req, res) => res.json(getAutoReplyLog()));

app.get('/api/export', async (req, res) => {
  const { scope = 'matches', q = '', chatId = '' } = req.query;
  const rows = filterMessages(store.getMessages(), { scope, q, chatId, terms: store.getSettings().terms });
  const wb = await buildWorkbook(rows, scope === 'matches' ? 'לידים' : 'הודעות');
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  const name = `${scope === 'matches' ? 'leads' : 'messages'}-${stamp}.xlsx`;
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
  await wb.xlsx.write(res);
  res.end();
});

app.get('/api/auto-excel', (req, res) => {
  if (!fs.existsSync(AUTO_EXCEL_FILE)) return res.status(404).json({ error: 'The file has not been created yet' });
  res.download(AUTO_EXCEL_FILE, 'matches.xlsx');
});

app.post('/api/history/reload', async (req, res) => {
  try {
    await wa.reloadHistory();
    res.json({ ok: true });
  } catch (err) {
    res.status(409).json({ error: err.message });
  }
});

app.delete('/api/messages', (req, res) => {
  store.clearMessages();
  io.emit('reload');
  res.json({ ok: true });
});

app.post('/api/pairing-code', async (req, res) => {
  try {
    await wa.usePhonePairing(req.body?.phone);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err.message || String(err) });
  }
});

app.post('/api/restart', async (req, res) => {
  await wa.restart();
  res.json({ ok: true });
});

app.post('/api/logout', async (req, res) => {
  await wa.logout();
  res.json({ ok: true });
});

// ---------- Serve the built React app (npm start) ----------
const dist = path.resolve(__dirname, '..', 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api|\/socket\.io).*/, (req, res) => res.sendFile(path.join(dist, 'index.html')));
}

rescanLeads(); // build leads for messages saved before the leads feature existed

server.listen(PORT, HOST, () => {
  console.log(`[server] listening on http://localhost:${PORT}`);
  console.log(`[server] data folder: ${store.DATA_DIR}`);
  if (ACCESS_TOKEN) console.log('[server] API protected with ACCESS_TOKEN');
  if (process.env.NO_WHATSAPP !== '1') wa.start();
  else console.log('[server] NO_WHATSAPP=1, WhatsApp client not started');
});

async function shutdown() {
  console.log('\n[server] shutting down...');
  store.flush();
  leads.flush();
  await wa.stop();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
