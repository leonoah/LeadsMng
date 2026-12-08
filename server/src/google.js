// Google Calendar integration (OAuth 2.0 + Calendar REST API, no extra SDK).
// One-time setup: create an OAuth client in Google Cloud Console (see README),
// paste its Client ID and Secret in the settings, then press "Connect".
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR } from './paths.js';

const FILE = path.join(DATA_DIR, 'google.json'); // client credentials + tokens (git-ignored with data/)
const SCOPE = 'https://www.googleapis.com/auth/calendar.events';
const API = 'https://www.googleapis.com/calendar/v3';

export const DEFAULT_CALENDAR_SETTINGS = {
  calendarId: 'primary',
  timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Jerusalem',
  durationMinutes: 30,
  title: 'פגישה עם {name}',
  addMeet: false,          // add a Google Meet link to the event
  location: '',
  sendConfirmation: true,  // WhatsApp message to the lead after booking
  confirmationMessage: 'היי {name}, קבענו פגישה ל{date} בשעה {time}. {link}\nנתראה!',
  sendReminder: true,      // WhatsApp reminder before the meeting
  reminderHours: 24,
  reminderMessage: 'היי {name}, תזכורת: נפגשים {date} בשעה {time}. {link}',
};

export function normalizeCalendarSettings(patch = {}, current = DEFAULT_CALENDAR_SETTINGS) {
  const next = { ...DEFAULT_CALENDAR_SETTINGS, ...current };
  for (const k of ['calendarId', 'timeZone', 'title', 'location', 'confirmationMessage', 'reminderMessage']) {
    if (patch[k] !== undefined) next[k] = String(patch[k]).slice(0, 2000);
  }
  if (!next.calendarId.trim()) next.calendarId = 'primary';
  for (const k of ['addMeet', 'sendConfirmation', 'sendReminder']) if (patch[k] !== undefined) next[k] = Boolean(patch[k]);
  for (const [k, min, max] of [['durationMinutes', 5, 600], ['reminderHours', 1, 168]]) {
    if (patch[k] !== undefined) {
      const n = Number(patch[k]);
      if (Number.isFinite(n)) next[k] = Math.max(min, Math.min(max, Math.round(n)));
    }
  }
  return next;
}

