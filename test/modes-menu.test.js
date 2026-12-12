const { test } = require('node:test');
const assert = require('node:assert/strict');
const { allModes } = require('../modes/index.js');
const { modeMenu, levelLabel } = require('../modes/menu.js');

test('one radio item per mode, the one in use checked', () => {
  const picked = [];
  const items = modeMenu([...allModes({}), { ...allModes({})[0], id: 'own-a', name: 'R&D' }], 'focus', (id) => picked.push(id));
  assert.deepEqual(items.map((i) => i.label), ['Kurisu', 'Gentle', 'Sarcastic', 'Focus', 'Study buddy', 'R&&D']);   // Windows eats a single &
  assert.ok(items.every((i) => i.type === 'radio'));
  assert.deepEqual(items.filter((i) => i.checked).map((i) => i.label), ['Focus']);
  items[5].click();
  assert.deepEqual(picked, ['own-a']);
});

test('the speaking-up item says when the mode decides', () => {
  const own = { ownModes: [{ ...allModes({})[0], id: 'own-a', name: 'R&D', speaksUp: 'chatty' }], mode: 'own-a' };
  assert.equal(levelLabel({ mode: 'kurisu', reactionLevel: 'normal' }), 'Speaks up on her own');
  assert.equal(levelLabel({ mode: 'focus', reactionLevel: 'normal' }), 'Speaks up on her own (Focus: Quiet)');
  assert.equal(levelLabel({ mode: 'focus', reactionLevel: 'off' }), 'Speaks up on her own');
  assert.equal(levelLabel({ ...own, reactionLevel: 'normal' }), 'Speaks up on her own (R&&D: Chatty)');
});
