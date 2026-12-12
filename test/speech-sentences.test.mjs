import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitSentences } from '../renderer/speech/sentences.js';

const words = (s) => s.split(/\s+/).filter(Boolean);

test('splits at sentence ends', () => {
  assert.deepEqual(splitSentences('Hi. You again?'), ['Hi.', 'You again?']);
  assert.deepEqual(splitSentences('Really?! "Fine." Go on… then'), ['Really?!', '"Fine."', 'Go on…', 'then']);
});

test('line breaks end a sentence', () => {
  assert.deepEqual(splitSentences('First line\nSecond line'), ['First line', 'Second line']);
});

test('numbers and titles do not end a sentence', () => {
  assert.deepEqual(splitSentences('It is 3.5 now, Dr. Smith.'), ['It is 3.5 now, Dr. Smith.']);
});

test('a very long sentence is split at commas or spaces, losing nothing', () => {
  const long = Array.from({ length: 150 }, (_, i) => 'word' + i + (i % 20 === 19 ? ',' : '')).join(' ') + '.';
  assert.ok(long.length > 900);
  const parts = splitSentences(long);
  assert.ok(parts.length >= 4);
  for (const p of parts) assert.ok(p.length <= 300, String(p.length));
  assert.deepEqual(words(parts.join(' ')), words(long));
});

test('one endless word is cut too', () => {
  const parts = splitSentences('a'.repeat(700));
  assert.ok(parts.every((p) => p.length <= 300));
  assert.equal(parts.join(''), 'a'.repeat(700));
});

test('nothing to say gives nothing', () => {
  assert.deepEqual(splitSentences('  \n '), []);
});
