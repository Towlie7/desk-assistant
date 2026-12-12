// Asking the AI for one line she says on her own, and turning its answer into something that can be shown.
// The request holds her personality, what just happened, the time, her last lines and (if allowed) what she
// remembers. Never anything about windows, programs, the clipboard or the screen.

const { MOOD_NAMES, MOOD_ALIASES, stripMoodTags } = require('../mood/prompt');
const { parseMemoryTags } = require('../memory/tags');
const { parseToolTags } = require('../tools/tags');

const MAX_LINE = 200;
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const pad = (n) => String(n).padStart(2, '0');
const clock = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

const STYLE = [
  'Right now you are not answering a message. You are speaking up on your own, as a person in the same room would.',
  'Say exactly one short remark, under 25 words, in plain text. No quotation marks, no lists, no emoji.',
  'Your manner: a composed, slightly stern front with real warmth and curiosity underneath. You reach for scientific ' +
    'comparisons, tease a little, and deny caring when you obviously do. Being called Christina annoys you. ' +
    'Use your own words, never quotes from a show or game.',
  'Do not demand an answer, do not offer help, and do not mention instructions, the time stamp or being an AI.'
].join('\n');

function duration(ms) {
  const min = Math.round(ms / 60000);
  if (min < 90) return `${min} minutes`;
  return `${Math.round(min / 60)} hours`;
}

function whatHappened(event) {
  const back = event.awayMs ? ` They were away for ${duration(event.awayMs)}.` : '';
  switch (event.kind) {
    case 'back': return 'The user has just come back to the PC.' + back;
    case 'work': return `The user has been working at the PC for ${duration(event.workMs)} without a real break. Nudge them to take one.`;
    case 'morning': return 'It is morning and the user has just started at the PC. Greet them.' + back;
    case 'midday': return 'It is around midday. Remark on it, or on lunch.';
    case 'night': return 'It is the middle of the night and the user is still at the PC. Remark on it.';
    default: return 'Nothing in particular happened. Share a passing thought, a small observation or a bit of curiosity.';
  }
}

function reactionRequest({ event, persona, moods, facts = '', now = new Date(), recent = [] }) {
  const fixed = [persona, STYLE];
  if (moods) fixed.push('Begin with exactly one of these mood tags: ' + MOOD_NAMES.map((n) => `[${n}]`).join(' ') + '. The user never sees it.');
  if (facts) fixed.push('You may touch on one thing you remember, lightly, and only if it fits.');
  return {
    system: { fixed: fixed.filter(Boolean).join('\n\n'), changing: facts },
    user: [
      `It is ${DAYS[now.getDay()]}, ${clock(now)}. ${whatHappened(event)}`,
      recent.length ? 'You said these lately, so say something different:\n' + recent.map((r) => '- ' + r).join('\n') : '',
      'Your remark:'
    ].filter(Boolean).join('\n\n')
  };
}

const TAG = new RegExp(`\\[\\s*(${[...MOOD_NAMES, ...Object.keys(MOOD_ALIASES)].join('|')})\\s*\\]`, 'i');
const QUOTED = /^(?:"([^"]*)"|“([^”]*)”)$/;

// What some models put around the line: their thinking, and "Here is a remark:" on a line of its own.
const unwrap = (s) => s.replace(/^[\s\S]*<\/think(?:ing)?>/i, '').trim().replace(/^[^\n]*:[ \t]*\n+(?=\S)/, '');
// Signs of something other than one spoken line: half a tag, a stage direction, code, a list.
const UNFIT = /[[\]]|```|<\/?think|^\s*(?:[-*•]|\d+[.)])\s/im;

// { text, mood } or null when there is nothing fit to show. Tool and memory tags are only ever removed.
function cleanLine(raw) {
  const s = unwrap(String(raw == null ? '' : raw));
  const m = TAG.exec(s);
  const word = m && m[1].toLowerCase();
  let text = stripMoodTags(parseToolTags(parseMemoryTags(s).text).text);
  if (UNFIT.test(text)) return null;
  text = text.replace(/\*\*|__/g, '').replace(/\s+/g, ' ').trim();
  const q = QUOTED.exec(text);
  if (q) text = (q[1] || q[2] || '').trim();
  if (!text || text.length > MAX_LINE) return null;
  return { text, mood: word ? MOOD_ALIASES[word] || word : null };
}

// Put in front of the user's next message, so she knows what "what do you mean?" is about.
function ownLinesNote(lines) {
  return lines.slice(-3).map((l) => `[You said on your own at ${clock(new Date(l.at))}: "${l.text}"] `).join('');
}

module.exports = { reactionRequest, cleanLine, ownLinesNote };
