import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSendQueue } from '../renderer/voice/queue.js';

const deferred = () => { let resolve, reject; const p = new Promise((a, b) => { resolve = a; reject = b; }); return { p, resolve, reject }; };
const tick = () => new Promise((r) => setImmediate(r));

test('sends one at a time, in order', async () => {
  const sent = []; const waits = [];
  const q = createSendQueue((t) => { sent.push(t); const d = deferred(); waits.push(d); return d.p; });
  const a = q.push('a'); const b = q.push('b');
  await tick();
  assert.deepEqual(sent, ['a']);
  assert.equal(q.pending, 2);
  waits[0].resolve(); await a; await tick();
  assert.deepEqual(sent, ['a', 'b']);
  assert.equal(q.pending, 1);
  waits[1].resolve(); await b;
  assert.equal(q.pending, 0);
});

test('a failed send does not block the next one', async () => {
  const sent = [];
  const q = createSendQueue(async (t) => { sent.push(t); if (t === 'a') throw new Error('boom'); });
  const a = q.push('a'); const b = q.push('b');
  await assert.rejects(a, /boom/);
  await b;
  assert.deepEqual(sent, ['a', 'b']);
});
