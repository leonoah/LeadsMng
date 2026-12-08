import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'leads-test-'));
const L = await import('./leads.js');

const cfg = L.normalizeLeadSettings({ sourceRules: [{ text: 'ראיתי את המודעה', campaign: 'קיץ' }] });
const base = { chatId: '972501@c.us', isGroup: false, fromMe: false, senderName: 'דנה', senderNumber: '972501', body: 'היי, ראיתי את המודעה באינסטגרם', timestamp: 1000 };

test('creates a lead from an Instagram ad message with source and campaign', () => {
  const lead = L.processMessage(base, { cfg, terms: [], live: true });
  assert.equal(lead.status, 'new');
  assert.equal(lead.source, 'אינסטגרם');
  assert.equal(lead.campaign, 'קיץ');
  assert.equal(lead.name, 'דנה');
});

test('does not create leads from groups, own messages or non-matching text', () => {
  assert.equal(L.processMessage({ ...base, chatId: 'g@g.us', isGroup: true }, { cfg, terms: [], live: true }), null);
  assert.equal(L.processMessage({ ...base, chatId: '1@c.us', fromMe: true }, { cfg, terms: [], live: true }), null);
  assert.equal(L.processMessage({ ...base, chatId: '2@c.us', body: 'שלום' }, { cfg, terms: [], live: true }), null);
  assert.ok(L.processMessage({ ...base, chatId: '3@c.us', body: 'כמה המחיר' }, { cfg, terms: ['מחיר'], live: true }));
});

test('status moves new -> replied -> talking, history stops after a manual change', () => {
  L.updateLead(base.chatId, { status: 'new' }); // manual
  L.processMessage({ ...base, fromMe: true, timestamp: 1100 }, { cfg, terms: [], live: false });
  assert.equal(L.getLead(base.chatId).status, 'new');
  L.processMessage({ ...base, fromMe: true, timestamp: 1200 }, { cfg, terms: [], live: true });
  assert.equal(L.getLead(base.chatId).status, 'replied');
  L.processMessage({ ...base, body: 'מתי אפשר?', timestamp: 1300 }, { cfg, terms: [], live: true });
  assert.equal(L.getLead(base.chatId).status, 'talking');
});

test('history scan moves an untouched lead', () => {
  const c = '972777@c.us';
  L.processMessage({ ...base, chatId: c }, { cfg, terms: [], live: false });
  L.processMessage({ ...base, chatId: c, fromMe: true, timestamp: 1100 }, { cfg, terms: [], live: false });
  assert.equal(L.getLead(c).status, 'replied');
  L.processMessage({ ...base, chatId: c, timestamp: 1200 }, { cfg, terms: [], live: false });
  assert.equal(L.getLead(c).status, 'talking');
});

test('flags: waiting for reply and overdue', () => {
  const lead = L.getLead(base.chatId);
  const f = L.withFlags(lead, { slaMinutes: 60 }, 1300 + 3601);
  assert.equal(f.waitingSince, 1300);
  assert.equal(f.overdue, true);
  assert.equal(L.withFlags({ ...lead, status: 'won' }, { slaMinutes: 60 }, 99999).waitingSince, null);
  assert.equal(L.withFlags({ ...lead, followUpAt: 10 }, { slaMinutes: 60 }, 20).followUpDue, true);
});

test('update, notes and invalid status', () => {
  L.updateLead(base.chatId, { status: 'nope', campaign: 'חורף' });
  assert.equal(L.getLead(base.chatId).status, 'talking');
  assert.equal(L.getLead(base.chatId).campaign, 'חורף');
  L.addNote(base.chatId, 'רוצה הצעה עד יום ראשון');
  assert.equal(L.getLead(base.chatId).notes.length, 1);
  L.flush();
});

