// WhatsApp connection using whatsapp-web.js (runs WhatsApp Web in a headless Chrome).
// The session is saved in .wwebjs_auth (or WWEBJS_AUTH_DIR), so the QR code is needed only once.
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import wweb from 'whatsapp-web.js';
import { getSettings, upsertMessage } from './store.js';
import { migrateLegacyDir } from './paths.js';
import * as autoReply from './autoreply.js';
import * as leads from './leads.js';

const { Client, LocalAuth } = wweb;
const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Message types that carry no useful text for lead tracking.
const SKIP_TYPES = new Set(['e2e_notification', 'notification_template', 'protocol', 'gp2', 'call_log', 'revoked', 'ciphertext']);

export const events = new EventEmitter();

const state = {
  status: 'starting', // starting | qr | authenticated | ready | disconnected | error
  qr: null,           // data URL of the QR image
  me: null,           // { name, number }
  history: null,      // { done, total } while loading history
  pairingCode: null,  // 8-letter code when linking with a phone number instead of the QR
  error: null,
};

function setState(patch) {
  Object.assign(state, patch);
  events.emit('status', getStatus());
}

export function getStatus() {
  return { ...state };
}

const AUTH_DIR = process.env.WWEBJS_AUTH_DIR || path.resolve(__dirname, '..', '.wwebjs_auth');

// Before the project was flattened the session lived in server/.wwebjs_auth. Move it once so an existing
// WhatsApp login keeps working without a new QR scan (see paths.js for the same move of data/).
migrateLegacyDir(path.resolve(__dirname, '.wwebjs_auth'), AUTH_DIR);

