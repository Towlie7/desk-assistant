const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DEFAULT_VOICE, voiceLabel, voiceAfterInstall, voiceAfterRemove } = require('../voice/speech-voices.js');

test('voice labels', () => {
  assert.equal(voiceLabel('bf_emma'), 'Emma (British)');
  assert.equal(voiceLabel('af_heart'), 'Heart (American)');
});

test('install picks the default and remembers the Windows voice', () => {
  assert.deepEqual(voiceAfterInstall({ voiceName: 'Microsoft Zira' }), { voiceName: 'kokoro:' + DEFAULT_VOICE, voiceNameBefore: 'Microsoft Zira' });
});

test('install keeps a natural voice that is already chosen', () => {
  assert.deepEqual(voiceAfterInstall({ voiceName: 'kokoro:bf_emma', voiceNameBefore: 'Microsoft Zira' }), {});
});

test('remove restores the Windows voice', () => {
  assert.deepEqual(voiceAfterRemove({ voiceName: 'kokoro:af_heart', voiceNameBefore: 'Microsoft Zira' }), { voiceName: 'Microsoft Zira', voiceNameBefore: '' });
});

test('remove leaves a Windows voice picked since then alone', () => {
  assert.deepEqual(voiceAfterRemove({ voiceName: 'Microsoft David', voiceNameBefore: 'Microsoft Zira' }), { voiceNameBefore: '' });
});
