import { test } from 'node:test';
import assert from 'node:assert/strict';
process.env.DATA_DIR = (await import('node:fs')).mkdtempSync((await import('node:os')).tmpdir() + '/unread-');
const unread = await import('./unread.js');

const msg = (chatId, timestamp, extra = {}) => ({ chatId, timestamp, fromMe: false, isGroup: false, ...extra });

test('counts incoming messages after the baseline, per chat', () => {
  unread._reset({ baseline: 100 });
  const r = unread.compute([msg('a', 90), msg('a', 110), msg('a', 120), msg('b', 130)]);
  assert.deepEqual(r, { total: 3, chats: { a: 2, b: 1 } });
});

test('ignores groups and my own messages, and my reply clears the chat', () => {
  unread._reset({ baseline: 0 });
  const r = unread.compute([
    msg('g', 10, { isGroup: true }),
    msg('a', 10),
    msg('a', 20, { fromMe: true }),
    msg('a', 30),
  ]);
  assert.deepEqual(r, { total: 1, chats: { a: 1 } });
});

test('markRead clears a chat up to that time', () => {
  unread._reset({ baseline: 0 });
  unread.markRead('a', 15);
  const r = unread.compute([msg('a', 10), msg('a', 20), msg('b', 5)]);
  assert.deepEqual(r, { total: 2, chats: { a: 1, b: 1 } });
  unread.markAllRead(100);
  assert.equal(unread.compute([msg('a', 50)]).total, 0);
});
