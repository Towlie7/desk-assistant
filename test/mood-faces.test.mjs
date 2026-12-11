import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FACES, faceValues, faceBlush } from '../renderer/mood/faces.js';
import { MOODS } from '../renderer/mood/tags.js';

const ALL = new Set(['happy', 'angry', 'sad', 'relaxed', 'surprised',
  ...Object.values(FACES).flatMap((f) => Object.keys(f)).filter((k) => k.startsWith('Fcl_'))]);
const numeric = (recipe) => Object.fromEntries(Object.entries(recipe).filter(([, v]) => typeof v === 'number').filter(([k]) => k !== 'blush'));

test('every mood except neutral has a face', () => {
  for (const m of MOODS) if (m !== 'neutral') assert.ok(FACES[m], m);
});

test('a full mood with her mouth still is its recipe', () =>
  assert.deepEqual(faceValues({ smug: 1 }, { mouthAmp: 0, has: ALL }), numeric(FACES.smug)));

test('talking scales only the mouth parts', () => {
  const v = faceValues({ smug: 1 }, { mouthAmp: 1, has: ALL });
  for (const [k, x] of Object.entries(numeric(FACES.smug))) {
    const mouth = k.startsWith('Fcl_MTH_') || k === 'happy';
    assert.ok(Math.abs(v[k] - x * (mouth ? 0.4 : 1)) < 1e-9, k);
  }
});

test('half weights add up', () => {
  const v = faceValues({ happy: 0.5, sad: 0.5 }, { mouthAmp: 0, has: ALL });
  assert.ok(Math.abs(v.happy - FACES.happy.happy * 0.5) < 1e-9);
  assert.ok(Math.abs(v.sad - FACES.sad.sad * 0.5) < 1e-9);
});

test('values clamp to 1', () => {
  const v = faceValues({ annoyed: 1, smug: 1 }, { mouthAmp: 0, has: ALL });
  for (const x of Object.values(v)) assert.ok(x <= 1 && x >= 0);
});

test('a model without the sub-morphs gets the fallback presets', () => {
  const v = faceValues({ annoyed: 1 }, { mouthAmp: 0, has: new Set(['happy', 'angry', 'sad', 'relaxed', 'surprised']) });
  assert.deepEqual(Object.keys(v).filter((k) => k.startsWith('Fcl_')), []);
  assert.ok(v.angry > 0);
});

test('blush comes only from moods that have it', () => {
  assert.equal(faceBlush({ smug: 1 }), 0);
  assert.equal(faceBlush({ flustered: 0.5 }), 0.5 * FACES.flustered.blush);
});
