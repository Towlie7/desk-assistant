import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createNaturalSynth } from '../renderer/speech/natural.js';

const settle = async () => { for (let i = 0; i < 12; i++) await new Promise((r) => setImmediate(r)); };
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} vs ${b}`);

let last = null;
afterEach(() => { if (last) last.cancel(); });   // a test may stop with a sentence still being waited for

function setup(extra = {}) {
  let clock = 0;
  const events = [], played = [], asked = [];
  const audio = {
    now: () => clock, heard: () => clock, loudness: () => 1,
    play(samples, rate, at, { onStart, onEnd }) {
      const p = { at, end: at + samples.length / rate, onStart, onEnd, started: false, ended: false, stopped: false };
      played.push(p);
      return { end: p.end, stop() { p.stopped = true; } };
    }
  };
  // Moves time on, telling the player what started and ended on the way.
  const advance = async (to) => {
    for (;;) {
      const next = played.filter((p) => !p.stopped && !p.ended).map((p) => (p.started ? p.end : p.at)).filter((t) => t <= to).sort((a, b) => a - b)[0];
      if (next === undefined) break;
      clock = Math.max(clock, next);
      for (const p of played) {
        if (p.stopped) continue;
        if (!p.started && p.at <= clock) { p.started = true; p.onStart(); }
        if (p.started && !p.ended && p.end <= clock) { p.ended = true; p.onEnd(); }
      }
      await settle();
    }
    clock = to;
    await settle();
  };
  const engine = {
    cancels: 0,
    synth({ text, voice, speed }) { return new Promise((resolve, reject) => asked.push({ text, voice, speed, resolve, reject })); },
    cancelAll() { engine.cancels++; }
  };
  const mouth = { cues: null, stops: 0, play(c, f) { mouth.cues = c; mouth.clock = f; }, stop() { mouth.stops++; } };
  const answer = async (i, seconds) => {
    asked[i].resolve(seconds === null ? null : { samples: new Float32Array(seconds * 100), sampleRate: 100, phonemes: ['ɑ'], durations: [1] });
    await settle();
  };
  const utter = (name, text) => ({
    text, natural: true, voice: 'af_heart', rate: 1.05,
    onstart: () => events.push(name + ' start'), onend: () => events.push(name + ' end'),
    onerror: (e) => events.push(name + ' error: ' + e.error + ' | ' + e.rest)
  });
  last = createNaturalSynth({ engine, audio, mouth, ...extra });
  return { synth: last, engine, mouth, asked, played, events, advance, answer, utter };
}

test('the first sentence plays while the second is being made', async () => {
  const t = setup();
  t.synth.speak(t.utter('a', 'One here. Two here.'));
  assert.deepEqual(t.asked.map((a) => a.text), ['One here.', 'Two here.']);
  assert.deepEqual([t.asked[0].voice, t.asked[0].speed], ['af_heart', 1.05]);
  await t.answer(0, 2);
  assert.equal(t.played.length, 1);
  await t.advance(0.5);
  assert.deepEqual(t.events, ['a start']);
});

test('sentences join without a gap, and onend fires only after the last sound', async () => {
  const t = setup();
  t.synth.speak(t.utter('a', 'One here. Two here.'));
  await t.answer(0, 2);
  await t.answer(1, 1);
  near(t.played[1].at, t.played[0].end);
  await t.advance(t.played[1].end - 0.01);
  assert.deepEqual(t.events, ['a start']);
  await t.advance(t.played[1].end + 0.01);
  assert.deepEqual(t.events, ['a start', 'a end']);
  assert.ok(t.mouth.stops >= 1);
});

test('a sentence that comes late starts as soon as it is there, not in the past', async () => {
  const t = setup();
  t.synth.speak(t.utter('a', 'One here. Two here.'));
  await t.answer(0, 1);
  await t.advance(5);
  await t.answer(1, 1);
  assert.ok(t.played[1].at >= 5);
  assert.deepEqual(t.events, ['a start']);
});

test('the mouth gets every cue, on the sound clock', async () => {
  const t = setup();
  t.synth.speak(t.utter('a', 'One here. Two here.'));
  await t.answer(0, 2);
  await t.answer(1, 1);
  assert.equal(t.mouth.cues.length, 2);
  near(t.mouth.cues[1].end, t.played[1].end - 0.05);
});

test('an emoji-only text starts, ends and plays nothing', async () => {
  const t = setup();
  t.synth.speak(t.utter('a', '😀'));
  await t.answer(0, null);
  assert.equal(t.played.length, 0);
  assert.deepEqual(t.events, ['a start', 'a end']);
});

test('cancel while a sentence is being made plays nothing afterwards', async () => {
  const t = setup();
  t.synth.speak(t.utter('a', 'One here. Two here.'));
  await t.answer(0, 2);
  await t.advance(0.5);
  t.synth.cancel();
  assert.ok(t.played[0].stopped);
  assert.equal(t.engine.cancels, 1);
  await t.answer(1, 1);
  await t.advance(10);
  assert.equal(t.played.length, 1);
  assert.deepEqual(t.events, ['a start']);
});

test('speaking again after a cancel works', async () => {
  const t = setup();
  t.synth.speak(t.utter('a', 'One here.'));
  t.synth.cancel();
  t.synth.speak(t.utter('b', 'Two here.'));
  await t.answer(1, 1);
  await t.advance(3);
  assert.deepEqual(t.events, ['b start', 'b end']);
});

test("two queued utterances play in order, with onstart at each one's first sound", async () => {
  const t = setup();
  t.synth.speak(t.utter('a', 'One here.'));
  t.synth.speak(t.utter('b', 'Two here.'));
  await t.answer(0, 2);
  await t.answer(1, 1);
  near(t.played[1].at, t.played[0].end);
  await t.advance(1);
  assert.deepEqual(t.events, ['a start']);
  await t.advance(t.played[0].end + 0.1);
  assert.deepEqual([...t.events].sort(), ['a end', 'a start', 'b start']);
  await t.advance(9);
  assert.equal(t.events.at(-1), 'b end');
});

test('an emoji-only section in the middle waits its turn', async () => {
  const t = setup();
  for (const [n, s] of [['a', 'One here.'], ['b', '😀'], ['c', 'Two here.']]) t.synth.speak(t.utter(n, s));
  await t.answer(0, 2); await t.answer(1, null); await t.answer(2, 1);
  await t.advance(1);
  assert.deepEqual(t.events, ['a start']);
  await t.advance(9);
  assert.equal(t.events.filter((e) => e === 'b end').length, 1);
  assert.ok(t.events.indexOf('b start') > t.events.indexOf('a end'));
  assert.equal(t.events.at(-1), 'c end');
});

test('a failure is reported after what was already made has been heard, with the text that is left', async () => {
  const t = setup();
  t.synth.speak(t.utter('a', 'One here. Two here. Three here.'));
  t.synth.speak(t.utter('b', 'Four here.'));
  await t.answer(0, 2);
  t.asked[1].reject(new Error('device lost'));
  await settle();
  await t.advance(1);
  assert.deepEqual(t.events, ['a start']);
  await t.advance(9);
  assert.deepEqual(t.events, ['a start', 'a error: device lost | Two here. Three here.']);
  assert.equal(t.played.length, 1);
});

test('an engine that takes too long to get going is a failure, not a long silence', async () => {
  const t = setup({ firstMs: 20 });
  t.synth.speak(t.utter('a', 'One here. Two here.'));
  await new Promise((r) => setTimeout(r, 60));
  await settle();
  assert.deepEqual(t.events, ['a error: the voice engine took too long | One here. Two here.']);
  await t.answer(0, 1);
  assert.equal(t.played.length, 0);
});

test('silence around a sentence is trimmed, and the mouth still matches', async () => {
  const t = setup();
  t.synth.speak(t.utter('a', 'One here.'));
  const samples = new Float32Array(300).fill(0.5, 100, 200);   // sound from 1 s to 2 s of 3 s
  t.asked[0].resolve({ samples, sampleRate: 100, phonemes: ['$', 'ɑ', '$'], durations: [1, 1, 1] });
  await settle();
  const p = t.played[0];
  near(p.end - p.at, 0.05 + 1 + 0.25);
  const vowel = t.mouth.cues.find((c) => c.aa > 0);
  near(vowel.t, p.at);                        // 0.05 s into the sound, moved 0.05 s early
  near(vowel.end, p.at + 1);
});

test('a cancelled run stops waiting for its sentences', async () => {
  const t = setup({ laterMs: 400 });
  let late = false;
  const realSet = globalThis.setTimeout, realClear = globalThis.clearTimeout, open = new Set();
  globalThis.setTimeout = (f, ms, ...a) => { const id = realSet(() => { open.delete(id); if (ms === 400) late = true; f(...a); }, ms); open.add(id); return id; };
  globalThis.clearTimeout = (id) => { open.delete(id); realClear(id); };
  try {
    t.synth.speak(t.utter('a', 'One here. Two here.'));
    await t.answer(0, 1);
    assert.equal(open.size, 1);
    t.synth.cancel();
    await settle();
    assert.equal(open.size, 0);
  } finally { globalThis.setTimeout = realSet; globalThis.clearTimeout = realClear; }
  assert.equal(late, false);
});

test('a slow computer with a running engine gets more time than one that cannot load it', async () => {
  const t = setup({ firstMs: 20, readyMs: 400 });
  t.engine.ready = true;
  t.synth.speak(t.utter('a', 'One here.'));
  await new Promise((r) => setTimeout(r, 80));
  await settle();
  assert.deepEqual(t.events, []);
  await t.answer(0, 1);
  assert.equal(t.played.length, 1);
});

test('a running engine that hangs is stopped, so the next reply gets a fresh one; a loading one is left alone', async () => {
  for (const ready of [true, false]) {
    const t = setup({ firstMs: 10, readyMs: 30 });
    t.engine.ready = ready;
    t.engine.stops = 0;
    t.engine.stop = () => { t.engine.stops++; };
    t.synth.speak(t.utter('a', 'One here.'));
    await new Promise((r) => setTimeout(r, 90));
    await settle();
    assert.equal(t.events.length, 1);
    assert.equal(t.engine.stops, ready ? 1 : 0);
  }
});
