// Her modes in the right-click menu.
const { effective, activeMode } = require('./index');

const label = (name) => name.replace(/&/g, '&&');   // in a Windows menu a single & underlines the next letter

const modeMenu = (modes, activeId, onPick) =>
  modes.map((m) => ({ label: label(m.name), type: 'radio', checked: m.id === activeId, click: () => onPick(m.id) }));

// The level picked in this menu is the usual one, so it says when her mode decides instead.
function levelLabel(settings) {
  const { name, level } = effective(settings);
  const text = 'Speaks up on her own';
  if (activeMode(settings).speaksUp === 'usual' || settings.reactionLevel === 'off') return text;
  return `${text} (${label(name)}: ${level[0].toUpperCase() + level.slice(1)})`;
}

module.exports = { modeMenu, levelLabel };
