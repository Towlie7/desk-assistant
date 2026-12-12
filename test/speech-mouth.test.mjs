import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTimeline, guessWord } from '../renderer/speech/shapes.js';
import { createMouth } from '../renderer/speech/mouth.js';

const V = ['aa', 'ih', 'ou', 'ee', 'oh'];
const total = (c) => V.reduce((n, k) => n + c[k], 0);
const biggest = (c) => V.reduce((a, b) => (c[b] > c[a] ? b : a));
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} vs ${b}`);
const line = (s, audioSeconds = 1, durations = null) => buildTimeline({ phonemes: [...s], durations: durations || [...s].map(() => 10), audioSeconds });

test('durations are scaled to the real audio and moved 50 ms early', () => {
  const cues = line('ɑi');
  near(cues[0].t, 0);
  near(cues[1].t, 0.45);
  near(cues[1].end, 0.95);
  assert.ok(cues.every((c) => c.t >= 0 && c.end >= c.t));
});

test("a stress mark's time goes to the vowel after it", () => {
  const cues = line('kˈɑ', 3);
  assert.equal(cues.length, 2);
  near(cues[1].t, 0.95);
  near(cues[1].end, 2.95);
  assert.equal(biggest(cues[1]), 'aa');
});

test('a long mark stretches the vowel before it', () => {
  const cues = line('iː', 2);
  assert.equal(cues.length, 1);
  near(cues[0].end, 1.95);
});

test('m, b and p close the mouth', () => {
  for (const c of 'mbp') assert.equal(total(line('ɑ' + c + 'ɑ')[1]), 0, c);
});

test('vowels use their own shape', () => {
  for (const [p, k] of Object.entries({ ɑ: 'aa', æ: 'aa', ʌ: 'aa', ɪ: 'ih', i: 'ee', ɛ: 'ee', u: 'ou', ʊ: 'ou', O: 'oh', ɔ: 'oh' })) {
    assert.equal(biggest(line(p)[0]), k, p);
  }
});

test('diphthongs glide from one shape to another', () => {
  const cues = line('I');
  assert.equal(cues.length, 2);
  assert.deepEqual(cues.map(biggest), ['aa', 'ih']);
  near(cues[0].end, cues[1].t);
});

test('punctuation and spaces: a pause rests the mouth, a space between words does not', () => {
  const cues = line('ɑ.ɑ');
  assert.equal(total(cues[1]), 0);
  assert.equal(line('ɑ ɑ').filter((c) => total(c) === 0).length, 0);
});

test('other consonants open a little, less than vowels; f and v nearly close', () => {
  const t = total(line('tɑ')[0]), f = total(line('fɑ')[0]), a = total(line('ɑ')[0]);
  assert.ok(t > 0 && t < a);
  assert.ok(f > 0 && f < t);
});

test('no shape ever totals more than 1', () => {
  for (const c of line('$həlˈO. ˈI ˈæm mɑkˈisA kˈʊɹisu, ʧʤʃʒθðwjlɹŋɡWYᵊɐɚɜ$', 5)) assert.ok(total(c) <= 1 + 1e-9);
});

function run(steps, until, cues) {
  const m = createMouth();
  let now = 0;
  m.play(cues, () => now);
  let s;
  for (let i = 1; i <= steps; i++) { now = (until * i) / steps; s = m.sample(until / steps); }
  return { m, s };
}

test('sample follows the clock, not the frames', () => {
  const cues = line('ɑiuO', 1.2);
  for (const until of [0.2, 0.5, 0.8, 1.1]) {
    const a = run(Math.round(until * 30), until, cues).s, b = run(Math.round(until * 144), until, cues).s;
    for (const k of V) near(a[k], b[k], 0.1);
  }
});

test('the mouth is really closed during an m', () => {
  const { s } = run(60, 0.62, line('ɑmɑ', 1.2));   // the m lasts from 0.35 to 0.75
  assert.ok(s.level < 0.08, String(s.level));
});

test('stop closes the mouth within 0.2 s', () => {
  const { m, s } = run(30, 0.4, line('ɑ', 1));
  assert.ok(s.level > 0.3);
  m.stop();
  let r;
  for (let i = 0; i < 12; i++) r = m.sample(1 / 60);
  assert.ok(r.level < 0.05, String(r.level));
});

test('a quiet moment opens the mouth less than a loud one', () => {
  const at = (loud) => { const m = createMouth(); m.play(line('ɑ', 1), () => 0.4); let s; for (let i = 0; i < 30; i++) s = m.sample(1 / 60, loud); return s.level; };
  assert.ok(at(0.1) < at(1) * 0.8);
  assert.ok(at(0.1) > 0.05);
});

test('guessWord reads the spelling', () => {
  const cues = guessWord('boom', 0.4);
  assert.equal(total(cues[0]), 0);
  assert.equal(total(cues[cues.length - 1]), 0);
  assert.ok(cues.some((c) => total(c) > 0 && biggest(c) === 'ou'));
  near(cues[cues.length - 1].end, 0.4);
});

test('guessWord copes with anything', () => {
  assert.deepEqual(guessWord('', 0.4), []);
  assert.deepEqual(guessWord('😀', 0.4), []);
  for (const w of ['42', "don't", 'rhythm', 'Ünë', 'A']) for (const c of guessWord(w, 0.3)) assert.ok(total(c) <= 1);
});

test('guessWord knows the common words and endings spelling gets wrong', () => {
  const widest = (w) => {
    const total = {};
    for (const c of guessWord(w, 0.3)) for (const k of ['aa', 'ih', 'ou', 'ee', 'oh']) total[k] = (total[k] || 0) + c[k] * (c.end - c.t);
    return Object.entries(total).sort((a, b) => b[1] - a[1])[0][0];
  };
  for (const w of ['oh', 'no', 'go', 'so', 'home']) assert.equal(widest(w), 'oh', w);
  for (const w of ['you', 'to', 'do', 'who']) assert.equal(widest(w), 'ou', w);
  for (const w of ['me', 'he', 'be']) assert.equal(widest(w), 'ee', w);
  for (const w of ['what', 'hot']) assert.equal(widest(w), 'aa', w);
});

test('guessWord is not fooled by words that are also built-in names', () => {
  for (const w of ['constructor', 'valueOf', '__proto__', 'toString']) assert.ok(guessWord(w, 0.3).length, w);
});
