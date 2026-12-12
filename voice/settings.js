// Settings for talking to her (voice input) and for her natural voice. Kept apart from main.js so they can be tested on their own.

const VOICE_DEFAULTS = {
  voiceInput: false,   // the master switch: microphone, wake words and push-to-talk
  wakeWords: true,     // listen for her name ("Makise" / "Christina")
  micDeviceId: '',     // '' = the Windows default microphone
  voiceEngine: 'cpu',  // which speech engine is installed: 'gpu' or 'cpu'
  voiceDir: '',        // where the voice files live; '' = <settings folder>\voice. Set only by the folder picker.
  speechEngine: 'cpu', // where her natural voice runs: 'gpu' (graphics card) or 'cpu'
  speechDir: '',       // where the natural voice lives; '' = <settings folder>\speech. Set only by the folder picker.
  voiceNameBefore: ''  // the Windows voice to go back to when the natural voice is removed
};

// What the settings page may change. voiceDir and voiceEngine choices that move files are made by the main
// process itself, but the engine pick is a plain preference until an install uses it.
function sanitizeVoiceSettings(p) {
  const out = {};
  for (const k of ['voiceInput', 'wakeWords']) if (typeof p[k] === 'boolean') out[k] = p[k];
  if (typeof p.micDeviceId === 'string' && p.micDeviceId.length <= 200) out.micDeviceId = p.micDeviceId;
  if (p.voiceEngine === 'gpu' || p.voiceEngine === 'cpu') out.voiceEngine = p.voiceEngine;
  if (p.speechEngine === 'gpu' || p.speechEngine === 'cpu') out.speechEngine = p.speechEngine;
  return out;
}

module.exports = { VOICE_DEFAULTS, sanitizeVoiceSettings };