function load() {
  try {
    return JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch {
    return {};
  }
}
let g = load(); // { clientId, clientSecret, tokens: { access_token, refresh_token, expires_at }, email, pendingState }
function save() {
  fs.writeFileSync(FILE, JSON.stringify(g, null, 2), { mode: 0o600 });
}

export function getStatus() {
  return {
    configured: Boolean(g.clientId && g.clientSecret),
    connected: Boolean(g.tokens?.refresh_token),
    clientId: g.clientId || '',
    email: g.email || '',
  };
}

export function setCredentials({ clientId, clientSecret }) {
  if (clientId !== undefined) g.clientId = String(clientId).trim();
  if (clientSecret !== undefined && String(clientSecret).trim()) g.clientSecret = String(clientSecret).trim();
  save();
  return getStatus();
}

export function disconnect() {
  delete g.tokens;
  delete g.email;
  save();
  return getStatus();
}

export function authUrl(redirectUri, returnTo) {
  if (!g.clientId || !g.clientSecret) throw new Error('חסרים Client ID ו-Client Secret');
  g.pendingState = { value: crypto.randomBytes(16).toString('hex'), redirectUri, returnTo };
  save();
  const p = new URLSearchParams({
    client_id: g.clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: `${SCOPE} openid email`,
    access_type: 'offline',
    prompt: 'consent',
    state: g.pendingState.value,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${p}`;
}

async function tokenRequest(params) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: g.clientId, client_secret: g.clientSecret, ...params }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`Google: ${data.error_description || data.error || res.status}`);
  return data;
}

/** Handles the OAuth redirect. Returns the URL to send the browser back to. */
export async function handleCallback({ code, state, error }) {
  const pending = g.pendingState;
  if (error) throw new Error(`Google: ${error}`);
  if (!pending || state !== pending.value) throw new Error('Invalid OAuth state, try connecting again');
  const data = await tokenRequest({ code, grant_type: 'authorization_code', redirect_uri: pending.redirectUri });
  g.tokens = {
    access_token: data.access_token,
    refresh_token: data.refresh_token || g.tokens?.refresh_token,
    expires_at: Date.now() + (data.expires_in - 60) * 1000,
  };
  if (data.id_token) {
    try {
      g.email = JSON.parse(Buffer.from(data.id_token.split('.')[1], 'base64url').toString()).email;
    } catch {
      /* ignore */
    }
  }
  delete g.pendingState;
  save();
  return pending.returnTo || '/';
}

async function accessToken() {
  if (!g.tokens?.refresh_token) throw new Error('יומן Google לא מחובר');
  if (g.tokens.access_token && Date.now() < g.tokens.expires_at) return g.tokens.access_token;
  try {
    const data = await tokenRequest({ refresh_token: g.tokens.refresh_token, grant_type: 'refresh_token' });
    g.tokens.access_token = data.access_token;
    g.tokens.expires_at = Date.now() + (data.expires_in - 60) * 1000;
    save();
    return g.tokens.access_token;
  } catch (err) {
    if (/invalid_grant/i.test(err.message)) {
      disconnect();
      throw new Error('החיבור ליומן Google פג. התחבר מחדש בהגדרות.');
    }
    throw err;
  }
}

async function call(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${await accessToken()}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Google Calendar: ${data.error?.message || res.status}`);
  return data;
}

const cal = (cfg) => `${API}/calendars/${encodeURIComponent(cfg.calendarId || 'primary')}`;

/** Events between two unix times (for showing what is already booked that day). */
export async function listEvents(cfg, from, to) {
  const p = new URLSearchParams({
    timeMin: new Date(from * 1000).toISOString(),
    timeMax: new Date(to * 1000).toISOString(),
    singleEvents: 'true',
    orderBy: 'startTime',
    maxResults: '50',
  });
  const data = await call('GET', `${cal(cfg)}/events?${p}`);
  return (data.items || []).map((e) => ({
    id: e.id,
    title: e.summary || '(ללא כותרת)',
    start: e.start?.dateTime ? Date.parse(e.start.dateTime) / 1000 : Date.parse(e.start?.date) / 1000,
    end: e.end?.dateTime ? Date.parse(e.end.dateTime) / 1000 : Date.parse(e.end?.date) / 1000,
    allDay: !e.start?.dateTime,
  }));
}

export async function createEvent(cfg, { title, description, start, end, addMeet, location }) {
  const body = {
    summary: title,
    description,
    location: location || undefined,
    start: { dateTime: new Date(start * 1000).toISOString(), timeZone: cfg.timeZone },
    end: { dateTime: new Date(end * 1000).toISOString(), timeZone: cfg.timeZone },
  };
  if (addMeet) {
    body.conferenceData = { createRequest: { requestId: crypto.randomUUID(), conferenceSolutionKey: { type: 'hangoutsMeet' } } };
  }
  const e = await call('POST', `${cal(cfg)}/events${addMeet ? '?conferenceDataVersion=1' : ''}`, body);
  return { eventId: e.id, htmlLink: e.htmlLink, meetLink: e.hangoutLink || '' };
}

export async function deleteEvent(cfg, eventId) {
  try {
    await call('DELETE', `${cal(cfg)}/events/${encodeURIComponent(eventId)}`);
  } catch (err) {
    if (!/404|410|Not Found|deleted/i.test(err.message)) throw err;
  }
}

/** Fills {name} {date} {time} {link} in a message template. */
export function renderMeetingMessage(template, { name, start, link, location }, timeZone) {
  const d = new Date(start * 1000);
  const date = new Intl.DateTimeFormat('he-IL', { weekday: 'long', day: 'numeric', month: 'numeric', timeZone }).format(d);
  const time = new Intl.DateTimeFormat('he-IL', { hour: '2-digit', minute: '2-digit', timeZone }).format(d);
  return template
    .replaceAll('{name}', name || '')
    .replaceAll('{date}', date)
    .replaceAll('{time}', time)
    .replaceAll('{link}', link || '')
    .replaceAll('{location}', location || '')
    .replace(/[ \t]+([,.!?])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .trim();
}

/** Should a reminder be sent now? Only for meetings booked before the reminder window started. */
export function reminderDue(meeting, hours, now = Date.now() / 1000) {
  if (!meeting?.start || meeting.reminded) return false;
  const windowStart = meeting.start - hours * 3600;
  return now >= windowStart && now < meeting.start && (meeting.bookedAt || 0) < windowStart;
}
