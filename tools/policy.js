// Per-tool control: Always / Ask / Never (Settings > Tools), plus forced Ask after she has read the
// clipboard or the screen, so text she just read can never set off an action without a card.

const TOOLS = [
  { id: 'timers', label: 'Timers and reminders', def: 'always' },
  { id: 'weather', label: 'Weather', def: 'always' },
  { id: 'openSite', label: 'Open websites', def: 'ask' },
  { id: 'openApp', label: 'Open apps', def: 'ask' },
  { id: 'openFile', label: 'Open files and folders', def: 'ask' },
  { id: 'clipboardRead', label: 'Read the clipboard', def: 'ask' },
  { id: 'clipboardSet', label: 'Set the clipboard', def: 'ask' },
  { id: 'screen', label: 'Look at the screen', def: 'ask' }
];
const MODES = ['always', 'ask', 'never'];

function sanitizeModes(saved) {
  const src = saved && typeof saved === 'object' ? saved : {};
  return Object.fromEntries(TOOLS.map((t) => [t.id, MODES.includes(src[t.id]) ? src[t.id] : t.def]));
}

// 'run' | 'ask' | 'skip'
function decide(id, modes, { forced = false } = {}) {
  const mode = (modes || {})[id];
  if (!MODES.includes(mode) || mode === 'never') return 'skip';
  if (forced || mode === 'ask') return 'ask';
  return 'run';
}

module.exports = { TOOLS, MODES, sanitizeModes, decide };
