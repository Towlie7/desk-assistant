const { test } = require('node:test');
const assert = require('node:assert/strict');
const { searchSessions } = require('../memory/search.js');

const msg = (role, text, at = '2026-12-05T12:00:00Z') => ({ role, text, at });
const session = (messages) => ({ file: 'x.json', started: messages[0].at, messages });

const chat = [session([
  msg('user', 'Good morning'),
  msg('assistant', 'Morning. Coffee first, I assume.'),
  msg('user', 'I am reading Project Hail Mary'),
  msg('assistant', 'Good choice. The science holds up.')
])];

test('finds the exact title, with the messages around it', () => {
  const hits = searchSessions(chat, { query: 'book reading' });
  assert.ok(hits.length >= 1);
  assert.ok(hits[0].text.includes('Project Hail Mary'));
  assert.ok(hits[0].text.includes('You: '));
  assert.ok(hits[0].text.includes('Her: '));
  assert.equal(hits[0].date, '2026-12-05');
});

test('date filter excludes older messages', () => {
  const old = [session([msg('user', 'I am reading Project Hail Mary', '2026-11-01T12:00:00Z')])];
  assert.deepEqual(searchSessions(old, { query: 'reading', from: '2026-12-01' }), []);
  assert.equal(searchSessions(old, { query: 'reading', to: '2026-11-30' }).length, 1);
});

test('at most five hits, each at most 600 characters', () => {
  const many = [session(Array.from({ length: 20 }, (_, i) => msg('user', `reading item ${i} ` + 'x'.repeat(900))))];
  const hits = searchSessions(many, { query: 'reading' });
  assert.equal(hits.length, 5);
  for (const h of hits) assert.ok(h.text.length <= 600, String(h.text.length));
});

test('more matching words rank first', () => {
  const s = [session([msg('user', 'the fan in the kitchen', '2026-12-09T12:00:00Z')]), session([msg('user', 'my gpu fan is loud')])];
  assert.ok(searchSessions(s, { query: 'gpu fan' })[0].text.includes('gpu'));
});

test('no match gives nothing', () => assert.deepEqual(searchSessions(chat, { query: 'zebra' }), []));
