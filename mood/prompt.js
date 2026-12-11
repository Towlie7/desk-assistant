// The system prompt, plus (when moods are on) the instruction that makes her tag the mood of what she
// says. The tags are read and removed by renderer/mood/tags.js; keep this list equal to its MOODS.

const MOOD_NAMES = ['neutral', 'happy', 'smug', 'annoyed', 'flustered', 'surprised', 'thinking', 'sad', 'curious'];

// Mood words models reach for instead of the list. Keep equal to MOOD_ALIASES in renderer/mood/tags.js.
const MOOD_ALIASES = {
  angry: 'annoyed', irritated: 'annoyed', frustrated: 'annoyed', excited: 'happy', joyful: 'happy', cheerful: 'happy',
  amused: 'happy', playful: 'smug', teasing: 'smug', confident: 'smug', embarrassed: 'flustered', shy: 'flustered',
  nervous: 'flustered', shocked: 'surprised', confused: 'thinking', pensive: 'thinking', thoughtful: 'thinking',
  worried: 'sad', apologetic: 'sad', interested: 'curious', calm: 'neutral'
};
const MOOD_TAG = new RegExp(`[*_]*\\[\\s*(${[...MOOD_NAMES, ...Object.keys(MOOD_ALIASES)].join('|')})\\s*\\][*_]*:?[ \\t]?`, 'gi');

// The reply as the user saw it (for the saved conversation): mood tags removed, like the renderer does.
function stripMoodTags(text) {
  return String(text).replace(MOOD_TAG, '').trim();
}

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

module.exports = { MOOD_NAMES, MOOD_ALIASES, stripMoodTags, moodInstruction, buildSystemText };
