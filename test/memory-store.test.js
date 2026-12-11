const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createMemoryStore } = require('../memory/store.js');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mem-'));
const quiet = { log: () => {} };
function clock(start = Date.parse('2026-12-11T10:00:00Z')) {
  let t = start;
  return { now: () => new Date(t), step: (ms) => { t += ms; } };
}
const H = 3600000;

test('facts round-trip through disk', () => {
  const dir = tmp();
  const added = createMemoryStore(dir, quiet).applyOps([{ type: 'add', text: 'A' }, { type: 'add', text: 'B' }]);
  assert.deepEqual(added.map((f) => f.id), ['f1', 'f2']);
  assert.deepEqual(createMemoryStore(dir, quiet).facts().map((f) => f.text), ['A', 'B']);
});

test('replace and forget', () => {
  const c = clock();
  const s = createMemoryStore(tmp(), { ...quiet, now: c.now });
  s.applyOps([{ type: 'add', text: 'A' }, { type: 'add', text: 'B' }]);
  const before = s.facts()[0].updated;
  c.step(1000);
  s.applyOps([{ type: 'replace', id: 'f1', text: 'A2' }]);
  assert.equal(s.facts()[0].text, 'A2');
  assert.notEqual(s.facts()[0].updated, before);
  s.applyOps([{ type: 'forget', id: 'f2' }]);
  assert.equal(s.facts().length, 1);
  assert.doesNotThrow(() => s.applyOps([{ type: 'forget', id: 'f99' }]));
  assert.equal(s.facts().length, 1);
});

test('replace of an unknown id adds the fact', () => {
  const s = createMemoryStore(tmp(), quiet);
  const changed = s.applyOps([{ type: 'replace', id: 'f7', text: 'X' }]);
  assert.equal(changed.length, 1);
  assert.deepEqual(s.facts().map((f) => f.text), ['X']);
});

test('adding a fact she already has does not duplicate it', () => {
  const s = createMemoryStore(tmp(), quiet);
  s.applyOps([{ type: 'add', text: 'Name is Sam' }]);
  const changed = s.applyOps([{ type: 'add', text: ' name is sam.' }]);
  assert.equal(s.facts().length, 1);
  assert.equal(changed.length, 0);
});

test('ids sort numerically', () => {
  const s = createMemoryStore(tmp(), quiet);
  for (let i = 0; i < 11; i++) s.saveFact({ text: 'x' + i });
  assert.deepEqual(s.facts().slice(-2).map((f) => f.id), ['f10', 'f11']);
});

test('saveFact edits and deleteFact removes', () => {
  const s = createMemoryStore(tmp(), quiet);
  const f = s.saveFact({ text: 'A' });
  s.saveFact({ id: f.id, text: 'B' });
  assert.equal(s.facts()[0].text, 'B');
  s.deleteFact(f.id);
  assert.deepEqual(s.facts(), []);
});

test('corrupt facts file reads as empty and is left alone', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'facts.json'), '{oops');
  assert.deepEqual(createMemoryStore(dir, quiet).facts(), []);
  assert.equal(fs.readFileSync(path.join(dir, 'facts.json'), 'utf8'), '{oops');
});

test('a damaged facts file is kept as facts.json.bad when a new fact is saved', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'facts.json'), '{oops');
  createMemoryStore(dir, quiet).saveFact({ text: 'A' });
  assert.equal(fs.readFileSync(path.join(dir, 'facts.json.bad'), 'utf8'), '{oops');
  assert.deepEqual(createMemoryStore(dir, quiet).facts().map((f) => f.text), ['A']);
});

test('sessions split after a long gap', () => {
  const c = clock();
  const s = createMemoryStore(tmp(), { ...quiet, now: c.now });
  s.appendExchange('hi', 'hello');
  c.step(1 * H);
  s.appendExchange('still here', 'yes');
  c.step(3 * H);
  s.appendExchange('back', 'welcome back');
  const list = s.listSessions();
  assert.equal(list.length, 2);
  assert.equal(list[0].count, 2);
  assert.equal(list[1].count, 4);
  assert.equal(list[1].first, 'hi');
});

test('endSession starts a new file, even in the same second', () => {
  const s = createMemoryStore(tmp(), quiet);
  s.appendExchange('a', 'b');
  s.endSession();
  s.appendExchange('c', 'd');
  assert.equal(s.listSessions().length, 2);
});

test('readSession and allSessions return messages', () => {
  const s = createMemoryStore(tmp(), quiet);
  s.appendExchange('a', 'b');
  const file = s.listSessions()[0].file;
  assert.deepEqual(s.readSession(file).messages.map((m) => [m.role, m.text]), [['user', 'a'], ['assistant', 'b']]);
  assert.equal(s.allSessions()[0].messages.length, 2);
  assert.equal(s.readSession('nope.json'), null);
});

test('corrupt session file is skipped', () => {
  const dir = tmp();
  const s = createMemoryStore(dir, quiet);
  s.appendExchange('a', 'b');
  fs.writeFileSync(path.join(dir, 'sessions', '2020-01-01_000000.json'), 'not json');
  assert.equal(s.listSessions().length, 1);
  assert.equal(s.allSessions().length, 1);
});

test('deleteSession rejects anything but a session file name', () => {
  const dir = tmp();
  const s = createMemoryStore(dir, quiet);
  s.saveFact({ text: 'keep' });
  assert.throws(() => s.deleteSession('..\\facts.json'));
  assert.ok(fs.existsSync(path.join(dir, 'facts.json')));
  s.appendExchange('a', 'b');
  s.deleteSession(s.listSessions()[0].file);
  assert.equal(s.listSessions().length, 0);
});

test('clearAll empties facts and sessions', () => {
  const s = createMemoryStore(tmp(), quiet);
  s.saveFact({ text: 'A' });
  s.appendExchange('a', 'b');
  s.clearAll();
  assert.deepEqual(s.facts(), []);
  assert.deepEqual(s.listSessions(), []);
});
