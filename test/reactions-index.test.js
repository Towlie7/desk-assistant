const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createReactions } = require('../reactions/index.js');
const { createEngine } = require('../reactions/engine.js');
const { createPicker, BUILT_IN } = require('../reactions/lines.js');

const MIN = 60000;
const builtIn = new Set(Object.values(BUILT_IN).flat().map((l) => l.text));

// The real rules and lines; only Windows, the AI and the page are stand-ins. You have just come back from 20 minutes away.
function rig(o = {}) {
  const c = { t: new Date(2026, 11, 9, 15).getTime(), rnd: 0.5, shown: [], asked: [], saved: [], busyCalls: 0,
    busy: { known: true, busy: false }, showOk: true, settings: { reactionLevel: 'normal', reactionSource: 'gemini', reactionFacts: true, reactionLines: '', systemPrompt: 'P', moods: true }, ...o };
  const now = () => c.t;
  c.engine = createEngine({ now, random: () => 0.5, saved: { lastSeen: c.t - 20 * MIN }, level: 'normal' });
  c.r = createReactions({
    engine: c.engine, picker: createPicker(), now, random: () => c.rnd, log: () => {}, aiTimeout: 50,
    busyCheck: async () => { c.busyCalls++; return typeof c.busy === 'function' ? c.busy(c.busyCalls) : c.busy; },
    ask: async (req) => { c.asked.push(req); return c.ai ? c.ai(c) : '[smug] From the AI.'; },
    ...(c.mode ? { getMode: () => c.mode } : {}), getSettings: () => c.settings, getFacts: () => 'FACTS', getInput: () => ({ idle: 4, locked: false }),
    show: async (line) => { c.shown.push(line); return c.showOk; }, save: (s) => c.saved.push(s)
  });
  return c;
}
const count = (c) => c.engine.snapshot().count;

test('asks the AI, shows its line and counts it', async () => {
  const c = rig();
  await c.r.tick();
  assert.equal(c.shown.length, 1);
  assert.deepEqual([c.shown[0].text, c.shown[0].mood], ['From the AI.', 'smug']);
  assert.equal(count(c), 1);
  assert.ok(c.asked[0].user.includes('20 minutes')); assert.equal(c.asked[0].system.changing, 'FACTS');
  assert.equal(c.saved.at(-1).count, 1);
  assert.ok(c.saved.at(-1).recent.length);
});

test('one line in three is built-in; built-in only never asks; facts can stay home', async () => {
  const a = rig({ rnd: 0.2 }); await a.r.tick();
  assert.equal(a.asked.length, 0); assert.ok(builtIn.has(a.shown[0].text));
  const b = rig(); b.settings.reactionSource = 'builtin'; await b.r.tick();
  assert.equal(b.asked.length, 0); assert.equal(b.shown.length, 1);
  const d = rig(); d.settings.reactionFacts = false; await d.r.tick();
  assert.equal(d.asked[0].system.changing, '');
});

test('busy: nothing is asked or shown, and she tries again a minute later', async () => {
  const c = rig({ busy: { known: true, busy: true } });
  await c.r.tick();
  assert.deepEqual([c.asked.length, c.shown.length, count(c)], [0, 0, 0]);
  await c.r.tick(); assert.equal(c.busyCalls, 1);
  c.busy = { known: true, busy: false }; c.t += MIN;
  await c.r.tick(); assert.equal(c.shown.length, 1);
});

test('when Windows cannot say, she stays quiet and Settings can tell', async () => {
  const c = rig({ busy: { known: false, busy: true } });
  assert.equal(c.r.status().canCheck, null);
  await c.r.tick();
  assert.equal(c.shown.length, 0); assert.equal(c.r.status().canCheck, false);
});

test('an AI that fails, rambles or hangs is replaced by a built-in line', async () => {
  for (const ai of [() => { throw new Error('offline'); }, () => 'x'.repeat(500), () => '[smug]', () => new Promise(() => {})]) {
    const c = rig({ ai });
    await c.r.tick();
    assert.equal(c.shown.length, 1); assert.ok(builtIn.has(c.shown[0].text));
    assert.equal(count(c), 1);
  }
});

test('after "limit reached" she leaves the AI alone for an hour', async () => {
  const c = rig({ ai: () => { throw Object.assign(new Error('quota'), { status: 429 }); } });
  await c.r.tick();
  const again = async (ms) => { c.t += ms; await c.r.tick(); };
  await again(46 * MIN);           // back once more, still within the hour
  assert.equal(c.shown.length, 2); assert.equal(c.asked.length, 1);
  await again(46 * MIN);
  assert.equal(c.shown.length, 3); assert.equal(c.asked.length, 2);
});

test('you start talking to her, or open a game, while the AI writes: nothing is shown', async () => {
  for (const ai of [(c) => { c.r.setPageBlocked(true); return 'Late.'; }, (c) => { c.t += 1000; c.r.chatted(); return 'Late.'; },
    (c) => { c.busy = { known: true, busy: true }; return 'Late.'; }, (c) => { c.r.setLevel('off'); return 'Late.'; }]) {
    const c = rig({ ai });
    await c.r.tick();
    assert.equal(c.shown.length, 0); assert.equal(count(c), 0);
  }
});

test('a line the page could not show is not counted, and is kept instead of asking the AI again', async () => {
  const c = rig({ showOk: false });
  await c.r.tick();
  assert.equal(count(c), 0); assert.deepEqual(c.r.takeOwnLines(), []);
  c.showOk = true; c.t += MIN;
  await c.r.tick();
  assert.equal(count(c), 1); assert.equal(c.asked.length, 1);
});

