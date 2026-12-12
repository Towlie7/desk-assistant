// Which voice a reply is spoken in: her mode's, or the usual one. Both are { name, pitch, rate }, mode may be null.
// When the mode's voice is gone (its files were removed), the usual voice comes with its own pitch and speed.
export function chooseVoice(usual, mode, isInstalled) {
  return mode && (!mode.name || isInstalled(mode.name)) ? mode : usual;
}

// The Windows voice for a chosen one ('' = Automatic). A natural voice that fails gives way to the usual Windows
// voice; when the usual one is natural too, to the Windows voice from before it was installed.
export function windowsVoice(name, usual, before) {
  const natural = (n) => n.startsWith('kokoro:');
  if (!natural(name)) return name;
  return natural(usual) ? before : usual;
}
