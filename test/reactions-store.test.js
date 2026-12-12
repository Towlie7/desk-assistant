const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createStore } = require('../reactions/store.js');

const file = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rea-')), 'reactions.json');

test('keeps what it is given', () => {
  const f = file();
  assert.deepEqual(createStore(f).load(), {});
  createStore(f).save({ count: 2, recent: ['a'] });
  assert.deepEqual(createStore(f).load(), { count: 2, recent: ['a'] });
  assert.deepEqual(fs.readdirSync(path.dirname(f)), ['reactions.json']);
});

test('a broken file is set aside', () => {
  const f = file();
  fs.writeFileSync(f, '{"count": ');
  assert.deepEqual(createStore(f, { log: () => {} }).load(), {});
  assert.equal(fs.readFileSync(f + '.bad', 'utf8'), '{"count": ');
});
