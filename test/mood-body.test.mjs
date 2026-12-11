import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MOOD_BODY, moodPosture, headMove, HEAD_MOVE_LENGTH } from '../renderer/mood/body.js';
import { MOODS } from '../renderer/mood/tags.js';

const near = (a, b) => Math.abs(a - b) < 1e-9;

test('every mood has a body entry', () => { for (const m of MOODS) assert.ok(MOOD_BODY[m], m); });

test('posture is the weighted sum of the moods', () => {
  const p = moodPosture({ smug: 0.5, sad: 0.5 });
  assert.ok(near(p.headX, 0.5 * MOOD_BODY.smug.posture.headX + 0.5 * MOOD_BODY.sad.posture.headX));
  assert.ok(near(p.lean, 0.5 * (MOOD_BODY.sad.posture.lean || 0)));
  assert.deepEqual(moodPosture({}), { lean: 0, headX: 0, headY: 0, headZ: 0 });
});

test('head moves are zero before they start and after they end', () => {
  for (const kind of ['shake', 'tilt', 'nod']) {
    for (const k of [-0.1, HEAD_MOVE_LENGTH[kind] + 0.01]) {
      const v = headMove(kind, k);
      assert.ok(near(v.x, 0) && near(v.y, 0) && near(v.z, 0), kind + ' at ' + k);
    }
  }
});

test('a shake turns her head both ways', () => {
  let left = false, right = false;
  for (let k = 0; k < HEAD_MOVE_LENGTH.shake; k += 0.01) {
    const y = headMove('shake', k).y;
    if (y > 0.02) left = true;
    if (y < -0.02) right = true;
  }
  assert.ok(left && right);
});

test('a tilt tips her head and holds it', () => {
  assert.ok(Math.abs(headMove('tilt', HEAD_MOVE_LENGTH.tilt / 2).z) > 0.05);
});
