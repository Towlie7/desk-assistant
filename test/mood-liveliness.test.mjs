import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tuneGestures } from '../renderer/mood/liveliness.js';

const chance = (o) => 1 - o.find(([k]) => k === 'none')[1] / o.reduce((s, [, w]) => s + w, 0);
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);
const arms = [['none', 0.25], ['hips', 0.25], ['pace', 0.5]];

test('calm halves the chance and drops the restless ones', () => {
  const calm = tuneGestures(arms, 'calm');
  assert.ok(!calm.some(([k]) => ['pace', 'tap', 'legswing'].includes(k)));
  near(chance(calm), 0.375);
  near(chance(tuneGestures([['none', 0.35], ['tap', 0.35], ['legswing', 0.3]], 'calm')), 0);
});

test('normal is unchanged, lively is 1.5 times with a ceiling of 0.95', () => {
  assert.deepEqual(tuneGestures(arms, 'normal'), arms);
  near(chance(tuneGestures(arms, 'lively')), 0.95);
  near(chance(tuneGestures([['none', 0.6], ['hips', 0.4]], 'lively')), 0.6);
});

test('the gestures that stay keep their share of each other', () => {
  const lively = Object.fromEntries(tuneGestures(arms, 'lively'));
  near(lively.pace / lively.hips, 2);
});
