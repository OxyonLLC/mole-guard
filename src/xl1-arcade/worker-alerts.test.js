import { test } from 'node:test';
import assert from 'node:assert/strict';
import { safeReason, createFailureAlerts } from './worker-alerts.js';

test('safeReason keeps only a short [a-z0-9_] code: no URLs, hosts or secrets', () => {
  assert.equal(safeReason(new Error('xl1_chain_mismatch')), 'xl1_chain_mismatch');
  assert.equal(safeReason({ code: 'ETIMEDOUT', message: 'connect https://user:pw@rpc.example/x' }), 'ETIMEDOUT');
  const r = safeReason(new Error('fetch failed https://rpc.example.com/v1?apikey=SECRET123'));
  assert.ok(!/[:/.?=]/.test(r) && r.length <= 60);
  assert.equal(safeReason(null), 'unknown');
  assert.equal(safeReason(Object.assign(new Error(''), { name: 'TypeError' })), 'TypeError');
});

test('posts once at the threshold, not on every failure, then once on recovery', () => {
  const posts = []; const a = createFailureAlerts({ post: e => posts.push(e) });
  a.failed('ETIMEDOUT'); a.failed('ETIMEDOUT');
  assert.equal(posts.length, 0);
  a.failed('ETIMEDOUT'); a.failed('ETIMEDOUT'); a.failed('ETIMEDOUT');
  assert.equal(posts.length, 1);
  assert.equal(posts[0].source, 'ARCADE'); assert.equal(posts[0].outcome, 'fail');
  assert.equal(posts[0].fields.Reason, 'ETIMEDOUT');
  a.ok();
  assert.equal(posts.length, 2); assert.match(posts[1].title, /recovered/); assert.equal(posts[1].fields['Failed cycles'], '5');
  a.ok();
  assert.equal(posts.length, 2, 'a normal success posts nothing');
});

test('a short blip under the threshold posts nothing, and the count resets', () => {
  const posts = []; const a = createFailureAlerts({ post: e => posts.push(e) });
  a.failed('x'); a.failed('x'); a.ok(); a.failed('x'); a.failed('x');
  assert.equal(posts.length, 0); assert.equal(a.inARow, 2);
});

test('a throwing or rejecting Discord post never breaks the worker', () => {
  const a = createFailureAlerts({ threshold: 1, post: () => { throw new Error('discord down'); } });
  assert.doesNotThrow(() => a.failed('x'));
  const b = createFailureAlerts({ threshold: 1, post: () => Promise.reject(new Error('rate limited')) });
  assert.doesNotThrow(() => { b.failed('x'); b.ok(); });
});
