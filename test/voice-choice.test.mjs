import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chooseVoice } from '../renderer/speech/voice-choice.js';

const usual = { name: 'Zira', pitch: 1.1, rate: 1.05 }, mode = { name: 'kokoro:bf_emma', pitch: 1, rate: 0.9 };

test('the mode voice, or the whole usual voice when it is gone', () => {
  assert.deepEqual(chooseVoice(usual, null, () => true), usual);
  assert.deepEqual(chooseVoice(usual, mode, () => true), mode);
  assert.deepEqual(chooseVoice(usual, mode, () => false), usual);
});

test('"Automatic" needs no installed voice', () => {
  const auto = { name: '', pitch: 1.3, rate: 0.9 };
  assert.deepEqual(chooseVoice(usual, auto, () => false), auto);
});