test('one at a time', async () => {
  const c = rig();
  await Promise.all([c.r.tick(), c.r.tick(), c.r.tick()]);
  assert.equal(c.shown.length, 1); assert.equal(c.busyCalls, 2);     // before asking, and after
});

test('her own lines go along once with the next message, and come back if it fails', async () => {
  const c = rig();
  await c.r.tick();
  const lines = c.r.takeOwnLines();
  assert.deepEqual(lines.map((l) => l.text), ['From the AI.']);
  assert.deepEqual(c.r.takeOwnLines(), []);
  c.r.giveBack(lines);
  assert.equal(c.r.takeOwnLines().length, 1);
  c.r.giveBack(lines); c.r.clearOwnLines();
  assert.deepEqual(c.r.takeOwnLines(), []);
});

test("the user's own lines are said, but never go to an AI", async () => {
  const d = rig();
  d.settings.reactionLines = Array.from({ length: 200 }, (_, i) => 'back: Mine ' + i).join('\n');
  d.rnd = 0.3;
  await d.r.tick();
  assert.match(d.shown[0].text, /^Mine/);
  assert.deepEqual(d.r.takeOwnLines(), []);
  d.rnd = 0.5; d.t += 46 * MIN;
  await d.r.tick();
  assert.equal(d.asked.length, 1);
  assert.ok(!JSON.stringify(d.asked).includes('Mine'));
});

test('say something now: works when off and busy, is not counted, and says what went wrong', async () => {
  const c = rig({ busy: { known: true, busy: true } });
  c.settings.reactionLevel = 'off'; c.r.setLevel('off');
  assert.deepEqual(await c.r.sayNow(), { from: 'ai', note: '' });
  assert.equal(count(c), 0); assert.equal(c.shown.length, 1);
  c.ai = () => { throw new Error('No API key for Google Gemini yet.'); };
  const r = await c.r.sayNow();
  assert.equal(r.from, 'builtin'); assert.match(r.note, /No API key/);
  c.showOk = false;
  assert.equal((await c.r.sayNow()).from, null);
});

test('clicks and drags bring a line from their pool', () => {
  const c = rig();
  const r = c.r.touch('drag', false);
  assert.equal(r.react, true);
  assert.ok(BUILT_IN.drag.some((l) => l.text === r.line.text));
  assert.equal(c.r.touch('drag', false).line, null);
  assert.equal(c.r.takeOwnLines().length, 1);
  assert.equal(count(c), 0);
});

test('when she last saw you is saved now and then, even if nothing is said', async () => {
  const c = rig({ busy: { known: true, busy: true } });
  await c.r.tick();
  const n = c.saved.length;
  c.t += 30000; await c.r.tick(); assert.equal(c.saved.length, n);
  c.t += 31000; await c.r.tick(); assert.equal(c.saved.length, n + 1);
});

test('a game that opens while the AI is failing is noticed too', async () => {
  for (const ai of [() => { throw new Error('offline'); }, () => new Promise(() => {}), () => '[smug]']) {
    const c = rig({ ai, busy: (n) => ({ known: true, busy: n > 1 }) });
    await c.r.tick();
    assert.deepEqual([c.busyCalls, c.shown.length, count(c)], [2, 0, 0]);
  }
});

test('what she must forget also goes from the lines she keeps', async () => {
  const c = rig({ ai: () => '[happy] How is Miso the cat?' });
  await c.r.tick();
  assert.equal(c.shown[0].text, 'How is Miso the cat?');
  c.r.forget();
  assert.ok(!JSON.stringify(c.saved.at(-1)).includes('Miso'));
  assert.deepEqual(c.r.takeOwnLines(), []);
  await c.r.sayNow();
  assert.ok(!c.asked.at(-1).user.includes('Miso'));
});

test('a line that was waiting, or still being written, when she had to forget is not used', async () => {
  const waiting = rig({ ai: () => 'How is Miso the cat?', showOk: false });
  await waiting.r.tick(); waiting.r.forget();
  waiting.ai = () => 'Something else.'; waiting.showOk = true; waiting.t += MIN;
  await waiting.r.tick();
  assert.equal(waiting.shown.at(-1).text, 'Something else.');
  const writing = rig({ ai: (c) => { c.r.forget(); return 'How is Miso the cat?'; } });
  await writing.r.tick();
  assert.ok(builtIn.has(writing.shown[0].text));
  assert.ok(!JSON.stringify(writing.saved.at(-1)).includes('Miso'));
});

test('her mode decides the manner for the AI and the built-in lines', async () => {
  const { LINE_SETS } = require('../reactions/lines.js');
  const inSet = (pool, text) => LINE_SETS.focus[pool].some((l) => l.text === text);
  const mode = { manner: 'MANNER', set: 'focus' };
  const a = rig({ mode }); await a.r.tick();
  assert.ok(a.asked[0].system.fixed.includes('MANNER'));
  const b = rig({ mode, rnd: 0.2 }); await b.r.tick();
  assert.ok(inSet('back', b.shown[0].text));
  assert.ok(inSet('drag', b.r.touch('drag', false).line.text));
});

test('a mode switched while the AI is writing: the old line is dropped, a new one is written', async () => {
  const c = rig({ mode: { manner: 'OLD', set: 'kurisu' } });
  c.ai = (k) => {
    if (k.asked.length > 1) return '[happy] New mode line.';
    k.mode = { manner: 'NEW', set: 'gentle' }; k.r.setLevel('normal');     // the level itself stays the same
    return '[smug] Old mode line.';
  };
  await c.r.tick(); assert.equal(c.shown.length, 0);
  c.t += MIN; await c.r.tick();
  assert.deepEqual(c.shown.map((l) => l.text), ['New mode line.']);
  assert.ok(c.asked[1].system.fixed.includes('NEW'));
});
