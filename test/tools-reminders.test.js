const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { parseDuration, parseWhen, dueLine, createReminders } = require('../tools/reminders.js');

const tmpFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rem-')), 'reminders.json');

test('durations', () => {
  assert.equal(parseDuration('90s'), 90000);
  assert.equal(parseDuration('10m'), 600000);
  assert.equal(parseDuration('1h30m'), 5400000);
  assert.equal(parseDuration('10 min'), 600000);
  assert.equal(parseDuration('2 hours'), 7200000);
  assert.equal(parseDuration('1h 5m 10s'), 3910000);
  assert.equal(parseDuration('soon'), null);
  assert.equal(parseDuration('0s'), null);
  assert.equal(parseDuration('40d'), null);
  assert.equal(parseDuration(''), null);
});

test('times', () => {
  const now = new Date(2026, 11, 11, 20, 0);
  assert.equal(parseWhen('18:30', now).getTime(), new Date(2026, 11, 12, 18, 30).getTime());
  assert.equal(parseWhen('21:00', now).getTime(), new Date(2026, 11, 11, 21, 0).getTime());
  assert.equal(parseWhen('2026-12-12 09:00', now).getTime(), new Date(2026, 11, 12, 9, 0).getTime());
  assert.equal(parseWhen('2026-12-12T09:00', now).getTime(), new Date(2026, 11, 12, 9, 0).getTime());
  assert.equal(parseWhen('2026-12-01 09:00', now), null);    // passed
  assert.equal(parseWhen('25:00', now), null);
  assert.equal(parseWhen('tomorrow', now), null);
});

test('due lines', () => {
  assert.equal(dueLine({ kind: 'timer', label: 'tea' }), "Time's up: tea.");
  assert.equal(dueLine({ kind: 'timer', label: '' }), "Time's up.");
  assert.equal(dueLine({ kind: 'reminder', label: 'call mom' }), 'Reminder: call mom.');
  assert.equal(dueLine({ kind: 'reminder', label: 'call mom', due: new Date(2026, 11, 11, 9, 0).getTime() }, { late: true }),
    'You missed this at 09:00: call mom.');
});

function fakeClock(start) {
  let now = start, timers = [], seq = 0;
  return {
    now: () => now,
    setTimer: (fn, ms) => { const t = { fn, at: now + ms, ms, id: ++seq }; timers.push(t); return t; },
    clearTimer: (t) => { timers = timers.filter((x) => x !== t); },
    maxStep: () => Math.max(0, ...timers.map((t) => t.ms)),
    advance(ms) {
      const end = now + ms;
      for (;;) {
        timers.sort((a, b) => a.at - b.at);
        const t = timers[0];
        if (!t || t.at > end) break;
        timers.shift();
        now = t.at;
        t.fn();
      }
      now = end;
    }
  };
}

test('add, cancel and ids persist across stores', () => {
  const file = tmpFile();
  const clock = fakeClock(Date.UTC(2026, 11, 11, 12));
  const a = createReminders({ file, now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer, onDue() {} });
  a.load();
  const r1 = a.add({ kind: 'timer', due: clock.now() + 60000, label: 'tea' });
  assert.equal(r1.id, 'r1');
  assert.equal(a.cancel('r1'), true);
  assert.equal(a.cancel('r1'), false);
  const r2 = a.add({ kind: 'reminder', due: clock.now() + 3600000, label: 'call' });
  assert.equal(r2.id, 'r2');
  const b = createReminders({ file, now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer, onDue() {} });
  b.load();
  assert.deepEqual(b.list().map((i) => i.id), ['r2']);
  assert.equal(b.add({ kind: 'timer', due: clock.now() + 1000, label: '' }).id, 'r3');
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(saved.version, 1);
  assert.equal(saved.items.length, 2);
});

test('a broken file is kept as .bad and she starts with none', () => {
  const file = tmpFile();
  fs.writeFileSync(file, '{ not json');
  const r = createReminders({ file, onDue() {} });
  r.load();
  assert.deepEqual(r.list(), []);
  assert.ok(fs.existsSync(file + '.bad'));
});

test('fires once when due, in steps of at most a minute', () => {
  const file = tmpFile();
  const clock = fakeClock(Date.UTC(2026, 11, 11, 12));
  const fired = [];
  const r = createReminders({ file, now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer, onDue: (i, o) => fired.push([i.id, o.late]) });
  r.load();
  r.start();
  r.add({ kind: 'timer', due: clock.now() + 180000, label: 'tea' });
  assert.ok(clock.maxStep() <= 60000);
  clock.advance(179000);
  assert.deepEqual(fired, []);
  clock.advance(2000);
  assert.deepEqual(fired, [['r1', false]]);
  clock.advance(600000);
  assert.equal(fired.length, 1);
  assert.deepEqual(r.list(), []);
  r.stop();
});

test('missed while closed: fires at start, marked late', () => {
  const file = tmpFile();
  const clock = fakeClock(Date.UTC(2026, 11, 11, 12));
  const a = createReminders({ file, now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer, onDue() {} });
  a.load();
  a.add({ kind: 'reminder', due: clock.now() + 60000, label: 'call mom' });
  clock.advance(3600000);    // the app was closed
  const fired = [];
  const b = createReminders({ file, now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer, onDue: (i, o) => fired.push([i.id, o.late]) });
  b.load();
  b.start();
  clock.advance(10);
  assert.deepEqual(fired, [['r1', true]]);
  assert.deepEqual(b.list(), []);
  b.stop();
});
