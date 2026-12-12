const { test } = require('node:test');
const assert = require('node:assert/strict');
const { allModes, activeMode, splitModes, effective, migrateModes } = require('../modes/index.js');
const { CORE_PROMPT, OLD_DEFAULT_PROMPT } = require('../modes/builtin.js');

test('five included modes, all valid', () => {
  assert.deepEqual(allModes({}).map((m) => m.id), ['kurisu', 'gentle', 'sarcastic', 'focus', 'study']);
  assert.deepEqual(allModes({}).map((m) => m.name), ['Kurisu', 'Gentle', 'Sarcastic', 'Focus', 'Study buddy']);
  assert.deepEqual(splitModes(allModes({})), { modeEdits: {}, ownModes: [] });
});

test('damaged settings still give Kurisu', () => {
  for (const bad of [{}, { mode: 'own-gone' }, { mode: 7, modeEdits: 'x', ownModes: {} }, { modeEdits: null, ownModes: null },
    { ownModes: [null, { id: '../x' }, { id: 'own-a', name: '[x]' }] }]) {
    assert.equal(activeMode(bad).id, 'kurisu');
    assert.equal(allModes(bad).length, 5);
  }
});

test('only what differs is saved', () => {
  const list = allModes({});
  list[1] = { ...list[1], manner: 'Softer.' };
  const saved = splitModes(list);
  assert.deepEqual(saved, { modeEdits: { gentle: { manner: 'Softer.' } }, ownModes: [] });
  assert.equal(allModes(saved)[1].manner, 'Softer.');
  assert.equal(allModes(saved)[1].gestures, 'calm');
});

test('changing what a mode list returned never changes the originals', () => {
  allModes({})[1].leans.push('sad');
  assert.deepEqual(allModes({})[1].leans, ['happy', 'curious']);
});

const own = (o) => splitModes([...allModes({}), { ...allModes({})[1], id: 'own-a', name: 'Mine', ...o }]);
test('names must be usable and unique', () => {
  assert.equal(own({}).ownModes[0].base, 'gentle');
  for (const name of ['', '   ', 'a]b', 'a\nb', 'x'.repeat(31), 'GENTLE']) assert.ok(own({ name }).error, name);
  assert.equal(own({ name: 'R&D <b>' }).ownModes[0].name, 'R&D <b>');
  assert.equal(own({ name: '  Mine ' }).ownModes[0].name, 'Mine');
});

test('an included mode can be renamed, but not to a name that is taken', () => {
  const rename = (name) => splitModes(allModes({}).map((m) => (m.id === 'focus' ? { ...m, name } : m)));
  assert.deepEqual(rename('Work').modeEdits, { focus: { name: 'Work' } });
  assert.ok(rename('kurisu').error);
});

test('at most 20 modes of your own', () => {
  const many = (n) => splitModes([...allModes({}), ...Array.from({ length: n }, (_, i) => ({ ...allModes({})[0], id: 'own-' + i, name: 'M' + i }))]);
  assert.equal(many(20).ownModes.length, 20);
  assert.ok(many(21).error);
});

test('bad fields fall back to the base mode', () => {
  const saved = { ownModes: [{ id: 'own-a', base: 'focus', name: 'A', manner: 5, speaksUp: 'loud', gestures: null, leans: ['happy', 'x'], rare: ['happy', 'sad', 'neutral'], voice: { name: 'V', pitch: 9, rate: 'x' } }] };
  const m = allModes(saved)[5];
  assert.deepEqual([m.speaksUp, m.gestures, m.leans, m.rare], ['quiet', 'calm', ['happy'], ['sad']]);
  assert.deepEqual(m.voice, { name: 'V', pitch: 2, rate: 1.05 });
});

test('effective level: usual, the mode, and Off always wins', () => {
  const level = (mode, reactionLevel) => effective({ mode, reactionLevel }).level;
  assert.deepEqual([level('gentle', 'chatty'), level('focus', 'chatty'), level('focus', 'off')], ['chatty', 'quiet', 'off']);
});

test('effective says what the pages need', () => {
  assert.deepEqual(effective({ mode: 'focus', reactionLevel: 'normal' }),
    { id: 'focus', name: 'Focus', base: 'focus', level: 'quiet', voice: null, gestures: 'calm', rare: ['smug', 'flustered', 'annoyed'] });
});

test('deleting the mode in use goes back to Kurisu', () => {
  const saved = own({});
  assert.equal(activeMode({ ...saved, mode: 'own-a' }).name, 'Mine');
  assert.equal(activeMode({ ...splitModes(allModes(saved).slice(0, 5)), mode: 'own-a' }).id, 'kurisu');
});

test('updating: an untouched prompt becomes the new core', () => {
  assert.deepEqual(migrateModes({ systemPrompt: OLD_DEFAULT_PROMPT }), { systemPrompt: CORE_PROMPT, mode: 'kurisu' });
  assert.deepEqual(migrateModes({}), {});
  assert.deepEqual(migrateModes({ systemPrompt: 'P', mode: 'gentle' }), {});
});

test('updating: an edited prompt is kept, in a mode of its own', () => {
  const p = migrateModes({ systemPrompt: 'You are a pirate.' });
  assert.equal(p.systemPrompt, undefined);
  const m = activeMode({ systemPrompt: 'You are a pirate.', ...p });
  assert.deepEqual([m.id, m.name, m.manner, m.base, m.speaksUp], ['own-before', 'My prompt', '', 'kurisu', 'usual']);
  assert.deepEqual([m.leans, m.rare], [[], []]);
});

test('moods picked again in another order are not a change', () => {
  const list = allModes({});
  list[1] = { ...list[1], leans: ['curious', 'happy'] };
  assert.deepEqual(splitModes(list).modeEdits, {});
});

test('updating never replaces modes that are already there', () => {
  for (const more of [{ ownModes: [{ id: 'own-a', name: 'Mine' }] }, { modeEdits: { focus: { name: 'Work' } } }]) {
    const p = migrateModes({ systemPrompt: 'P', ...more });
    assert.deepEqual([p.ownModes, p.modeEdits], [undefined, undefined]);
  }
});
