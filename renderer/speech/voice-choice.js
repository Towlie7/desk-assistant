// Which voice a reply is spoken in: her mode's, or the usual one. Both are { name, pitch, rate }, mode may be null.
// When the mode's voice is gone (its files were removed), the usual voice comes with its own pitch and speed.
export function chooseVoice(usual, mode, isInstalled) {
  return mode && (!mode.name || isInstalled(mode.name)) ? mode : usual;
}
