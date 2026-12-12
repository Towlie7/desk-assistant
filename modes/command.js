// "Focus mode", "switch to Gentle", "back to normal": short commands that switch her mode without the AI. The
// whole message has to be the command, so talking about a mode never switches anything. Anything looser is left
// to the AI and its [mode: ...] tag (modes/prompt.js).

const plain = (s) => String(s == null ? '' : s).toLowerCase().replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();

const CALL = /^(?:(?:hey|hi|ok|okay)[ ,]+)?(?:makise|christina)\b[ ,.!]*/;   // her name in front
const SWITCH = /^(?:(?:(?:switch|change|go|get) (?:back |over )?(?:to|into)|be|back to) )(.+)$/;

// The id of the mode with this name, or null.
function findMode(name, modes) {
  const n = plain(name);
  const by = (s) => (modes.find((m) => plain(m.name) === s) || {}).id;
  return by(n) || by(n.replace(/ (?:mode|personality)$/, '')) || null;
}

function matchModeCommand(text, modes) {
  const t = plain(text).replace(CALL, '').replace(/^please[ ,]+/, '').replace(/[ .!,]+$/, '').replace(/[ ,]+please$/, '');
  const asked = SWITCH.exec(t);
  if (!asked && !/ mode$/.test(t)) return null;
  const name = asked ? asked[1] : t;
  return findMode(name, modes) || (/^normal(?: mode)?$/.test(name) ? 'kurisu' : null);
}

module.exports = { matchModeCommand, findMode };
