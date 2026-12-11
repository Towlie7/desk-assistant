// The system prompt, plus (when moods are on) the instruction that makes her tag the mood of what she
// says. The tags are read and removed by renderer/mood/tags.js; keep this list equal to its MOODS.

const MOOD_NAMES = ['neutral', 'happy', 'smug', 'annoyed', 'flustered', 'surprised', 'thinking', 'sad', 'curious'];

function moodInstruction() {
  return 'Your face and body are animated from mood tags. Begin every reply with exactly one of these tags: ' +
    MOOD_NAMES.map((n) => '[' + n + ']').join(' ') + '. ' +
    'If the mood changes partway through, put another tag right before the sentence where it changes ' +
    '(for example: [surprised] Wait, really? [smug] Well, obviously I knew that.). ' +
    'The user never sees the tags, so never mention them. Anything else (code, links, lists) you write as usual.';
}

// memoryText (see memory/prompt.js) goes last, so the parts that never change stay in front.
function buildSystemText(base, cfg, moodsOn, memoryText = '') {
  let text = base +
    `\n\n(For reference only: you are running on the model "${cfg.model}" via ${cfg.label}. Mention this only if asked.)`;
  if (moodsOn) text += '\n\n' + moodInstruction();
  return memoryText ? text + '\n\n' + memoryText : text;
}

module.exports = { MOOD_NAMES, moodInstruction, buildSystemText };
