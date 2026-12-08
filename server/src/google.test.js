import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'google-test-'));
const G = await import('./google.js');

test('renderMeetingMessage fills date, time and tidies empty link', () => {
  const start = Date.UTC(2026, 11, 10, 8, 30) / 1000; // 10:30 in Jerusalem
  const msg = G.renderMeetingMessage('היי {name}, נפגשים ב{date} בשעה {time}. {link}', { name: 'דנה', start, link: '' }, 'Asia/Jerusalem');
  assert.match(msg, /^היי דנה, נפגשים ב.*10\.12.* בשעה 10:30\.$/);
});

test('reminderDue only inside the window and only once', () => {
  const start = 100000;
  assert.equal(G.reminderDue({ start, bookedAt: 0 }, 24, start - 25 * 3600), false);
  assert.equal(G.reminderDue({ start, bookedAt: 0 }, 24, start - 23 * 3600), true);
  assert.equal(G.reminderDue({ start, bookedAt: 0, reminded: true }, 24, start - 23 * 3600), false);
  assert.equal(G.reminderDue({ start, bookedAt: start - 2 * 3600 }, 24, start - 3600), false); // booked inside the window
  assert.equal(G.reminderDue({ start, bookedAt: 0 }, 24, start + 10), false);
});

test('auth url needs credentials and carries offline access', () => {
  assert.throws(() => G.authUrl('http://localhost:3001/api/google/callback'));
  G.setCredentials({ clientId: 'abc.apps.googleusercontent.com', clientSecret: 's' });
  const url = new URL(G.authUrl('http://localhost:3001/api/google/callback', '/'));
  assert.equal(url.searchParams.get('access_type'), 'offline');
  assert.equal(url.searchParams.get('client_id'), 'abc.apps.googleusercontent.com');
  assert.ok(url.searchParams.get('state'));
  assert.equal(G.getStatus().configured, true);
  assert.equal(G.getStatus().connected, false);
});

test('normalizeCalendarSettings clamps numbers', () => {
  const c = G.normalizeCalendarSettings({ durationMinutes: 1, reminderHours: 'x', calendarId: ' ' });
  assert.equal(c.durationMinutes, 5);
  assert.equal(c.reminderHours, 24);
  assert.equal(c.calendarId, 'primary');
});

test('createEvent refreshes the token and posts the event (mocked Google)', async () => {
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    calls.push({ url: String(url), opts });
    if (String(url).startsWith('https://oauth2.googleapis.com/token')) {
      const body = new URLSearchParams(opts.body);
      if (body.get('grant_type') === 'authorization_code') {
        return new Response(JSON.stringify({ access_token: 'A1', refresh_token: 'R1', expires_in: 3600 }), { status: 200 });
      }
      return new Response(JSON.stringify({ access_token: 'A2', expires_in: 3600 }), { status: 200 });
    }
    if (String(url).includes('/events')) {
      return new Response(JSON.stringify({ id: 'ev1', htmlLink: 'https://cal/ev1', hangoutLink: 'https://meet/x' }), { status: 200 });
    }
    return new Response('{}', { status: 404 });
  };
  try {
    G.setCredentials({ clientId: 'id', clientSecret: 'secret' });
    const state = new URL(G.authUrl('http://localhost:3001/api/google/callback', 'http://localhost:5173/')).searchParams.get('state');
    await assert.rejects(G.handleCallback({ code: 'c', state: 'wrong' }));
    const back = await G.handleCallback({ code: 'c', state });
    assert.equal(back, 'http://localhost:5173/');
    assert.equal(G.getStatus().connected, true);
    const cfg = G.normalizeCalendarSettings({ timeZone: 'Asia/Jerusalem' });
    const ev = await G.createEvent(cfg, { title: 'פגישה עם דנה', start: 1000, end: 2800, addMeet: true });
    assert.deepEqual(ev, { eventId: 'ev1', htmlLink: 'https://cal/ev1', meetLink: 'https://meet/x' });
    const post = calls.at(-1);
    assert.match(post.url, /calendars\/primary\/events\?conferenceDataVersion=1$/);
    assert.equal(post.opts.headers.Authorization, 'Bearer A1');
    const body = JSON.parse(post.opts.body);
    assert.equal(body.start.timeZone, 'Asia/Jerusalem');
    assert.ok(body.conferenceData.createRequest.requestId);
  } finally {
    globalThis.fetch = realFetch;
  }
});
