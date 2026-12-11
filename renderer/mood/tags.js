// Mood tags in her replies: the AI starts each reply with a tag like [smug], and puts another one in
// front of a sentence whose mood changes. Tags pick her face and body for that part of the reply and
// are never shown or spoken. Only the names below count; any other bracketed text is left alone.
// The same list lives in mood/prompt.js for the main process (a test keeps the two equal).

export const MOODS = ['neutral', 'happy', 'smug', 'annoyed', 'flustered', 'surprised', 'thinking', 'sad', 'curious'];

// Mood words models reach for instead of the list: read as the nearest of her moods, so they are never
// shown or read aloud. Only whole bracketed words count, so [1] or [citation needed] stay text.
export const MOOD_ALIASES = {
  angry: 'annoyed', irritated: 'annoyed', frustrated: 'annoyed', excited: 'happy', joyful: 'happy', cheerful: 'happy',
  amused: 'happy', playful: 'smug', teasing: 'smug', confident: 'smug', embarrassed: 'flustered', shy: 'flustered',
  nervous: 'flustered', shocked: 'surprised', confused: 'thinking', pensive: 'thinking', thoughtful: 'thinking',
  worried: 'sad', apologetic: 'sad', interested: 'curious', calm: 'neutral'
};
const NAMES = [...MOODS, ...Object.keys(MOOD_ALIASES)];
const moodOf = (word) => { const w = word.toLowerCase(); return MOOD_ALIASES[w] || w; };

// A tag, plus markdown emphasis a model may wrap it in, a colon after it, and one following space.
const TAG = new RegExp(`[*_]*\\[\\s*(${NAMES.join('|')})\\s*\\][*_]*:?[ \\t]?`, 'gi');

export function stripTags(text) {
  return String(text).replace(TAG, '');
}

// Splits a reply at its tags: [{ mood, text }]. Text before the first tag has mood null.
export function parseReply(text) {
  const sections = [];
  let mood = null, last = 0, tagged = false, m;
  const add = (end) => {
    const t = text.slice(last, end).trim();
    if (t) sections.push({ mood, text: t });
  };
  TAG.lastIndex = 0;
  while ((m = TAG.exec(text))) {
    add(m.index);
    tagged = true;
    mood = moodOf(m[1]);
    last = TAG.lastIndex;
  }
  add(text.length);
  return { sections, tagged };
}

// Could `s` (starting with "[") still grow into a tag?
const MAX_HOLD = 14;
function couldBeTag(s) {
  if (s.length > MAX_HOLD) return false;
  const inner = s.slice(1).replace(/^\s+/, '').toLowerCase();
  return NAMES.some((n) => {
    if (n.startsWith(inner)) return true;                     // "[sm" / "[smug"
    const rest = inner.slice(n.length);
    return inner.startsWith(n) && /^\s*$/.test(rest);         // "[smug " (the "]" is still to come)
  });
}

// Strips tags from a streamed reply, one piece at a time. A piece may end in the middle of a tag
// ("[sm" + "ug]"), so a trailing "[..." is held back until it is clearly a tag or clearly not one.
// Returns the text to show now and the moods that start in it, at their offset in the visible text.
export function createTagStripper() {
  let held = '', shown = 0, skipSpace = false;
  const one = new RegExp(`^\\[\\s*(${NAMES.join('|')})\\s*\\]`, 'i');

  function push(delta) {
    let s = held + String(delta);
    held = '';
    let text = '';
    const moods = [];
    while (s.length) {
      if (skipSpace) { if (s[0] === ' ') s = s.slice(1); skipSpace = false; continue; }
      const i = s.indexOf('[');
      if (i < 0) { text += s; break; }
      text += s.slice(0, i);
      s = s.slice(i);
      const m = one.exec(s);
      if (m) {
        moods.push({ mood: moodOf(m[1]), at: shown + text.length });
        s = s.slice(m[0].length);
        skipSpace = true;
        continue;
      }
      const close = s.indexOf(']');
      const candidate = close < 0 ? s : s.slice(0, close + 1);
      if (close < 0 && couldBeTag(candidate)) { held = s; break; }
      text += '[';                                             // not a tag: show it
      s = s.slice(1);
    }
    shown += text.length;
    return { text, moods };
  }

  function end() {
    const text = held;
    held = '';
    shown += text.length;
    return { text };
  }

  return { push, end };
}
