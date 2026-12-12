const { test } = require('node:test');
const assert = require('node:assert/strict');
const { allModes } = require('../modes/index.js');
const { mannerText, modeInstruction } = require('../modes/prompt.js');

const [kurisu, gentle] = allModes({});

test('the manner names the mode, its text and its moods', () => {
  const t = mannerText(gentle, { moods: true });
  for (const part of [gentle.manner, 'Gentle mode', 'happy, curious', 'annoyed, smug', 'this wins']) assert.ok(t.includes(part), part);
});

test('with moods off no mood is named', () => {
  const t = mannerText(gentle, { moods: false });
  assert.ok(t.includes(gentle.manner));
  assert.ok(!/these moods|rarely show/i.test(t));
});

test('a mode without a manner adds nothing, or only its moods', () => {
  const empty = { ...kurisu, manner: '  ', leans: [], rare: [] };
  assert.equal(mannerText(empty, { moods: true }), '');
  assert.equal(mannerText({ ...empty, leans: ['sad'] }, { moods: false }), '');
  assert.ok(mannerText({ ...empty, leans: ['sad'] }, { moods: true }).includes('sad'));
});

test('the instruction names every mode, the current one and the tag', () => {
  const t = modeInstruction(allModes({}), gentle);
  for (const m of allModes({})) assert.ok(t.includes(m.name), m.name);
  assert.ok(/now in Gentle/.test(t));
  assert.ok(t.includes('[mode: '));
});
