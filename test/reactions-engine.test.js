const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createEngine, LEVELS } = require('../reactions/engine.js');

const MIN = 60000, HOUR = 60 * MIN;
const at = (h, m = 0, d = 9) => new Date(2026, 11, d, h, m).getTime();   // 9 December 2026 is a Wednesday

// A user at the PC, on a clock we turn ourselves. `active` = input 4 s ago, a natural pause.
function rig({ start = at(10), saved = {}, level = 'normal', random = () => 0.5 } = {}) {
  const c = { t: start, rnd: random };
  const engine = createEngine({ now: () => c.t, random: () => c.rnd(), saved, level });
  const tick = (o = {}) => engine.tick({ idle: 4, locked: false, blocked: false, lastChatAt: 0, ...o });
  // Passes `ms` with a tick every 10 s; events that come up are spoken (unless speak is false) and returned.
  const run = (ms, o = {}, speak = true) => {
    const out = [];
    for (const end = c.t + ms; c.t < end;) {
      c.t += 10000;
      const e = tick(o);
      if (e && speak) { engine.spoke(e); out.push({ ...e, t: c.t }); }
      else if (e) out.push({ ...e, t: c.t });
    }
    return out;
  };
  const away = (ms) => { c.t += ms; };                // nobody there, nothing ticking (asleep)
  const kinds = (list) => list.map((e) => e.kind);
  return { c, engine, tick, run, away, kinds };
}
// Settled in: active from 14:00 (no time-of-day line), nothing said yet.
const afternoon = (o = {}) => { const r = rig({ start: at(14), ...o }); r.tick(); return r; };

test('levels are the ones in the design', () => {
  assert.deepEqual([LEVELS.quiet.max, LEVELS.quiet.gap, LEVELS.quiet.chat], [3, 2 * HOUR, null]);
  assert.deepEqual([LEVELS.normal.max, LEVELS.normal.gap, LEVELS.normal.chat], [8, 45 * MIN, [60 * MIN, 150 * MIN]]);
  assert.deepEqual([LEVELS.chatty.max, LEVELS.chatty.gap, LEVELS.chatty.chat], [20, 15 * MIN, [25 * MIN, 60 * MIN]]);
  assert.equal(LEVELS.off.max, 0);
});

test('greets after 15 minutes away, not after 14', () => {
  const a = afternoon();
  a.away(14 * MIN); assert.equal(a.tick(), null);
  const b = afternoon();
  b.away(15 * MIN + 5000);
  const e = b.tick();
  assert.equal(e.kind, 'back'); assert.equal(e.long, false);
  assert.ok(Math.abs(e.awayMs - 15 * MIN) < 10000);
});

test('three hours away is a long absence', () => {
  const r = afternoon();
  r.away(3 * HOUR + 10000);
  assert.equal(r.tick().long, true);
});

test('a locked PC counts as away, whatever the mouse does', () => {
  const r = afternoon();
  assert.deepEqual(r.run(20 * MIN, { locked: true, idle: 0 }), []);
  assert.equal(r.tick().kind, 'back');
});

test('waking after hours of sleep gives one greeting and no saved-up lines', () => {
  const r = rig({ start: at(13, 59) });
  r.run(90 * MIN);                                    // some work before the sleep
  r.away(6 * HOUR);
  const woke = r.c.t;
  const said = r.run(119 * MIN);
  assert.equal(said[0].kind, 'back');
  assert.ok(said[0].awayMs > 5.9 * HOUR);
  assert.equal(said.filter((e) => e.kind === 'back').length, 1);
  assert.ok(said.slice(1).every((e) => e.t - woke >= 45 * MIN));
  assert.ok(!r.kinds(said).includes('work'));         // the sleep is not work
});

test('after a restart the last time she saw you counts', () => {
  assert.equal(rig({ start: at(15), saved: { lastSeen: at(14, 40) } }).tick().kind, 'back');
  assert.equal(rig({ start: at(15), saved: { lastSeen: at(14, 55) } }).tick(), null);
  assert.equal(rig({ start: at(15) }).tick(), null);
});

test('long work after two hours, and again at four', () => {
  const r = afternoon({ level: 'quiet' });
  const said = r.run(4 * HOUR + MIN);
  assert.deepEqual(r.kinds(said), ['work', 'work']);
  assert.ok(Math.abs(said[0].t - at(16)) < MIN);
  assert.ok(Math.abs(said[0].workMs - 2 * HOUR) < MIN);
  assert.ok(Math.abs(said[1].workMs - 4 * HOUR) < MIN);
});

