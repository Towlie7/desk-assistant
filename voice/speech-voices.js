// Her natural voices: names for Settings, and which voice is chosen after installing or removing them.
// A natural voice is saved as "kokoro:<id>" in voiceName; anything else there is a Windows voice.

const PREFIX = 'kokoro:';
const DEFAULT_VOICE = 'af_heart';

// 'bf_emma' -> 'Emma (British)'
function voiceLabel(id) {
  const name = id.slice(3);
  return `${name[0].toUpperCase()}${name.slice(1)} (${id[0] === 'b' ? 'British' : 'American'})`;
}

const isNatural = (name) => typeof name === 'string' && name.startsWith(PREFIX);

// Both return the settings to change.
function voiceAfterInstall(settings) {
  if (isNatural(settings.voiceName)) return {};
  return { voiceName: PREFIX + DEFAULT_VOICE, voiceNameBefore: settings.voiceName || '' };
}
function voiceAfterRemove(settings) {
  return isNatural(settings.voiceName) ? { voiceName: settings.voiceNameBefore || '', voiceNameBefore: '' } : { voiceNameBefore: '' };
}

module.exports = { PREFIX, DEFAULT_VOICE, voiceLabel, voiceAfterInstall, voiceAfterRemove };