// whatsapp-web.js pretends to be Chrome 101 by default. WhatsApp refuses to link such an old browser
// ("can't link new devices at this time"), so present the real, current Chrome version instead.
function userAgent() {
  if (process.env.WA_USER_AGENT) return process.env.WA_USER_AGENT;
  let major = 143;
  try {
    if (process.env.CHROME_PATH) {
      const v = execFileSync(process.env.CHROME_PATH, ['--version'], { encoding: 'utf8', timeout: 15000 });
      major = Number(v.match(/(\d+)\.\d+\.\d+/)?.[1]) || major;
    }
  } catch {
    /* keep the default */
  }
  const platform = process.platform === 'darwin' ? 'Macintosh; Intel Mac OS X 10_15_7' : process.platform === 'win32' ? 'Windows NT 10.0; Win64; x64' : 'X11; Linux x86_64';
  return `Mozilla/5.0 (${platform}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
}

const client = new Client({
  authStrategy: new LocalAuth({ dataPath: AUTH_DIR }),
  userAgent: userAgent(),
  puppeteer: {
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
  },
});

function numberOf(jid) {
  return String(jid || '').split('@')[0].split(':')[0];
}

const PHONE_LIKE = /^[+\d\s().-]+$/; // "+972 54-667-0766" is a number, not a name

// ---------- Contact names and phone numbers ----------
// Unsaved contacts show up with their number as chat name, and newer WhatsApp accounts are
// identified by an internal id ("...@lid") instead of the phone number. Resolve both once per contact.
const contactCache = new Map(); // jid -> { name, pushname, number }

export async function contactInfo(jid) {
  if (!jid) return { name: '', pushname: '', number: '' };
  if (contactCache.has(jid)) return contactCache.get(jid);
  const info = { name: '', pushname: '', number: jid.endsWith('@lid') ? '' : numberOf(jid) };
  try {
    const c = await client.getContactById(jid);
    info.name = c.isMyContact && c.name && !PHONE_LIKE.test(c.name) ? c.name : '';
    info.pushname = c.pushname || c.verifiedName || '';
    if (!info.number && c.number && !jid.endsWith('@lid')) info.number = c.number;
  } catch {
    /* unknown contact */
  }
  if (jid.endsWith('@lid')) {
    try {
      const [r] = await client.getContactLidAndPhone([jid]);
      if (r?.pn) info.number = numberOf(r.pn);
    } catch {
      /* not resolvable */
    }
  }
  contactCache.set(jid, info);
  return info;
}

/** Best display name for a contact: your saved name, then their WhatsApp profile name. */
const displayName = (info, fallback) => info.name || info.pushname || (fallback && !PHONE_LIKE.test(fallback) ? fallback : '');

/** Converts a whatsapp-web.js Message (+ its Chat) to the plain record we store. */
async function toRecord(msg, chat) {
  const isGroup = Boolean(chat?.isGroup);
  const chatId = chat?.id?._serialized || (msg.fromMe ? msg.to : msg.from);
  const senderJid = msg.fromMe ? client.info?.wid?._serialized : msg.author || msg.from;
  const notifyName = msg._data?.notifyName;

  let chatName = chat?.name || '';
  let senderName;
  let senderNumber = numberOf(senderJid);
  let numberResolved = !String(senderJid || '').endsWith('@lid');
  if (msg.fromMe) {
    senderName = 'אני';
  } else {
    const info = await contactInfo(senderJid);
    senderName = displayName(info, notifyName) || info.number || senderNumber;
    if (info.number) {
      senderNumber = info.number;
      numberResolved = true;
    }
  }
  if (!isGroup) {
    const peer = await contactInfo(chatId);
    // For an unsaved contact WhatsApp shows the phone number as the chat name: use it if nothing better.
    const fromChatName = PHONE_LIKE.test(chatName) ? chatName.replace(/\D/g, '') : '';
    if (!peer.number && fromChatName.length >= 8) peer.number = fromChatName;
    if (!msg.fromMe && !numberResolved && peer.number) {
      senderNumber = peer.number;
      numberResolved = true;
    }
    chatName = displayName(peer, chatName) || peer.number || chatName || numberOf(chatId);
  }
  return {
    id: msg.id?._serialized,
    chatId,
    chatName: chatName || numberOf(chatId),
    isGroup,
    fromMe: Boolean(msg.fromMe),
    senderName,
    senderNumber,
    numberResolved, // false = senderNumber is WhatsApp's internal id, not a phone number
    type: msg.type,
    hasMedia: Boolean(msg.hasMedia),
    body: msg.body || '',
    timestamp: msg.timestamp || Math.floor(Date.now() / 1000),
  };
}

function shouldKeep(msg, chat) {
  if (!msg?.id?._serialized) return false;
  if (msg.isStatus || msg.from === 'status@broadcast') return false;
  if (SKIP_TYPES.has(msg.type)) return false;
  if (chat?.isGroup && !getSettings().includeGroups) return false;
  return true;
}

async function loadHistory() {
  const perChat = getSettings().historyPerChat;
  if (!perChat) return;
  let chats = await client.getChats();
  chats = chats.filter((c) => c.id?._serialized !== 'status@broadcast' && (getSettings().includeGroups || !c.isGroup));
  setState({ history: { done: 0, total: chats.length } });
  let added = 0;
  for (let i = 0; i < chats.length; i++) {
    const chat = chats[i];
    try {
      const msgs = await chat.fetchMessages({ limit: perChat });
      for (const msg of msgs) {
        if (!shouldKeep(msg, chat)) continue;
        const rec = await toRecord(msg, chat);
        if (upsertMessage(rec)) added++;
        trackLead(rec, false);
      }
    } catch (err) {
      console.warn(`[wa] could not load history of "${chat.name}":`, err.message);
    }
    setState({ history: { done: i + 1, total: chats.length } });
  }
  setState({ history: null });
  console.log(`[wa] history loaded from ${chats.length} chats, ${added} new messages`);
  events.emit('history-loaded', { added });
}

client.on('qr', async (qr) => {
  clearTimeout(startTimer);
  console.log('[wa] scan the QR code in the web UI (WhatsApp > Linked devices > Link a device)');
  setState({ status: 'qr', qr: await QRCode.toDataURL(qr, { margin: 1, width: 280 }) });
});

client.on('code', (code) => setState({ pairingCode: code }));

client.on('authenticated', () => setState({ status: 'authenticated', qr: null, pairingCode: null }));

client.on('auth_failure', (m) => setState({ status: 'error', error: `Authentication failed: ${m}` }));

client.on('ready', async () => {
  const info = client.info;
  setState({ status: 'ready', qr: null, error: null, me: { name: info?.pushname, number: info?.wid?.user } });
  console.log(`[wa] connected as ${info?.pushname} (${info?.wid?.user})`);
  try {
    await loadHistory();
  } catch (err) {
    console.error('[wa] history load failed:', err);
    setState({ history: null });
  }
});

// 'message_create' fires for every new message, both received and sent by you.
client.on('message_create', async (msg) => {
  try {
    const chat = await msg.getChat();
    if (!shouldKeep(msg, chat)) return;
    const rec = await toRecord(msg, chat);
    upsertMessage(rec);
    events.emit('message', rec);
    trackLead(rec, true);
    maybeAutoReply(rec);
  } catch (err) {
    console.warn('[wa] failed to handle message:', err.message);
  }
});

// ---------- Leads ----------
export function trackLead(rec, live) {
  const s = getSettings();
  const lead = leads.processMessage(rec, { cfg: s.leads, terms: s.terms, live });
  if (lead) events.emit('lead', leads.withFlags(lead, s.leads));
}

export async function sendText(chatId, text) {
  if (state.status !== 'ready') throw new Error('WhatsApp is not connected');
  await client.sendMessage(chatId, text);
}

// ---------- Auto-reply ----------
const pendingReplies = new Set(); // chats with a reply already scheduled

function maybeAutoReply(rec) {
  const s = getSettings();
  if (pendingReplies.has(rec.chatId)) return;
  const decision = autoReply.shouldAutoReply(rec, s.autoReply, s.terms, { lastReplyAt: autoReply.lastReplyAt(rec.chatId) });
  if (!decision.reply) return;
  const text = autoReply.renderMessage(s.autoReply.message, rec);
  pendingReplies.add(rec.chatId);
  // A short, human-like delay instead of answering in the same millisecond.
  const delay = 3000 + Math.random() * 5000;
  setTimeout(async () => {
    let error;
    try {
      await client.sendMessage(rec.chatId, text);
      console.log(`[auto-reply] replied to ${rec.chatName} (${rec.senderNumber})`);
    } catch (err) {
      error = err.message;
      console.warn('[auto-reply] failed:', err.message);
    } finally {
      pendingReplies.delete(rec.chatId);
    }
    events.emit('auto-reply', autoReply.recordReply(rec, text, error));
  }, delay);
}

client.on('disconnected', (reason) => {
  console.warn('[wa] disconnected:', reason);
  setState({ status: 'disconnected', me: null, error: String(reason) });
  // Start again so a new QR code is shown.
  setTimeout(() => start(), 3000);
});

// If WhatsApp Web never gets to the QR code (or to "ready"), say so instead of waiting forever.
const START_TIMEOUT_MS = Number(process.env.WA_START_TIMEOUT_MS) || 120000;
let startTimer = null;

client.on('loading_screen', (percent, message) => {
  console.log(`[wa] loading WhatsApp Web: ${percent}% ${message || ''}`);
  setState({ loading: Number(percent) || 0 });
});

export async function start() {
  setState({ status: 'starting', error: null, loading: 0, pairingCode: null });
  console.log(`[wa] launching Chrome${process.env.CHROME_PATH ? ` (${process.env.CHROME_PATH})` : ''} and opening WhatsApp Web...`);
  clearTimeout(startTimer);
  startTimer = setTimeout(() => {
    if (state.status === 'starting') {
      const msg =
        'WhatsApp Web לא נטען תוך דקתיים. סגור חלונות טרמינל ישנים של המערכת, ונסה "נסה להתחבר שוב". אם זה חוזר, שלח את הפלט מהטרמינל.';
      console.error('[wa] WhatsApp Web did not reach the QR code or ready state in time');
      setState({ status: 'error', error: msg });
    }
  }, START_TIMEOUT_MS);
  try {
    await client.initialize();
  } catch (err) {
    console.error('[wa] failed to start:', err);
    setState({ status: 'error', error: err.message });
  } finally {
    clearTimeout(startTimer);
  }
}

/**
 * Link with a phone number instead of scanning the QR: returns an 8-letter code to type on the phone
 * (WhatsApp > Linked devices > Link a device > Link with phone number instead).
 */
export async function requestPairingCode(phone) {
  const number = String(phone || '').replace(/\D/g, '');
  if (number.length < 8) throw new Error('Enter the full phone number with country code, e.g. 972501234567');
  if (state.status !== 'qr') throw new Error('WhatsApp is not waiting for a new link right now');
  // Stop the library from switching back to QR when the code screen goes idle.
  if (client.options.pairWithPhoneNumber) client.options.pairWithPhoneNumber.phoneNumber = number;
  let code;
  try {
    code = await client.requestPairingCode(number, true);
  } catch (err) {
    // WhatsApp Web sometimes reloads its page right then ("detached Frame"): try once more.
    if (!/detached|context was destroyed/i.test(String(err?.message))) throw err;
    await new Promise((r) => setTimeout(r, 5000));
    code = await client.requestPairingCode(number, true);
  }
  setState({ pairingCode: code });
  return code;
}

export async function reloadHistory() {
  if (state.status !== 'ready') throw new Error('WhatsApp is not connected');
  if (state.history) return; // already running
  loadHistory().catch((err) => console.error('[wa] history load failed:', err));
}

export async function logout() {
  try {
    await client.logout();
  } catch (err) {
    console.warn('[wa] logout:', err.message);
  }
}

export async function stop() {
  try {
    await client.destroy();
  } catch {
    /* ignore */
  }
}

export async function restart() {
  await stop();
  start();
}
