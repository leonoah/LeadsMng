import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTerms, findMatches, filterMessages } from './matcher.js';

test('normalizeTerms trims, drops empties and duplicates', () => {
  assert.deepEqual(normalizeTerms([' ליד ', '', 'Lead', 'lead', null]), ['ליד', 'Lead']);
});

test('findMatches is case-insensitive and supports Hebrew', () => {
  assert.deepEqual(findMatches('Hi, I want a PRICE quote', ['price', 'ליד']), ['price']);
  assert.deepEqual(findMatches('אשמח להצעת מחיר', ['מחיר']), ['מחיר']);
  assert.deepEqual(findMatches('hello', []), []);
});

test('filterMessages by scope, query and chat', () => {
  const msgs = [
    { id: '1', chatId: 'a', chatName: 'Dana', senderName: 'Dana', senderNumber: '972501', body: 'מה המחיר?' },
    { id: '2', chatId: 'b', chatName: 'Group', senderName: 'Avi', senderNumber: '972502', body: 'שלום' },
  ];
  assert.equal(filterMessages(msgs, { scope: 'all' }).length, 2);
  const m = filterMessages(msgs, { scope: 'matches', terms: ['מחיר'] });
  assert.equal(m.length, 1);
  assert.deepEqual(m[0].matchedTerms, ['מחיר']);
  assert.equal(filterMessages(msgs, { q: 'avi' }).length, 1);
  assert.equal(filterMessages(msgs, { chatId: 'a' }).length, 1);
});
