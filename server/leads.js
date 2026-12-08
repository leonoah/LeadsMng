// Leads: one lead per private WhatsApp chat.
// A lead is created automatically from an incoming message (see settings.leads.autoCreate)
// and moves through a status pipeline that you manage from the UI.
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './paths.js';
import { findMatches } from './matcher.js';

export const STATUSES = [
  { id: 'new', label: 'חדש' },
  { id: 'replied', label: 'נענה' },
  { id: 'talking', label: 'בשיחה' },
  { id: 'meeting', label: 'פגישה נקבעה' },
  { id: 'won', label: 'לקוח' },
  { id: 'lost', label: 'לא רלוונטי' },
];
const STATUS_IDS = new Set(STATUSES.map((s) => s.id));
const PHONE_LIKE = /^[+\d\s().-]*$/;
/** A usable person name (not empty, not a phone number). */
export const isRealName = (n) => Boolean(n) && !PHONE_LIKE.test(String(n));

export const DEFAULT_LEAD_SETTINGS = {
  autoCreate: 'matches', // 'matches' = incoming message that contains a search text, 'all' = any new private chat, 'off'
  // When the first message contains one of these texts, the lead gets this source and campaign.
  // Put here the pre-filled text of your Instagram "Send WhatsApp message" ad.
  sourceRules: [],       // [{ text, source, campaign }]
  defaultSource: 'וואטסאפ',
  slaMinutes: 60,        // a lead waiting longer than this for your reply is flagged
  startDate: '',         // 'YYYY-MM-DD': only messages from this day on create leads ('' = no limit)
  startAt: null,         // the same day as epoch seconds (local midnight, computed by the browser)
};

const FILE = path.join(DATA_DIR, 'leads.json');

function load() {
  try {
    return JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch {
    return {};
  }
}
const leads = load(); // chatId -> lead

// Older leads (before names were resolved) may have WhatsApp's internal id as number and the
// phone number as name. Fix them once: the phone-looking name is the real number.
for (const l of Object.values(leads)) {
  const internalId = l.id.endsWith('@lid') && l.number === l.id.split('@')[0];
  if (internalId) l.numberResolved = false;
  if (l.name && !isRealName(l.name)) {
    const digits = l.name.replace(/\D/g, '');
    if (l.numberResolved === false && digits.length >= 8) {
      l.number = digits;
      l.numberResolved = true;
    }
    l.name = '';
  }
}

// Leads you deleted by hand: they are not created again automatically from their chat.
const DISMISSED_FILE = path.join(DATA_DIR, 'dismissed-leads.json');
const dismissed = new Set(
  (() => {
    try {
      return JSON.parse(fs.readFileSync(DISMISSED_FILE, 'utf8'));
    } catch {
      return [];
    }
  })(),
);
function saveDismissed() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(DISMISSED_FILE, JSON.stringify([...dismissed]));
}
export const isDismissed = (id) => dismissed.has(id);

