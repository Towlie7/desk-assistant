const { test } = require('node:test');
const assert = require('node:assert/strict');
const { BUILT_IN, parseOwnLines, poolFor, createPicker } = require('../reactions/lines.js');
const { MOOD_NAMES } = require('../mood/prompt.js');

const all = Object.values(BUILT_IN).flat();
const POOLS = ['back', 'long', 'work', 'morning', 'midday', 'night', 'chat', 'click', 'poked', 'drag'];
const none = parseOwnLines('');

test('the ten lines the user approved are in, word for word', () => {
  const has = (pool, text) => assert.ok(BUILT_IN[pool].some((l) => l.text === text), text);
  has('back', "Oh, you're back. I wasn't waiting. I was between experiments.");
  has('long', "I'd started drafting your obituary. The abstract was flattering.");
  has('work', 'Two hours without a break. Even lab equipment gets a cooldown period.');
  has('work', "Your focus is dropping. That's an observation, not concern. ...Go drink some water.");
  has('morning', "Morning. Don't expect a coherent hypothesis from me before coffee.");
  has('night', "Sleep deprivation ruins data. And tonight, you're the data.");
  has('chat', "Hypothesis: you've forgotten why you opened that last window. I'd bet on it.");
  has('click', 'Poking me is not a valid research method.');
  has('poked', 'One poke is an accident. Five is a data set.');
  has('drag', 'Hey! Put me down! Did any ethics board approve this?');
});

test('enough lines, all usable', () => {
  assert.deepEqual(Object.keys(BUILT_IN).sort(), [...POOLS].sort());
  for (const p of POOLS) assert.ok(BUILT_IN[p].length >= 4, p);
  assert.ok(all.length >= 60);
  assert.equal(new Set(all.map((l) => l.text)).size, all.length);
  for (const l of all) { assert.ok(MOOD_NAMES.includes(l.mood), l.text); assert.ok(l.text.length <= 120, l.text); }
});

test('events pick their pool', () => {
  assert.equal(poolFor({ kind: 'back', long: false }), 'back');
  assert.equal(poolFor({ kind: 'back', long: true }), 'long');
  assert.equal(poolFor({ kind: 'morning', long: true }), 'morning');
});

test('no repeats within the last 15, and never the same twice running', () => {
  const p = createPicker();
  const said = Array.from({ length: 60 }, () => p.pick('chat', none).text);
  for (let i = 1; i < said.length; i++) assert.notEqual(said[i], said[i - 1]);
  const window = Math.min(15, BUILT_IN.chat.length - 1);
  for (let i = window; i < said.length; i++) assert.ok(!said.slice(i - window, i).includes(said[i]));
});

test('what she said before a restart is not repeated', () => {
  const recent = BUILT_IN.drag.slice(1).map((l) => l.text);
  assert.equal(createPicker({ recent }).pick('drag', none).text, BUILT_IN.drag[0].text);
});

test("the user's own lines: prefixes pick the moment, the rest is small talk", () => {
  const own = parseOwnLines('back: Hey.\r\n\r\nJust a thought\nnote: keep this\n NIGHT :  Bed. \nback:\n' + 'x'.repeat(300));
  assert.deepEqual(own.back, ['Hey.']);
  assert.deepEqual(own.night, ['Bed.']);
  assert.deepEqual(own.chat, ['Just a thought', 'note: keep this', 'x'.repeat(200)]);
});

test('own lines join the built-in ones and are marked', () => {
  const own = parseOwnLines('back: Mine.');
  const p = createPicker();
  const said = Array.from({ length: 40 }, () => p.pick('back', own));
  const mine = said.filter((l) => l.text === 'Mine.');
  assert.ok(mine.length); assert.ok(mine.every((l) => l.own === true && l.mood === null));
  assert.ok(said.some((l) => l.own === false));
  const q = createPicker();      // a greeting written for "back" also fits a long absence; click lines fit poking
  assert.ok(Array.from({ length: 40 }, () => q.pick('long', own)).some((l) => l.own));
});

test('"two hours" is not said after four', () => {
  const p = createPicker();
  const said = (workMs) => Array.from({ length: 40 }, () => p.pick('work', none, { workMs }).text).some((t) => t.startsWith('Two hours'));
  assert.equal(said(2 * 3600000), true);
  assert.equal(said(4 * 3600000), false);
});

test("what may be shown to the AI leaves out the user's own lines, also after a restart", () => {
  const own = parseOwnLines('drag: Mine.');
  const p = createPicker({ random: () => 0.999 });
  assert.equal(p.pick('drag', own).text, 'Mine.');
  p.noteAI('From the AI.');
  assert.deepEqual(p.shareable, ['From the AI.']);
  const q = createPicker({ recent: JSON.parse(JSON.stringify(p.recent)) });
  assert.deepEqual(q.shareable, ['From the AI.']);
  assert.notEqual(q.pick('drag', own).text, 'Mine.');
});

const { LINE_SETS } = require('../reactions/lines.js');
const { allModes } = require('../modes/index.js');
const MODES = allModes({});

test('every included mode has its own lines for every moment', () => {
  assert.deepEqual(Object.keys(LINE_SETS).sort(), MODES.map((m) => m.id).sort());
  assert.equal(LINE_SETS.kurisu, BUILT_IN);
  const texts = [];
  for (const [id, set] of Object.entries(LINE_SETS)) {
    assert.deepEqual(Object.keys(set).sort(), [...POOLS].sort(), id);
    for (const p of POOLS) assert.ok(set[p].length >= 3, `${id} ${p}`);
    for (const l of Object.values(set).flat()) {
      assert.ok(MOOD_NAMES.includes(l.mood), l.text);
      assert.ok(l.text.length <= 120, l.text);
      assert.ok(!MODES.find((m) => m.id === id).rare.includes(l.mood), `${id} is rarely ${l.mood}: ${l.text}`);
      if (id !== 'kurisu') assert.ok(!/christina/i.test(l.text), l.text);
      if (/two hours/i.test(l.text)) assert.equal(l.upTo, 3 * 3600000, l.text);
      texts.push(l.text);
    }
  }
  assert.equal(new Set(texts).size, texts.length);
});

test('the picker takes the lines of the mode, and own lines join every mode', () => {
  const texts = (set, own = none) => { const p = createPicker(); return Array.from({ length: 40 }, () => p.pick('drag', own, { set }).text); };
  const gentle = LINE_SETS.gentle.drag.map((l) => l.text), kurisu = BUILT_IN.drag.map((l) => l.text);
  assert.ok(texts('gentle').every((t) => gentle.includes(t)));
  assert.ok(texts('nope').every((t) => kurisu.includes(t)));
  assert.ok(texts('focus', parseOwnLines('drag: Mine.')).includes('Mine.'));
});