test('a five minute break restarts the work clock, a four minute one does not', () => {
  const a = afternoon({ level: 'quiet' });
  a.run(110 * MIN); a.away(5 * MIN + 5000);
  assert.deepEqual(a.run(30 * MIN), []);
  const b = afternoon({ level: 'quiet' });
  b.run(110 * MIN); b.away(4 * MIN);
  assert.deepEqual(b.kinds(b.run(30 * MIN)), ['work']);
});

test('coming back in the morning is one line, not two', () => {
  const r = rig({ start: at(7), saved: { lastSeen: at(23, 0, 8) } });
  const e = r.tick();
  assert.equal(e.kind, 'morning'); assert.ok(e.awayMs >= 7.9 * HOUR);
  r.engine.spoke(e);
  assert.ok(!r.kinds(r.run(4 * HOUR)).includes('morning'));
  assert.equal(rig({ start: at(7), level: 'quiet', saved: { lastSeen: at(23, 0, 8) } }).tick().kind, 'back');
});

test('midday and night once each, inside their hours', () => {
  const noon = rig({ start: at(11, 59), saved: { done: { morning: '2026-12-09' } } });
  const said = noon.run(2 * HOUR);
  assert.equal(said[0].kind, 'midday'); assert.equal(said[0].t, at(12));
  assert.equal(said.filter((e) => e.kind === 'midday').length, 1);
  assert.equal(rig({ start: at(0, 30) }).tick().kind, 'night');
  assert.equal(rig({ start: at(14) }).tick(), null);
  assert.equal(rig({ start: at(5) }).tick().kind, 'morning');
});

test('speaks up by itself 60 to 150 minutes after the last line, never on quiet', () => {
  const r = afternoon();
  const said = r.run(106 * MIN);
  assert.deepEqual(r.kinds(said), ['chat']);
  assert.ok(Math.abs(said[0].t - at(15, 45)) < MIN);
  const q = afternoon({ level: 'quiet' });
  assert.ok(!q.kinds(q.run(8 * HOUR)).includes('chat'));
});

test('the daily limit holds over a restart and ends at midnight', () => {
  const today = { day: '2026-12-09', lastLineAt: at(13), lastSeen: at(13) };
  assert.equal(rig({ start: at(15), saved: { ...today, count: 8 } }).tick(), null);
  assert.equal(rig({ start: at(15), saved: { ...today, count: 7 } }).tick().kind, 'back');
  assert.equal(rig({ start: at(0, 30, 10), saved: { ...today, count: 8 } }).tick().kind, 'back');
});

test('the gap holds over a restart', () => {
  const saved = { day: '2026-12-09', count: 1, lastLineAt: at(15), lastSeen: at(15) };
  assert.equal(rig({ start: at(15, 44), saved }).tick(), null);
  assert.equal(rig({ start: at(15, 45), saved }).tick().kind, 'back');
});

test('waits for a pause, gives up after ten minutes', () => {
  const r = afternoon();
  r.away(20 * MIN);
  assert.equal(r.tick({ idle: 1 }), null);            // typing
  r.c.t += 5000;
  assert.equal(r.tick({ blocked: true }), null);      // talking to her
  assert.equal(r.tick({ idle: 3 }).kind, 'back');
  const s = afternoon();
  s.away(20 * MIN);
  assert.deepEqual(s.run(10 * MIN + 10000, { idle: 1 }), []);
  assert.equal(s.tick({ idle: 3 }), null);
});

test('says nothing to an empty chair', () => {
  const r = afternoon();
  r.away(20 * MIN); r.tick({ idle: 0 });
  r.c.t += 6 * MIN;
  assert.equal(r.tick({ idle: 360 }), null);
});

test('busy: asks again after a minute, the same event', () => {
  const r = afternoon();
  r.away(20 * MIN);
  const e = r.tick();
  r.engine.postpone();
  r.c.t += 50000; assert.equal(r.tick(), null);
  r.c.t += 10000; assert.equal(r.tick().kind, e.kind);
});

