const { test } = require('node:test');
const assert = require('node:assert/strict');
const { allModes } = require('../modes/index.js');
const { matchModeCommand, findMode } = require('../modes/command.js');

const own = (name) => ({ ...allModes({})[0], id: 'own-a', name });
const id = (t) => matchModeCommand(t, [...allModes({}), own('R&D')]);

test('short commands', () => {
  for (const t of ['focus mode', 'Focus mode.', 'Makise, focus mode please', 'hey makise switch to focus', 'go into focus mode', 'change to Focus', 'be focus'])
    assert.equal(id(t), 'focus', t);
  for (const t of ['study buddy mode', 'Study-buddy mode!', 'please switch to study buddy']) assert.equal(id(t), 'study', t);
  for (const t of ['back to normal', 'go back to normal', 'normal mode', 'switch back to Kurisu']) assert.equal(id(t), 'kurisu', t);
  assert.equal(id('switch to R&D'), 'own-a');
});

test('mentions are not commands', () => {
  for (const t of ['what does focus mode do?', 'explain focus mode on iPhones', 'be gentle with the cat', 'gentle', 'Christina', 'focus', 'is it back to normal', 'dark mode', ''])
    assert.equal(id(t), null, t);
});

test('a mode of the user named Normal wins over "back to normal"', () => {
  assert.equal(matchModeCommand('normal mode', [...allModes({}), own('Normal')]), 'own-a');
});

test('a mode whose own name ends in "mode"', () => {
  const modes = [...allModes({}), own('Party mode')];
  for (const t of ['party mode', 'switch to party mode']) assert.equal(matchModeCommand(t, modes), 'own-a', t);
});

test('modes are found by name, written loosely', () => {
  for (const n of ['Gentle', ' gentle ', 'GENTLE mode']) assert.equal(findMode(n, allModes({})), 'gentle', n);
  assert.equal(findMode('study-buddy', allModes({})), 'study');
  for (const n of ['', 'mode', 'Evil', null]) assert.equal(findMode(n, allModes({})), null);
});

test('a mode named "Deep work mode" is also found as "deep work"', () => {
  const modes = [...allModes({}), own('Deep work mode')];
  for (const t of ['switch to deep work', 'deep work mode', 'switch to deep work mode']) assert.equal(matchModeCommand(t, modes), 'own-a', t);
  assert.equal(findMode('Deep work', modes), 'own-a');
});

test('an exact name goes before one that only differs by "mode"', () => {
  const modes = [own('Focus mode'), ...allModes({})];
  assert.equal(findMode('focus', modes), 'focus');
  assert.equal(findMode('focus mode', modes), 'own-a');
});
