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

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3001;
const HOST = process.env.HOST || '127.0.0.1'; // local only by default: your messages stay on this computer

const app = express();
app.use(cors());
app.use(express.json());
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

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
wa.events.on('message', (m) => {
  io.emit('message', m);
  if (findMatches(m.body, store.getSettings().terms).length) refreshAutoExcel();
});
wa.events.on('auto-reply', (entry) => io.emit('auto-reply', entry));
wa.events.on('history-loaded', () => {
  io.emit('reload');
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

app.get('/api/chats', (req, res) => res.json(store.getChats()));

app.get('/api/settings', (req, res) => res.json(store.getSettings()));

app.put('/api/settings', (req, res) => {
  const s = store.updateSettings(req.body || {});
  io.emit('settings', s);
  refreshAutoExcel();
  res.json(s);
});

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

app.post('/api/restart', async (req, res) => {
  await wa.restart();
  res.json({ ok: true });
});

app.post('/api/logout', async (req, res) => {
  await wa.logout();
  res.json({ ok: true });
});

// ---------- Serve the built React app (npm start) ----------
const dist = path.resolve(__dirname, '..', '..', 'client', 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api|\/socket\.io).*/, (req, res) => res.sendFile(path.join(dist, 'index.html')));
}

server.listen(PORT, HOST, () => {
  console.log(`[server] listening on http://localhost:${PORT}`);
  console.log(`[server] data folder: ${store.DATA_DIR}`);
  if (process.env.NO_WHATSAPP !== '1') wa.start();
  else console.log('[server] NO_WHATSAPP=1, WhatsApp client not started');
});

async function shutdown() {
  console.log('\n[server] shutting down...');
  store.flush();
  await wa.stop();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
