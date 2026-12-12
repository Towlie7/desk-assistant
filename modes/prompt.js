// What the AI is told about her mode: how to act right now, and how to switch when the user asks for it.

// Part of every request, also for the lines she says on her own.
function mannerText(mode, { moods }) {
  const manner = mode.manner.trim();
  const parts = manner ? [manner] : [];
  if (moods && mode.leans.length) parts.push(`You lean towards these moods: ${mode.leans.join(', ')}.`);
  if (moods && mode.rare.length) parts.push(`You rarely show these: ${mode.rare.join(', ')}.`);
  if (!parts.length) return '';
  return `How you act right now (${mode.name.replace(/ mode$/i, '')} mode): ${parts.join(' ')} ` +
    'Where this differs from the text above, or from your earlier replies, this wins.';
}

// Only for chat: the tag is read and removed by tools/tags.js.
function modeInstruction(modes, active) {
  return 'The user can switch how you act. Your modes: ' + modes.map((m) => m.name).join(', ') + `. You are now in ${active.name}. ` +
    'Only when the user asks you to change your manner (for example "be nicer today") and another mode fits, write [mode: NAME] ' +
    'with its name, and say in a few words that you will. It counts from your next reply. The user never sees the tag, so never mention it.';
}

module.exports = { mannerText, modeInstruction };
