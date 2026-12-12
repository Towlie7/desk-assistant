import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chooseVoice, windowsVoice } from '../renderer/speech/voice-choice.js';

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

test('when a natural voice fails, Windows speaks in the usual Windows voice', () => {
  assert.equal(windowsVoice('Zira', 'David', ''), 'Zira');                         // not a natural voice: itself
  assert.equal(windowsVoice('kokoro:bf_emma', 'David', 'Old'), 'David');            // only the mode has a natural voice
  assert.equal(windowsVoice('kokoro:bf_emma', 'kokoro:af_heart', 'Zira'), 'Zira');  // the one from before the natural voice
  assert.equal(windowsVoice('kokoro:bf_emma', '', 'Old'), '');                      // Automatic
});
