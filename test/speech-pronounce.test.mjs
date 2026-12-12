import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createPronouncer, spoken, chunkPhonemes } from '../renderer/speech/pronounce.js';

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
