// "New messages" counter: incoming messages in private chats that arrived after you last
// opened that chat in LeadsMng (or after you last wrote in it, from anywhere).
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './paths.js';

const FILE = path.join(DATA_DIR, 'read-state.json');

function load() {
  try {
    const s = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    return { baseline: Number(s.baseline) || 0, chats: s.chats || {} };
  } catch {
    // First run: everything that already exists counts as read.
    return { baseline: Math.floor(Date.now() / 1000), chats: {} };
  }
}

let state = load();
if (!fs.existsSync(FILE)) save();

function save() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state));
  fs.renameSync(tmp, FILE);
}

/** For tests. */
export function _reset(next) {
  state = { baseline: 0, chats: {}, ...next };
}

/** Marks a chat as read up to `at` (seconds, default now). */
export function markRead(chatId, at = Math.floor(Date.now() / 1000)) {
  if (!chatId) return;
  if ((state.chats[chatId] || 0) >= at) return;
  state.chats[chatId] = at;
  save();
}

/** Marks every chat as read. */
export function markAllRead(at = Math.floor(Date.now() / 1000)) {
  state = { baseline: at, chats: {} };
  save();
}

/** { total, chats: { chatId: count } } for the given messages. */
export function compute(messages) {
  const lastMine = {};
  for (const m of messages) {
    if (m.fromMe && m.timestamp > (lastMine[m.chatId] || 0)) lastMine[m.chatId] = m.timestamp;
  }
  const chats = {};
  let total = 0;
  for (const m of messages) {
    if (m.fromMe || m.isGroup) continue;
    const seen = Math.max(state.baseline, state.chats[m.chatId] || 0, lastMine[m.chatId] || 0);
    if (m.timestamp <= seen) continue;
    chats[m.chatId] = (chats[m.chatId] || 0) + 1;
    total++;
  }
  return { total, chats };
}
