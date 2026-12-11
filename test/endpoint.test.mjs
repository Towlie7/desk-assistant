import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createEndpointer } from '../renderer/voice/endpoint.js';

const loud = () => new Float32Array(320).fill(0.2);
const quiet = () => new Float32Array(320);
const feedN = (ep, make, n) => { let r; for (let i = 0; i < n; i++) r = ep.feed(make()); return r; };

test('waits until speech starts', () => {
  const ep = createEndpointer();
  assert.equal(ep.feed(quiet()), 'waiting');
  assert.equal(ep.feed(quiet()), 'waiting');
  assert.equal(ep.feed(loud()), 'speech');
});

test('ends after 800 ms of silence following speech', () => {
  const ep = createEndpointer();
  feedN(ep, loud, 10);
  assert.equal(feedN(ep, quiet, 39), 'speech');
  assert.equal(ep.feed(quiet()), 'end');
});

test('a short gap does not end speech', () => {
  const ep = createEndpointer();
  feedN(ep, loud, 10);
  assert.equal(feedN(ep, quiet, 20), 'speech');
  assert.equal(ep.feed(loud()), 'speech');
  assert.equal(feedN(ep, quiet, 39), 'speech');
});

test('times out when speech never starts', () => {
  const ep = createEndpointer({ startTimeoutMs: 5000 });
  assert.equal(feedN(ep, quiet, 249), 'waiting');
  assert.equal(ep.feed(quiet()), 'timeout');
});

test('no timeout by default', () => {
  const ep = createEndpointer();
  assert.equal(feedN(ep, quiet, 2000), 'waiting');
});

test('stops at the 20 s cap', () => {
  const ep = createEndpointer();
  assert.equal(feedN(ep, loud, 999), 'speech');
  assert.equal(ep.feed(loud()), 'max');
});
