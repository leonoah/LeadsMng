// Auto-reply: decides whether an incoming message should get an automatic reply.
// Pure logic lives in shouldAutoReply() so it can be tested without WhatsApp.
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './paths.js';
import { findMatches } from './matcher.js';

export const DEFAULT_AUTO_REPLY = {
  enabled: false,
  message: 'היי {name}, תודה על הפנייה! קיבלנו את ההודעה ונחזור אליך בהקדם.',
  trigger: 'matches',   // 'matches' = only messages that contain a search text, 'all' = every incoming private message
  includeGroups: false, // replying inside groups is noisy and risky, off by default
  cooldownHours: 24,    // reply at most once per chat in this window
};

const STATE_FILE = path.join(DATA_DIR, 'auto-replies.json');
const MAX_AGE_SECONDS = 5 * 60; // never reply to old messages (history, or backlog after being offline)
const LOG_SIZE = 200;

function load() {
  try {
    const s = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    return { lastByChat: s.lastByChat || {}, log: s.log || [] };
  } catch {
    return { lastByChat: {}, log: [] };
  }
}
const state = load();

function save() {
  const tmp = `${STATE_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state));
  fs.renameSync(tmp, STATE_FILE);
}

export function normalizeAutoReply(patch = {}, current = DEFAULT_AUTO_REPLY) {
  const next = { ...DEFAULT_AUTO_REPLY, ...current };
  if (patch.enabled !== undefined) next.enabled = Boolean(patch.enabled);
  if (patch.message !== undefined) next.message = String(patch.message).slice(0, 4000);
  if (patch.trigger !== undefined) next.trigger = patch.trigger === 'all' ? 'all' : 'matches';
  if (patch.includeGroups !== undefined) next.includeGroups = Boolean(patch.includeGroups);
  if (patch.cooldownHours !== undefined) {
    const n = Number(patch.cooldownHours);
    next.cooldownHours = Number.isFinite(n) ? Math.max(0, Math.min(24 * 30, n)) : next.cooldownHours;
  }
  return next;
}

/**
 * Returns { reply: true } or { reply: false, reason }.
 * rec: stored message record, cfg: settings.autoReply, terms: search texts.
 */
export function shouldAutoReply(rec, cfg, terms, { now = Date.now() / 1000, lastReplyAt } = {}) {
  if (!cfg?.enabled) return { reply: false, reason: 'disabled' };
  if (!cfg.message?.trim()) return { reply: false, reason: 'empty message' };
  if (rec.fromMe) return { reply: false, reason: 'own message' };
  if (rec.chatId === 'status@broadcast' || rec.chatId?.endsWith('@newsletter')) return { reply: false, reason: 'status/channel' };
  if (rec.isGroup && !cfg.includeGroups) return { reply: false, reason: 'group' };
  if (now - rec.timestamp > MAX_AGE_SECONDS) return { reply: false, reason: 'old message' };
  if (cfg.trigger !== 'all' && !findMatches(rec.body, terms).length) return { reply: false, reason: 'no match' };
  if (lastReplyAt && now - lastReplyAt < cfg.cooldownHours * 3600) return { reply: false, reason: 'cooldown' };
  return { reply: true };
}

export function renderMessage(template, rec) {
  const name = rec.fromMe || /^\d+$/.test(rec.senderName || '') ? '' : rec.senderName || '';
  return template
    .replaceAll('{name}', name)
    .replaceAll('{number}', rec.senderNumber || '')
    .replace(/[ \t]+([,.!?])/g, '$1') // "היי , תודה" -> "היי, תודה" when the name is empty
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

export function lastReplyAt(chatId) {
  return state.lastByChat[chatId];
}

export function recordReply(rec, text, error) {
  const now = Math.floor(Date.now() / 1000);
  if (!error) state.lastByChat[rec.chatId] = now;
  const entry = {
    at: now,
    chatId: rec.chatId,
    chatName: rec.chatName,
    senderName: rec.senderName,
    senderNumber: rec.senderNumber,
    incoming: rec.body,
    reply: text,
    ok: !error,
    error: error ? String(error) : undefined,
  };
  state.log.unshift(entry);
  state.log.length = Math.min(state.log.length, LOG_SIZE);
  save();
  return entry;
}

export function getLog() {
  return state.log;
}
