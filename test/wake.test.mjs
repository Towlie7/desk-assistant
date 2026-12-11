import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchWake, isWakeResult, WAKE_NAMES, VOSK_GRAMMAR } from '../renderer/voice/wake.js';

const cases = [
  ['Hey Makise, what time is it?', true, 'what time is it?'],
  ['Hey, Makise. Open my notes.', true, 'Open my notes.'],
  ['hey makisay what is on my clipboard', true, 'what is on my clipboard'],
  ['Hey Christina, are you there?', true, 'are you there?'],
  ['Hey Kristina tell me a joke', true, 'tell me a joke'],
  ['Makise, how are you?', true, 'how are you?'],
  ['Christina what is the weather', true, 'what is the weather'],
  ['Hey Ma Kise, open Spotify.', true, 'open Spotify.'],
  ['Hey Makise.', true, ''],
  ['I told Christina about the meeting yesterday and', false, ''],
  ['Hey Mike, pass the salt', false, ''],
  ['', false, ''],
];
for (const [text, matched, rest] of cases) {
  test(`matchWake: ${JSON.stringify(text)}`, () => assert.deepEqual(matchWake(text), { matched, rest }));
}

test('isWakeResult accepts Vosk spellings of her names, rejects look-alikes', () => {
  for (const t of ['hey ma keys', 'hey ma keys a', 'ma kee say', 'mackie say', 'kristina [unk]', 'hey christina', '[unk] hey kristina']) {
    assert.equal(isWakeResult(t), true, t);
  }
  for (const t of ['[unk]', '', 'hey', 'a', '[unk] makes', '[unk] case a', 'hey ma']) {
    assert.equal(isWakeResult(t), false, t);
  }
});

test('names and grammar', () => {
  assert.deepEqual(WAKE_NAMES, ['makise', 'christina']);
  assert.ok(VOSK_GRAMMAR.includes('[unk]'));
});
