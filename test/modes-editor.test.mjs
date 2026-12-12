import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createEditor } from '../renderer/modes-editor.js';

const require = createRequire(import.meta.url);
const { allModes, splitModes } = require('../modes/index.js');
const { BUILT_IN_MODES } = require('../modes/builtin.js');
const make = (settings = {}) => { let n = 0; return createEditor(allModes(settings), BUILT_IN_MODES, () => 'own-t' + n++); };

test('a new mode is a copy of the one shown, with a free name, and is shown next', () => {
  const e = make(); e.select('gentle');
  const a = e.duplicate();
  assert.deepEqual([a.name, a.base, a.manner, e.current.id], ['Gentle copy', 'gentle', BUILT_IN_MODES[1].manner, a.id]);
  e.select('gentle');
  assert.equal(e.duplicate().name, 'Gentle copy 2');
  assert.equal(e.list.length, 7);
  assert.equal(splitModes(e.list).ownModes.length, 2);
});

test('a copy of a copy keeps the base, and names stay within 30 characters', () => {
  const e = make(); e.select('focus'); e.duplicate();
  e.change({ name: 'x'.repeat(30) });
  const c = e.duplicate();
  assert.equal(c.base, 'focus');
  assert.ok(c.name.length <= 30 && c.name.endsWith(' copy'));
  assert.equal(splitModes(e.list).error, undefined);
});

test('changing a copy leaves the original alone', () => {
  const e = make(); e.select('gentle'); e.duplicate();
  e.toggle('leans', 'sad', true); e.change({ manner: 'New.' }); e.select('gentle');
  assert.deepEqual(e.current, allModes({})[1]);
});

test('only own modes can be removed; the one before it is shown next', () => {
  const e = make(); e.select('study');
  assert.equal(e.isOwn(), false);
  e.remove(); assert.equal(e.list.length, 5);
  e.duplicate(); assert.equal(e.isOwn(), true);
  e.remove();
  assert.deepEqual([e.list.length, e.current.id], [5, 'study']);
});

test('reset brings back every field of an included mode', () => {
  const e = make({ modeEdits: { focus: { name: 'Work', manner: 'x', speaksUp: 'chatty', voice: { name: 'V', pitch: 1, rate: 1 } } } });
  e.select('focus'); e.reset();
  assert.deepEqual(e.current, allModes({})[3]);
});

test('a mood is either leaned towards or rare', () => {
  const e = make(); e.select('gentle');            // leans happy, curious; rare annoyed, smug
  e.toggle('leans', 'smug', true);
  assert.deepEqual([e.current.leans, e.current.rare], [['happy', 'curious', 'smug'], ['annoyed']]);
  e.toggle('rare', 'happy', true);
  assert.deepEqual([e.current.leans, e.current.rare], [['curious', 'smug'], ['annoyed', 'happy']]);
  e.toggle('rare', 'happy', false);
  assert.deepEqual(e.current.rare, ['annoyed']);
});

test('a new mode cannot be used until it has been saved', () => {
  const e = make(); const m = e.duplicate();
  assert.deepEqual([e.isSaved('gentle'), e.isSaved(m.id)], [true, false]);
  e.markSaved(e.list);
  assert.equal(e.isSaved(m.id), true);
});