test('a chat in the last ten minutes holds small talk, not greetings or work', () => {
  const noon = rig({ start: at(12), saved: { done: {} } });
  assert.equal(noon.tick({ lastChatAt: at(11, 51) }), null);
  assert.equal(noon.tick({ lastChatAt: at(11, 49) }).kind, 'midday');
  const r = afternoon();
  r.away(20 * MIN);
  assert.equal(r.tick({ lastChatAt: r.c.t - MIN }).kind, 'back');
});

test('off says and does nothing; a level can be changed while running', () => {
  const r = afternoon({ level: 'off' });
  assert.deepEqual(r.run(5 * HOUR), []);
  assert.deepEqual(r.engine.touch('click', { opening: true }), { react: false, line: null });
  assert.deepEqual(r.engine.touch('drag'), { react: false, line: null });
  r.engine.setLevel('normal');
  r.away(20 * MIN);
  assert.equal(r.tick().kind, 'back');
  r.engine.setLevel('off');
  assert.equal(r.tick(), null);
});

test('clicks: a small reaction every 20 s, a line now and then', () => {
  const r = afternoon();
  r.c.rnd = () => 0.5;
  assert.deepEqual(r.engine.touch('click', { opening: true }), { react: true, line: null });
  r.c.t += 10000;
  assert.equal(r.engine.touch('click', { opening: true }).react, false);
  r.c.rnd = () => 0.1;
  r.c.t += 20000;
  assert.equal(r.engine.touch('click', { opening: false }).line, null);    // closing the chat
  r.c.t += 20000;
  assert.equal(r.engine.touch('click', { opening: true }).line, 'click');
  r.c.t += 60000;
  assert.equal(r.engine.touch('click', { opening: true }).line, null);     // one line every two minutes
  r.c.t += 60000;
  assert.equal(r.engine.touch('click', { opening: true }).line, 'click');
});

test('four clicks within six seconds annoy her once', () => {
  const r = afternoon();
  const poke = () => { r.c.t += 1500; return r.engine.touch('click', { opening: true }); };
  assert.deepEqual([poke(), poke(), poke()].map((x) => x.line), [null, null, null]);
  assert.deepEqual(poke(), { react: true, line: 'poked' });
  assert.ok([poke(), poke(), poke(), poke(), poke()].every((x) => x.line === null));
  const slow = afternoon();
  for (let i = 0; i < 8; i++) { slow.c.t += 2500; assert.equal(slow.engine.touch('click', { opening: true }).line, null); }
});

test('drags: she always minds, but says so every ten minutes; touches never count', () => {
  const r = afternoon();
  assert.deepEqual(r.engine.touch('drag'), { react: true, line: 'drag' });
  r.c.t += 9 * MIN;
  assert.deepEqual(r.engine.touch('drag'), { react: true, line: null });
  r.c.t += MIN;
  assert.equal(r.engine.touch('drag').line, 'drag');
  assert.equal(r.engine.snapshot().count, 0);
  assert.equal(r.engine.snapshot().lastLineAt, 0);
});

test('a clock set back does not silence her for longer than one gap', () => {
  const r = afternoon();
  r.away(20 * MIN); r.engine.spoke(r.tick());
  r.c.t -= 3 * HOUR;                                  // 11:20
  r.tick();
  const said = r.run(50 * MIN);
  assert.equal(said.length, 1);
});

test('the snapshot carries on in a new engine', () => {
  const r = afternoon();
  r.away(20 * MIN); r.engine.spoke(r.tick());
  const s = r.engine.snapshot();
  assert.equal(s.day, '2026-12-09'); assert.equal(s.count, 1); assert.equal(s.lastLineAt, r.c.t);
  assert.ok(r.c.t - s.lastSeen < 10000);
});

test('odd saved values count as none', () => {
  const r = rig({ start: at(14), saved: { day: 5, count: 'x', lastLineAt: null, lastSeen: 'soon', done: 3 } });
  assert.equal(r.tick(), null);
  assert.equal(r.engine.snapshot().count, 0);
});

test('no "welcome back" once you have already talked to her', () => {
  const r = afternoon();
  r.away(20 * MIN);
  assert.equal(r.tick({ idle: 1 }), null);
  r.c.t += 30000;
  const lastChatAt = r.c.t - 10000;
  assert.equal(r.tick({ lastChatAt }), null);
  r.c.t += 11 * MIN;
  assert.equal(r.tick({ lastChatAt }), null);
});