test('names: phone-looking names are replaced, manual names are kept, @lid numbers get resolved', () => {
  assert.equal(L.isRealName('+972 54-667-0766'), false);
  assert.equal(L.isRealName('מייק'), true);
  const c = '280208095592677@lid';
  L.processMessage({ ...base, chatId: c, senderName: '+972 54-667-0766', senderNumber: '280208095592677', numberResolved: false }, { cfg, terms: [], live: true });
  assert.equal(L.getLead(c).name, '');
  assert.equal(L.getLead(c).numberResolved, false);
  L.processMessage({ ...base, chatId: c, senderName: 'Mike', senderNumber: '972546670766', numberResolved: true, timestamp: 2000 }, { cfg, terms: [], live: true });
  assert.equal(L.getLead(c).name, 'Mike');
  assert.equal(L.getLead(c).number, '972546670766');
  L.updateLead(c, { name: 'מייק כהן' });
  L.processMessage({ ...base, chatId: c, senderName: 'Other', timestamp: 3000 }, { cfg, terms: [], live: true });
  assert.equal(L.getLead(c).name, 'מייק כהן');
  L.flush();
});

test('pruneLeads removes non-matching leads, keeps the ones you worked on', () => {
  const c = L.normalizeLeadSettings({});
  const m = (chatId, body) => ({ ...base, chatId, body, senderName: 'x' });
  L.processMessage(m('p1@c.us', 'מה המחיר של קורס'), { cfg: c, terms: ['קורס'], live: true });
  L.processMessage(m('p2@c.us', 'רוצה לשמוע על סדנה'), { cfg: c, terms: ['סדנה'], live: true });
  L.processMessage(m('p3@c.us', 'רוצה לשמוע על סדנה'), { cfg: c, terms: ['סדנה'], live: true });
  L.addNote('p3@c.us', 'דיברנו בטלפון');
  const byChat = new Map([
    ['p1@c.us', [m('p1@c.us', 'מה המחיר של קורס')]],
    ['p2@c.us', [m('p2@c.us', 'רוצה לשמוע על סדנה')]],
    ['p3@c.us', [m('p3@c.us', 'רוצה לשמוע על סדנה')]],
  ]);
  const r = L.pruneLeads(byChat, c, ['קורס']);
  assert.ok(L.getLead('p1@c.us'));
  assert.equal(L.getLead('p2@c.us'), undefined);
  assert.ok(r.removed.includes('p2@c.us'));
  assert.equal(L.getLead('p3@c.us').offTerms, true);
  // matching again clears the mark; 'off' never removes anything
  L.pruneLeads(byChat, c, ['קורס', 'סדנה']);
  assert.equal(L.getLead('p3@c.us').offTerms, undefined);
  assert.deepEqual(L.pruneLeads(byChat, { ...c, autoCreate: 'off' }, []).removed, []);
});

test('a lead you delete is not created again automatically, adding it by hand brings it back', () => {
  const c = L.normalizeLeadSettings({});
  const rec = { ...base, chatId: 'd1@c.us', body: 'מחיר קורס' };
  assert.ok(L.processMessage(rec, { cfg: c, terms: ['קורס'], live: true }));
  L.removeLead('d1@c.us');
  assert.equal(L.processMessage({ ...rec, timestamp: 2000 }, { cfg: c, terms: ['קורס'], live: true }), null);
  assert.equal(L.getLead('d1@c.us'), undefined);
  L.createManual(rec, c);
  assert.ok(L.getLead('d1@c.us'));
  assert.equal(L.isDismissed('d1@c.us'), false);
});

test('lead start date: older messages do not create leads, the rebuild removes them', () => {
  const c = L.normalizeLeadSettings({ startDate: '2026-01-01', startAt: 1767225600 });
  assert.equal(c.startDate, '2026-01-01');
  const old = { ...base, chatId: 's1@c.us', body: 'מחיר קורס', timestamp: 1767225600 - 10 };
  const fresh = { ...base, chatId: 's2@c.us', body: 'מחיר קורס', timestamp: 1767225600 + 10 };
  assert.equal(L.processMessage(old, { cfg: c, terms: ['קורס'], live: false }), null);
  assert.ok(L.processMessage(fresh, { cfg: c, terms: ['קורס'], live: false }));
  // a lead created before the date was set is removed by the rebuild
  L.processMessage(old, { cfg: L.normalizeLeadSettings({}), terms: ['קורס'], live: false });
  assert.ok(L.getLead('s1@c.us'));
  L.pruneLeads(new Map([['s1@c.us', [old]], ['s2@c.us', [fresh]]]), c, ['קורס']);
  assert.equal(L.getLead('s1@c.us'), undefined);
  assert.ok(L.getLead('s2@c.us'));
  assert.equal(L.normalizeLeadSettings({ startDate: '' }, c).startAt, null);
});
