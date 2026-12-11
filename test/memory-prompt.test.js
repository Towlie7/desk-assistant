const { test } = require('node:test');
const assert = require('node:assert/strict');
const { memorySection, factsWithinBudget, recallSection } = require('../memory/prompt.js');
const { MEMORY_TAGS } = require('../memory/tags.js');

const fact = (id, text, updated = '2026-12-01T00:00:00Z') => ({ id, text, created: updated, updated });
const base = { facts: [fact('f2', 'Likes tea'), fact('f1', 'Name is Sam')], today: '2026-12-11', auto: true };

test('lists facts by id, with today', () => {
  const s = memorySection(base);
  assert.ok(s.indexOf('- (f1) Name is Sam') >= 0);
  assert.ok(s.indexOf('- (f1) ') < s.indexOf('- (f2) '));
  assert.ok(s.includes('2026-12-11'));
});

test('budget keeps the most recently updated facts', () => {
  const big = 'x'.repeat(3000);
  const { sent, skipped } = factsWithinBudget([
    fact('f1', big, '2026-12-01T00:00:00Z'),
    fact('f2', big, '2026-12-03T00:00:00Z'),
    fact('f3', big, '2026-12-02T00:00:00Z')
  ]);
  assert.deepEqual(sent.map((f) => f.id), ['f2', 'f3']);
  assert.equal(skipped, 1);
});

test('auto wording only when auto is on', () => {
  assert.ok(memorySection(base).includes('without being asked'));
  assert.ok(!memorySection({ ...base, auto: false }).includes('without being asked'));
});

test('names every tag', () => {
  const s = memorySection(base);
  for (const t of MEMORY_TAGS) assert.ok(s.includes('[' + t), t);
});

test('never brings up the past unasked', () => assert.match(memorySection(base), /never bring up/i));

test('no facts says so', () => assert.ok(memorySection({ ...base, facts: [] }).includes('(nothing yet)')));

test('stable for the same input', () => assert.equal(memorySection(base), memorySection({ ...base, facts: base.facts.slice() })));

test('recall section lists hits with dates', () => {
  const s = recallSection([{ date: '2026-12-05', text: 'You: I am reading Project Hail Mary' }]);
  assert.ok(s.startsWith('From your past conversations:\n'));
  assert.ok(s.includes('[2026-12-05] You: I am reading Project Hail Mary'));
});

test('recall with no hits says she does not remember', () => assert.ok(recallSection([]).includes('do not remember')));

test('claude system blocks: cached base, one-off recall left uncached', () => {
  const { claudeSystemBlocks } = require('../memory/prompt.js');
  assert.deepEqual(claudeSystemBlocks('BASE'), [{ type: 'text', text: 'BASE', cache_control: { type: 'ephemeral' } }]);
  assert.deepEqual(claudeSystemBlocks('BASE', 'FOUND'), [
    { type: 'text', text: 'BASE', cache_control: { type: 'ephemeral' } },
    { type: 'text', text: 'FOUND' }
  ]);
});
