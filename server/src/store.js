// Very small JSON-file store for messages and settings.
// Files live in server/data/ (git-ignored).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeTerms } from './matcher.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = process.env.DATA_DIR || path.resolve(__dirname, '..', 'data');
const MESSAGES_FILE = path.join(DATA_DIR, 'messages.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');

const DEFAULT_SETTINGS = {
  terms: [],            // search texts; a message matches if it contains any of them
  historyPerChat: 50,   // how many past messages to load from every chat on connect
  includeGroups: true,  // also track group chats
  autoExcel: true,      // keep data/matches.xlsx updated automatically
};

fs.mkdirSync(DATA_DIR, { recursive: true });

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(file, data) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, file);
}

const messages = new Map(); // id -> message
for (const m of readJson(MESSAGES_FILE, [])) messages.set(m.id, m);

let settings = { ...DEFAULT_SETTINGS, ...readJson(SETTINGS_FILE, {}) };

let saveTimer = null;
function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    writeJsonAtomic(MESSAGES_FILE, [...messages.values()]);
  }, 1000);
}

export function flush() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  writeJsonAtomic(MESSAGES_FILE, [...messages.values()]);
}

/** Adds or updates a message. Returns true if it is new. */
export function upsertMessage(m) {
  const isNew = !messages.has(m.id);
  messages.set(m.id, m);
  scheduleSave();
  return isNew;
}

/** All messages, newest first. */
export function getMessages() {
  return [...messages.values()].sort((a, b) => b.timestamp - a.timestamp);
}

export function getChats() {
  const chats = new Map();
  for (const m of messages.values()) {
    const c = chats.get(m.chatId) || { id: m.chatId, name: m.chatName, isGroup: m.isGroup, count: 0, last: 0 };
    c.count += 1;
    if (m.timestamp > c.last) {
      c.last = m.timestamp;
      c.name = m.chatName || c.name;
    }
    chats.set(m.chatId, c);
  }
  return [...chats.values()].sort((a, b) => b.last - a.last);
}

export function clearMessages() {
  messages.clear();
  flush();
}

export function getSettings() {
  return settings;
}

export function updateSettings(patch) {
  const next = { ...settings };
  if (patch.terms !== undefined) next.terms = normalizeTerms(patch.terms);
  if (patch.historyPerChat !== undefined) {
    const n = Number(patch.historyPerChat);
    next.historyPerChat = Number.isFinite(n) ? Math.max(0, Math.min(5000, Math.round(n))) : settings.historyPerChat;
  }
  if (patch.includeGroups !== undefined) next.includeGroups = Boolean(patch.includeGroups);
  if (patch.autoExcel !== undefined) next.autoExcel = Boolean(patch.autoExcel);
  settings = next;
  writeJsonAtomic(SETTINGS_FILE, settings);
  return settings;
}
