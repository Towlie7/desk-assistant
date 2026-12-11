// Memory tags in her replies (see memory/prompt.js for the instruction that asks for them):
//   [remember: TEXT]        save a new fact
//   [remember f12: TEXT]    replace fact f12
//   [forget f12]            remove fact f12
//   [recall: WORDS]         look in past conversations (optionally "| YYYY-MM-DD..YYYY-MM-DD"); only
//                           counts at the very start of a reply, before any visible text
// They are removed in the main process (tools/tags.js), so the page only ever sees mood tags.

const MEMORY_TAGS = ['remember', 'forget', 'recall'];

const TAG = /\[\s*(?:remember(?:\s+(f\d+))?\s*:\s*([^\]]*?)\s*|forget\s+(f\d+)\s*|recall\s*:\s*([^\]]*?)\s*)\]/gi;
const MAX_HOLD = 1500;  // an unclosed "[remember: ..." longer than this is just text
const MAX_FACT = 300;   // a saved fact is cut to this many characters (the same limit as in Settings)

// She forgets only when the user asked her to, so a [forget f3] written while explaining something
// is never acted on.
const ASKED_TO_FORGET = /\b(forget|remove|delete|erase|wipe|unremember|stop remembering)\b|\bdon'?t remember\b|\bdo not remember\b/i;
function allowedOps(ops, userText) {
  const asked = ASKED_TO_FORGET.test(String(userText || ''));
  return (ops || []).filter((op) => op.type !== 'forget' || asked);
}

// Is there visible text in s, ignoring whole [bracketed] parts (with the markdown or colon a model may
// put around a mood tag, like *[thinking]* or [thinking]:) and a trailing unclosed "[..."?
function hasVisible(s) {
  return /\S/.test(s.replace(/[*_]*\[[^\][]*\][*_]*:?/g, '').replace(/[*_]*\[[^\]]*$/, ''));
}

function parseRecall(body) {
  const [query, range] = body.split('|').map((p) => p.trim());
  const out = { query };
  const m = range && /^(\d{4}-\d{2}-\d{2})?\s*\.\.\s*(\d{4}-\d{2}-\d{2})?$/.exec(range);
  if (m) {
    if (m[1]) out.from = m[1];
    if (m[2]) out.to = m[2];
  }
  return out;
}

function parseMemoryTags(text) {
  text = String(text);
  const ops = [];
  let recall = null, m;
  TAG.lastIndex = 0;
  while ((m = TAG.exec(text))) {
    if (m[2] !== undefined) {
      const t = m[2].slice(0, MAX_FACT).trim();
      if (t) ops.push(m[1] ? { type: 'replace', id: m[1].toLowerCase(), text: t } : { type: 'add', text: t });
    } else if (m[3]) {
      ops.push({ type: 'forget', id: m[3].toLowerCase() });
    } else if (m[4] !== undefined && !recall && m[4] && !hasVisible(text.slice(0, m.index))) {
      recall = parseRecall(m[4]);
    }
  }
  return { text: text.replace(TAG, ''), ops, recall };
}

// Could s (starting with "[") still grow into a memory tag?
function couldBeMemoryTag(s) {
  if (s.length > MAX_HOLD) return false;
  const inner = s.slice(1).replace(/^\s+/, '').toLowerCase();
  return MEMORY_TAGS.some((name) => {
    if (name.startsWith(inner)) return true;
    if (!inner.startsWith(name)) return false;
    const rest = inner.slice(name.length);
    if (name === 'remember') return /^(\s+f?\d*)?\s*(:[^\]]*)?$/.test(rest);
    if (name === 'forget') return /^(\s+f?\d*)?\s*$/.test(rest);
    return /^\s*(:[^\]]*)?$/.test(rest);
  });
}

// The stripper that removes these tags from a streamed reply is in tools/tags.js (createHiddenTagStripper),
// which removes memory and tool tags together.

module.exports = { MEMORY_TAGS, MAX_FACT, TAG, hasVisible, couldBeMemoryTag, parseMemoryTags, allowedOps };
