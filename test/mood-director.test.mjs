import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMoodDirector, holdAfterReading, HOLD_AFTER_SPEECH } from '../renderer/mood/director.js';

const DT = 1 / 60;
function run(d, from, to, check) {
  let w = {};
  for (let t = from; t < to - 1e-9; t += DT) { w = d.update(t + DT, DT); if (check) check(w); }
  return w;
}
const sum = (w) => Object.values(w).reduce((a, b) => a + b, 0);

test('a mood springs in within a second', () => {
  const d = createMoodDirector();
  d.set('smug', 0);
  assert.ok(run(d, 0, 1).smug > 0.95);
  assert.equal(d.current, 'smug');
  assert.equal(d.changedAt, 0);
});

test('switching crosses over', () => {
  const d = createMoodDirector();
  d.set('smug', 0); run(d, 0, 1);
  d.set('happy', 1);
  const w = run(d, 1, 2);
  assert.ok(w.happy > 0.95, 'happy ' + w.happy);
  assert.ok(w.smug < 0.3, 'smug ' + w.smug);
});

test('release holds, then fades to neutral', () => {
  const d = createMoodDirector();
  d.set('smug', 0); run(d, 0, 2);
  d.release(2, 2.5);
  assert.ok(run(d, 2, 4.4).smug > 0.9);
  assert.ok(run(d, 4.4, 8).smug < 0.1);
  assert.equal(d.current, 'neutral');
});

test('a set after release cancels the release', () => {
  const d = createMoodDirector();
  d.set('smug', 0); run(d, 0, 2);
  d.release(2, 0.5);
  d.set('annoyed', 2.2);
  assert.ok(run(d, 2.2, 6).annoyed > 0.95);
});

test('neutral and clear() fade everything out', () => {
  const d = createMoodDirector();
  d.set('sad', 0); run(d, 0, 1);
  d.set('neutral', 1);
  assert.ok(sum(run(d, 1, 5)) < 0.05);
  d.set('sad', 5); run(d, 5, 6); d.clear();
  assert.ok(sum(run(d, 6, 10)) < 0.05);
});

test('weights are never negative and never sum above 1', () => {
  const d = createMoodDirector();
  const ok = (w) => { assert.ok(sum(w) <= 1 + 1e-9); for (const v of Object.values(w)) assert.ok(v >= 0); };
  d.set('smug', 0); run(d, 0, 0.3, ok);
  d.set('happy', 0.3); run(d, 0.3, 0.5, ok);
  d.set('sad', 0.5); run(d, 0.5, 2, ok);
});

test('hold times', () => {
  assert.equal(holdAfterReading(40), 6);
  assert.equal(holdAfterReading(1000), 10);
  assert.equal(HOLD_AFTER_SPEECH, 2.5);
});
