const { test } = require('node:test');
const assert = require('node:assert/strict');
const { MOOD_NAMES, buildSystemText } = require('../mood/prompt.js');

test('names match renderer', async () =>
  assert.deepEqual(MOOD_NAMES, (await import('../renderer/mood/tags.js')).MOODS));

test('off = today', () => assert.equal(buildSystemText('P', { model: 'm', label: 'L' }, false),
  'P\n\n(For reference only: you are running on the model "m" via L. Mention this only if asked.)'));

test('on appends instruction naming every mood', () => {
  const s = buildSystemText('P', { model: 'm', label: 'L' }, true);
  assert.ok(s.startsWith(buildSystemText('P', { model: 'm', label: 'L' }, false) + '\n\n'));
  for (const n of MOOD_NAMES) assert.ok(s.includes('[' + n + ']'), n);
});

test('memory text goes last', () =>
  assert.ok(buildSystemText('P', { model: 'm', label: 'L' }, true, 'MEM').endsWith('\n\nMEM')));

test('the instruction does not forbid square brackets in normal answers (code, JSON, links)', () => {
  const s = buildSystemText('P', { model: 'm', label: 'L' }, true);
  assert.ok(!/never use square brackets/i.test(s));
});
