import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.ACCESS_TOKEN = 's3cret';
const { requireToken, tokenMatches } = await import('./auth.js');

function run(req) {
  let status = 200;
  let nextCalled = false;
  const res = { status: (s) => ((status = s), res), json: () => res };
  requireToken({ headers: {}, query: {}, ...req }, res, () => (nextCalled = true));
  return nextCalled ? 'next' : status;
}

test('token required for API calls when ACCESS_TOKEN is set', () => {
  assert.equal(run({ path: '/api/leads' }), 401);
  assert.equal(run({ path: '/api/leads', headers: { authorization: 'Bearer wrong' } }), 401);
  assert.equal(run({ path: '/api/leads', headers: { authorization: 'Bearer s3cret' } }), 'next');
  assert.equal(run({ path: '/api/export', query: { token: 's3cret' } }), 'next');
  assert.equal(run({ path: '/api/google/callback' }), 'next');
  assert.equal(run({ path: '/' }), 'next');
  assert.equal(tokenMatches('s3cret'), true);
  assert.equal(tokenMatches('s3cre'), false);
});
