const { test } = require('node:test');
const assert = require('node:assert/strict');
const { TOOLS, sanitizeModes, decide } = require('../tools/policy.js');
const { toolsSection, pendingSection, timeStamp, lookupSection } = require('../tools/prompt.js');

test('defaults follow the spec', () => {
  assert.deepEqual(sanitizeModes(undefined), {
    timers: 'always', weather: 'always', openSite: 'ask', openApp: 'ask', openFile: 'ask',
    clipboardRead: 'ask', clipboardSet: 'ask', screen: 'ask'
  });
  assert.deepEqual(TOOLS.map((t) => t.id), ['timers', 'weather', 'openSite', 'openApp', 'openFile', 'clipboardRead', 'clipboardSet', 'screen']);
});

test('bad values fall back, unknown keys dropped', () => {
  const m = sanitizeModes({ timers: 'never', openSite: 'yes', evil: 'always' });
  assert.equal(m.timers, 'never');
  assert.equal(m.openSite, 'ask');
  assert.equal('evil' in m, false);
});

test('decide, with forced ask', () => {
  const m = sanitizeModes({ openSite: 'always', openApp: 'never' });
  assert.equal(decide('openSite', m), 'run');
  assert.equal(decide('openSite', m, { forced: true }), 'ask');
  assert.equal(decide('openApp', m, { forced: true }), 'skip');
  assert.equal(decide('openFile', m), 'ask');
  assert.equal(decide('nope', m), 'skip');
});

test('tools section lists only enabled tools', () => {
  const allNever = Object.fromEntries(TOOLS.map((t) => [t.id, 'never']));
  assert.equal(toolsSection({ modes: allNever }), '');
  assert.equal(pendingSection({ modes: allNever, pending: [] }), '');
  const s = toolsSection({ modes: sanitizeModes({ screen: 'never', openApp: 'never' }), city: 'Tokyo' });
  assert.ok(s.includes('[timer:'));
  assert.ok(s.includes('[open site:'));
  assert.ok(!s.includes('[look: screen]'));
  assert.ok(!s.includes('[open app:'));
  assert.ok(s.includes('Tokyo'));
});

test('pending timers and reminders are listed with ids', () => {
  const due = new Date(2026, 11, 12, 9, 0).getTime();
  const s = pendingSection({ modes: sanitizeModes(), pending: [{ id: 'r3', kind: 'reminder', due, label: 'call mom' }] });
  assert.ok(s.includes('r3: 2026-12-12 09:00, call mom'), s);
});

test('section stays small', () => {
  const s = toolsSection({ modes: sanitizeModes(), city: 'Tokyo' });
  assert.ok(s.length < 1800, String(s.length));
});

test('time stamp', () => {
  assert.equal(timeStamp(new Date(2026, 11, 10, 14, 32)), '[Thu 14:32]');
  assert.equal(timeStamp(new Date(2026, 11, 13, 9, 5)), '[Sun 09:05]');
});

test('lookup section', () => {
  assert.equal(lookupSection([]), '');
  const s = lookupSection(['Clipboard: hi']);
  assert.ok(s.includes('Clipboard: hi'));
  assert.ok(/do not write/i.test(s));
});
