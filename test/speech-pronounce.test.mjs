import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import * as P from '../renderer/speech/pronounce.js';
const { createPronouncer, spoken, chunkPhonemes, soundsOf } = P;

const dictionary = fileURLToPath(new URL('../renderer/speech/vendor/headtts/en-us.txt', import.meta.url));
const pronounce = await createPronouncer({ dictionary });
const say = (t) => pronounce(t).join('');

test('her name uses our pronunciation', () => {
  assert.equal(say('Makise Kurisu'), 'mɑkˈisA kˈʊɹisu');
});

test('a curly apostrophe reads like a straight one', () => {
  assert.equal(say('don’t'), say("don't"));
});

test('symbols are read out', () => {
  assert.equal(spoken('It costs $5.50, 20% off.'), 'It costs 5.50 dollars, 20 percent off.');
  assert.equal(spoken('$1 & £3'), '1 dollar and 3 pounds');
  assert.equal(spoken('23°C or 70 °F, -5°'), '23 degrees Celsius or 70 degrees Fahrenheit, -5 degrees');
  assert.equal(spoken('at 3:30pm, 9:05, 10:00'), 'at 3 30 p m, 9 oh 5, 10 o\'clock');
  assert.equal(spoken('See https://example.com/a?b=1 now'), 'See the link now');
  assert.equal(spoken('2 + 2 = 4'), '2 plus 2 equals 4');
  assert.equal(spoken('pages 3-5'), 'pages 3 to 5');
});

test('ordinary text is left alone', () => {
  const t = "Hmph. It's not like I was waiting - okay?";
  assert.equal(spoken(t), t);
});

test('emoji and symbols alone have no sounds', () => {
  for (const t of ['😀', '***', '...', '', '—']) assert.equal(pronounce(t).some((p) => /\p{L}/u.test(p)), false, t);
});

test('every sound is one the model knows', () => {
  const known = new Set(Object.keys(pronounce.tokens));
  for (const p of pronounce('The quick brown fox jumps over 13 lazy dogs; "really"? Yes: (fine) — Ünïcode, naïve café!')) assert.ok(known.has(p), p);
});

test('odd input never hangs', () => {
  for (const t of ["'", "''''", '-', 'a-', "-'-", 'x'.repeat(300), 'QQQ', '1'.repeat(300), '.5.', "o'o'o", 'ßß', 'ÆØ', 'zzz-yyy']) pronounce(t);
  const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZ'-.";
  for (const a of abc) for (const b of abc) for (const c of abc) pronounce(a + b + c);
});

test('too many sounds at once are cut between words, losing nothing', () => {
  const all = [...('kˈæt '.repeat(250) + '.')];
  const parts = chunkPhonemes(all, 500);
  assert.ok(parts.length >= 3);
  for (const p of parts) assert.ok(p.length <= 500);
  assert.equal(parts.flat().join(''), all.join(''));
  assert.ok(parts.slice(0, -1).every((p) => p[p.length - 1] === ' '));
  assert.deepEqual(chunkPhonemes(['a'], 500), [['a']]);
});

test('a time does not eat into the next word, or the full stop', () => {
  assert.equal(spoken('See you at 10:30 and bring coffee'), 'See you at 10 30 and bring coffee');
  assert.equal(spoken('7:30 at my place'), '7 30 at my place');
  assert.equal(spoken('5:30 please'), '5 30 please');
  assert.equal(spoken('Come at 10:30. Bye'), 'Come at 10 30. Bye');
  assert.equal(spoken('7:05 a.m. or 8 PM, 9:15 PM'), '7 oh 5 a m or 8 PM, 9 15 p m');
});

test('amounts, ranges, phone numbers and sums', () => {
  assert.equal(spoken('$5 million'), '5 million dollars');
  assert.equal(spoken('$2.5bn and €3k'), '2.5 billion dollars and 3 thousand euros');
  assert.equal(spoken('$50-100'), '50 to 100 dollars');
  assert.equal(spoken('call 555-1234 or 1-800-555-1234'), 'call 555 1234 or 1 800 555 1234');
  assert.equal(spoken('2024-2025, 10–20%'), '2024 to 2025, 10 to 20 percent');
  assert.equal(spoken('10 - 3 = 7'), '10 minus 3 equals 7');
  assert.equal(spoken('$5 more'), '5 dollars more');
});

test('text in another script is an error, so another voice can read it; symbols are just silent', () => {
  assert.throws(() => soundsOf(pronounce, 'こんにちは'), /only speaks English/);
  assert.throws(() => soundsOf(pronounce, 'Привет, как дела?'), /only speaks English/);
  assert.equal(soundsOf(pronounce, '😀 ...'), null);
  assert.ok(soundsOf(pronounce, 'Hello').length);
});
