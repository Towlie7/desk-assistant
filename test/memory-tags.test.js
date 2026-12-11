const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseMemoryTags, allowedOps, MEMORY_TAGS } = require('../memory/tags.js');
const { createHiddenTagStripper: createMemoryStripper } = require('../tools/tags.js');

test('add parsed, mood tags kept', () => {
  const r = parseMemoryTags('[happy] Noted. [remember: Name is Sam]');
  assert.equal(r.text, '[happy] Noted. ');
  assert.deepEqual(r.ops, [{ type: 'add', text: 'Name is Sam' }]);
  assert.equal(r.recall, null);
});

test('replace and forget parsed', () => {
  assert.deepEqual(parseMemoryTags('Ok. [remember f3: Lives in Berlin]').ops, [{ type: 'replace', id: 'f3', text: 'Lives in Berlin' }]);
  assert.deepEqual(parseMemoryTags('Done. [Forget f3]').ops, [{ type: 'forget', id: 'f3' }]);
});

test('recall with dates', () => {
  const r = parseMemoryTags('[thinking] [recall: book | 2026-12-01..2026-12-08]');
  assert.deepEqual(r.recall, { query: 'book', from: '2026-12-01', to: '2026-12-08' });
});

test('recall without dates', () => {
  assert.deepEqual(parseMemoryTags('[recall: GPU fan]').recall, { query: 'GPU fan' });
});

test('late recall ignored but removed', () => {
  const r = parseMemoryTags('Hmm. [recall: book]');
  assert.equal(r.recall, null);
  assert.equal(r.text, 'Hmm. ');
});

test('other brackets left alone', () => {
  const s = 'arr[1] and [citation needed] and [remember this]';
  const r = parseMemoryTags(s);
  assert.equal(r.text, s);
  assert.deepEqual(r.ops, []);
});

const run = (pieces) => {
  const st = createMemoryStripper();
  const outs = pieces.map((p) => st.push(p));
  return { outs, end: st.end() };
};

test('stripper removes a tag split across pieces', () => {
  const { outs, end } = run(['Noted. [remem', 'ber: x] Done']);
  assert.equal(outs.join('') + end, 'Noted.  Done');
  for (const o of outs) assert.ok(!o.includes('['), JSON.stringify(o));
});

test('stripper holds an opening recall', () => {
  const { outs, end } = run(['[thinking] ', '[recall: bo', 'ok]']);
  assert.deepEqual(outs, ['', '', '']);
  assert.ok(!end.includes('recall'));
});

test('stripper shows nothing after an opening recall, even if she keeps talking', () => {
  const { outs, end } = run(['[thinking] [recall: book]', ' Let me look.']);
  assert.deepEqual(outs, ['', '']);
  assert.equal(end, '');
});

test('recall after a mood tag with markdown or a colon still counts', () => {
  assert.deepEqual(parseMemoryTags('*[thinking]* [recall: book]').recall, { query: 'book' });
  assert.deepEqual(parseMemoryTags('[thinking]: [recall: book]').recall, { query: 'book' });
  const { outs, end } = run(['*[thinking]* ', '[recall: book]']);
  assert.equal(outs.join('') + end, '');
});

test('stripper passes mood tags', () => {
  const { outs, end } = run(['[smug] Obviously.']);
  assert.equal(outs.join('') + end, '[smug] Obviously.');
});

test('stripper releases an unclosed bracket at the end', () => {
  const { outs, end } = run(['See [remember: this never closes']);
  assert.equal(outs.join('') + end, 'See [remember: this never closes');
});

test('stripper holds a tag that contains a bracket', () => {
  const { outs, end } = run(['Noted. [remember: likes [Rust', '] and Go]', ' ok']);
  for (const o of outs) assert.ok(!o.includes('remember'), JSON.stringify(o));
  assert.ok(!end.includes('remember'));
});

test('stripper holds a very long fact until it closes', () => {
  const long = 'x'.repeat(900);
  const { outs, end } = run(['Noted. [remember: ', long.slice(0, 450), long.slice(450), '] Done']);
  assert.equal(outs.join('') + end, 'Noted.  Done');
});

test('fact text is capped at 300 characters', () => {
  const r = parseMemoryTags('[remember: ' + 'y'.repeat(500) + ']');
  assert.equal(r.ops[0].text.length, 300);
});

test('forget only counts when the user asked to forget', () => {
  const ops = [{ type: 'forget', id: 'f3' }, { type: 'add', text: 'A' }];
  assert.deepEqual(allowedOps(ops, 'how does forgetting work?').map((o) => o.type), ['add']);
  assert.deepEqual(allowedOps(ops, 'Please forget my address').map((o) => o.type), ['forget', 'add']);
  assert.deepEqual(allowedOps(ops, "don't remember that").map((o) => o.type), ['forget', 'add']);
  assert.deepEqual(allowedOps(ops, 'delete that from your memory').map((o) => o.type), ['forget', 'add']);
});

test('tag names', () => assert.deepEqual(MEMORY_TAGS, ['remember', 'forget', 'recall']));
