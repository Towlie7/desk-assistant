const { test } = require('node:test');
const assert = require('node:assert/strict');
const { VOICE_DEFAULTS, sanitizeVoiceSettings } = require('../voice/settings.js');

test('defaults', () => {
  assert.deepEqual(VOICE_DEFAULTS, { voiceInput: false, wakeWords: true, micDeviceId: '', voiceEngine: 'cpu', voiceDir: '',
    speechEngine: 'cpu', speechDir: '', voiceNameBefore: '' });
});

test('keeps valid values', () => {
  assert.deepEqual(
    sanitizeVoiceSettings({ voiceInput: true, wakeWords: false, micDeviceId: 'abc123', voiceEngine: 'gpu' }),
    { voiceInput: true, wakeWords: false, micDeviceId: 'abc123', voiceEngine: 'gpu' });
});

test('drops invalid values and unknown keys', () => {
  assert.deepEqual(sanitizeVoiceSettings({ voiceInput: 'yes', voiceEngine: 'tpu', micDeviceId: 5, other: 1 }), {});
  assert.deepEqual(sanitizeVoiceSettings({ micDeviceId: 'x'.repeat(201) }), {});
});

test('never accepts voiceDir from the page', () => {
  assert.deepEqual(sanitizeVoiceSettings({ voiceDir: 'C:\\Windows' }), {});
});

test('never accepts speechDir or voiceNameBefore from the page', () => {
  assert.deepEqual(sanitizeVoiceSettings({ speechDir: 'C:\\Windows', voiceNameBefore: 'x' }), {});
});

test('keeps a valid speech engine, drops others', () => {
  assert.deepEqual(sanitizeVoiceSettings({ speechEngine: 'gpu' }), { speechEngine: 'gpu' });
  assert.deepEqual(sanitizeVoiceSettings({ speechEngine: 'tpu' }), {});
});
