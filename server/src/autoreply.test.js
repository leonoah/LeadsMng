import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shouldAutoReply, renderMessage, normalizeAutoReply } from './autoreply.js';

const now = 1_800_000_000;
const cfg = normalizeAutoReply({ enabled: true, message: 'היי {name}, תודה!' });
const rec = { chatId: '972501@c.us', isGroup: false, fromMe: false, senderName: 'דנה', senderNumber: '972501', body: 'כמה המחיר?', timestamp: now - 10 };

test('replies to a fresh matching private message', () => {
  assert.deepEqual(shouldAutoReply(rec, cfg, ['מחיר'], { now }), { reply: true });
});

test('guards', () => {
  const r = (patch, c = cfg, terms = ['מחיר'], opts = {}) => shouldAutoReply({ ...rec, ...patch }, c, terms, { now, ...opts }).reason;
  assert.equal(r({}, { ...cfg, enabled: false }), 'disabled');
  assert.equal(r({ fromMe: true }), 'own message');
  assert.equal(r({ isGroup: true }), 'group');
  assert.equal(r({ timestamp: now - 3600 }), 'old message');
  assert.equal(r({ body: 'שלום' }), 'no match');
  assert.equal(r({}, cfg, ['מחיר'], { lastReplyAt: now - 3600 }), 'cooldown');
  assert.equal(r({}, cfg, ['מחיר'], { lastReplyAt: now - 25 * 3600 }), undefined);
  assert.equal(r({ body: 'שלום' }, { ...cfg, trigger: 'all' }), undefined);
  assert.equal(r({ isGroup: true }, { ...cfg, includeGroups: true }), undefined);
});

test('renderMessage fills placeholders and tidies a missing name', () => {
  assert.equal(renderMessage('היי {name}, תודה!', rec), 'היי דנה, תודה!');
  assert.equal(renderMessage('היי {name}, תודה!', { ...rec, senderName: '972501' }), 'היי, תודה!');
  assert.equal(renderMessage('מספר: {number}', rec), 'מספר: 972501');
});