let timer = null;
function save() {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    flush();
  }, 500);
}
export function flush() {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  const tmp = `${FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(leads));
  fs.renameSync(tmp, FILE);
}

export function normalizeLeadSettings(patch = {}, current = DEFAULT_LEAD_SETTINGS) {
  const next = { ...DEFAULT_LEAD_SETTINGS, ...current };
  if (patch.autoCreate !== undefined) next.autoCreate = ['matches', 'all', 'off'].includes(patch.autoCreate) ? patch.autoCreate : 'matches';
  if (patch.sourceRules !== undefined && Array.isArray(patch.sourceRules)) {
    next.sourceRules = patch.sourceRules
      .map((r) => ({
        text: String(r?.text ?? '').trim(),
        source: String(r?.source ?? '').trim() || 'אינסטגרם',
        campaign: String(r?.campaign ?? '').trim(),
      }))
      .filter((r) => r.text);
  }
  if (patch.defaultSource !== undefined) next.defaultSource = String(patch.defaultSource).trim() || 'וואטסאפ';
  if (patch.slaMinutes !== undefined) {
    const n = Number(patch.slaMinutes);
    next.slaMinutes = Number.isFinite(n) ? Math.max(0, Math.min(7 * 24 * 60, Math.round(n))) : next.slaMinutes;
  }
  if (patch.startDate !== undefined) {
    const d = String(patch.startDate || '').trim();
    const at = Number(patch.startAt);
    if (/^\d{4}-\d{2}-\d{2}$/.test(d)) {
      next.startDate = d;
      next.startAt = Number.isFinite(at) && at > 0 ? Math.floor(at) : Math.floor(Date.parse(`${d}T00:00:00`) / 1000);
    } else {
      next.startDate = '';
      next.startAt = null;
    }
  }
  return next;
}

/** Which source/campaign a first message points to. */
export function detectSource(text, cfg) {
  const hay = String(text || '').toLowerCase();
  for (const r of cfg.sourceRules || []) {
    if (hay.includes(r.text.toLowerCase())) return { source: r.source, campaign: r.campaign };
  }
  return { source: cfg.defaultSource || 'וואטסאפ', campaign: '' };
}

/** Should this incoming message create a new lead? */
export function shouldCreateLead(rec, cfg, terms) {
  if (rec.fromMe || rec.isGroup) return false;
  if (!rec.chatId?.endsWith('@c.us') && !rec.chatId?.endsWith('@lid')) return false;
  if (cfg.autoCreate === 'off') return false;
  if (cfg.startAt && (rec.timestamp || 0) < cfg.startAt) return false; // before the lead start date
  if (cfg.autoCreate === 'all') return true;
  // 'matches': a search text or a source rule text in the message
  return findMatches(rec.body, terms).length > 0 || (cfg.sourceRules || []).some((r) => findMatches(rec.body, [r.text]).length);
}

function newLead(rec, cfg) {
  const { source, campaign } = detectSource(rec.body, cfg);
  const now = Math.floor(Date.now() / 1000);
  return {
    id: rec.chatId,
    name: isRealName(rec.senderName) ? rec.senderName : '',
    number: rec.senderNumber,
    numberResolved: rec.numberResolved !== false,
    source,
    campaign,
    status: 'new',
    notes: [],
    followUpAt: null,
    meeting: null,
    firstMessage: rec.body,
    createdAt: rec.timestamp || now,
    lastIncomingAt: null,
    lastOutgoingAt: null,
    updatedAt: now,
  };
}

/**
 * Updates leads from a message. Returns the changed lead or null.
 * live=false for history messages: they move the status automatically only until you change it by hand.
 */
export function processMessage(rec, { cfg, terms, live }) {
  let lead = leads[rec.chatId];
  let changed = false;
  if (!lead) {
    if (dismissed.has(rec.chatId) || !shouldCreateLead(rec, cfg, terms)) return null;
    lead = leads[rec.chatId] = newLead(rec, cfg);
    changed = true;
  }
  if (rec.fromMe) {
    if (!lead.lastOutgoingAt || rec.timestamp > lead.lastOutgoingAt) {
      lead.lastOutgoingAt = rec.timestamp;
      changed = true;
    }
    if ((live || !lead.statusManual) && lead.status === 'new' && rec.timestamp >= lead.createdAt) {
      lead.status = 'replied';
      changed = true;
    }
  } else {
    if (!lead.lastIncomingAt || rec.timestamp > lead.lastIncomingAt) {
      lead.lastIncomingAt = rec.timestamp;
      changed = true;
    }
    if (rec.timestamp < lead.createdAt) {
      lead.createdAt = rec.timestamp;
      lead.firstMessage = rec.body;
      changed = true;
    }
    if (!lead.nameManual && !isRealName(lead.name) && isRealName(rec.senderName)) {
      lead.name = rec.senderName;
      changed = true;
    }
    if (rec.numberResolved !== false && rec.senderNumber && (lead.numberResolved === false || !lead.number)) {
      lead.number = rec.senderNumber;
      lead.numberResolved = true;
      changed = true;
    }
    if ((live || !lead.statusManual) && lead.status === 'replied') {
      lead.status = 'talking';
      changed = true;
    }
  }
  if (!changed) return null;
  lead.updatedAt = Math.floor(Date.now() / 1000);
  save();
  return lead;
}

/** Adds computed flags: waiting for your reply, follow-up due. */
export function withFlags(lead, cfg, now = Date.now() / 1000) {
  const closed = lead.status === 'won' || lead.status === 'lost';
  const waitingSince =
    !closed && lead.lastIncomingAt && (!lead.lastOutgoingAt || lead.lastOutgoingAt < lead.lastIncomingAt) ? lead.lastIncomingAt : null;
  return {
    ...lead,
    waitingSince,
    overdue: Boolean(waitingSince && cfg.slaMinutes && now - waitingSince > cfg.slaMinutes * 60),
    followUpDue: Boolean(!closed && lead.followUpAt && lead.followUpAt <= now),
  };
}

export function getLeads(cfg) {
  return Object.values(leads)
    .map((l) => withFlags(l, cfg))
    .sort((a, b) => Math.max(b.lastIncomingAt || 0, b.createdAt) - Math.max(a.lastIncomingAt || 0, a.createdAt));
}

export function getLead(id) {
  return leads[id];
}

export function createManual(rec, cfg) {
  if (leads[rec.chatId]) return leads[rec.chatId];
  if (dismissed.delete(rec.chatId)) saveDismissed(); // added back by hand
  leads[rec.chatId] = { ...newLead(rec, cfg), source: 'ידני', campaign: '' };
  save();
  return leads[rec.chatId];
}

export function updateLead(id, patch) {
  const lead = leads[id];
  if (!lead) return null;
  if (patch.status !== undefined && STATUS_IDS.has(patch.status)) {
    lead.status = patch.status;
    lead.statusManual = true; // history scans no longer move this lead automatically
  }
  for (const k of ['name', 'source', 'campaign']) if (patch[k] !== undefined) lead[k] = String(patch[k]).slice(0, 200);
  if (patch.name !== undefined) lead.nameManual = Boolean(String(patch.name).trim());
  if (patch.number !== undefined && String(patch.number).replace(/\D/g, '')) {
    lead.number = String(patch.number).replace(/\D/g, '');
    lead.numberResolved = true;
  }
  if (patch.profileName !== undefined) lead.profileName = String(patch.profileName).slice(0, 200);
  if (patch.followUpAt !== undefined) lead.followUpAt = patch.followUpAt ? Math.floor(Number(patch.followUpAt)) || null : null;
  if (patch.meeting !== undefined) lead.meeting = patch.meeting;
  lead.updatedAt = Math.floor(Date.now() / 1000);
  save();
  return lead;
}

export function addNote(id, text) {
  const lead = leads[id];
  if (!lead || !String(text || '').trim()) return null;
  lead.notes.unshift({ at: Math.floor(Date.now() / 1000), text: String(text).trim().slice(0, 4000) });
  lead.updatedAt = Math.floor(Date.now() / 1000);
  save();
  return lead;
}

export function deleteNote(id, at) {
  const lead = leads[id];
  if (!lead) return null;
  lead.notes = lead.notes.filter((n) => n.at !== Number(at));
  save();
  return lead;
}

/** Work you did on a lead by hand: such a lead is never removed automatically. */
export function hasManualWork(lead) {
  return Boolean(
    lead.source === 'ידני' ||
      lead.notes?.length ||
      lead.statusManual ||
      lead.nameManual ||
      lead.meeting ||
      lead.followUpAt,
  );
}

/**
 * After the search texts or lead rules change: removes leads whose chat no longer has an incoming
 * message that would create a lead. Leads you worked on are kept and marked offTerms.
 * messagesByChat: chatId -> messages of that chat. Returns { removed: [ids], kept: [ids] }.
 */
export function pruneLeads(messagesByChat, cfg, terms) {
  const result = { removed: [], kept: [] };
  if (cfg.autoCreate === 'off') return result; // 'off' only stops new leads, it doesn't judge old ones
  for (const lead of Object.values(leads)) {
    const msgs = messagesByChat.get(lead.id) || [];
    const candidates = [...msgs];
    if (lead.firstMessage) candidates.push({ chatId: lead.id, body: lead.firstMessage, fromMe: false, isGroup: false, timestamp: lead.createdAt });
    const matches = candidates.some((m) => shouldCreateLead(m, cfg, terms));
    if (matches) {
      if (lead.offTerms) {
        delete lead.offTerms;
        result.kept.push(lead.id);
      }
      continue;
    }
    if (hasManualWork(lead)) {
      lead.offTerms = true;
      result.kept.push(lead.id);
    } else {
      delete leads[lead.id];
      result.removed.push(lead.id);
    }
  }
  if (result.removed.length || result.kept.length) save();
  return result;
}

export function removeLead(id) {
  const existed = Boolean(leads[id]);
  delete leads[id];
  dismissed.add(id);
  saveDismissed();
  save();
  return existed;
}
