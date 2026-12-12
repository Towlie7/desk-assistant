// Tool tags in her replies (see tools/prompt.js for the instruction that asks for them).
// Actions, anywhere in a reply; they run after the reply has finished, at most 3 per reply:
//   [timer: 10m | tea]   [remind: 2026-12-12 09:00 | call mom]   [cancel: r3]
//   [open site: URL]     [open app: NAME]     [open file: PATH]    [copy: TEXT]
// Lookups, only at the very start of a reply, before any visible text (like [recall:]):
//   [look: screen]   [clipboard]   [weather]   [weather: CITY]
// Switching her mode, anywhere in a reply (modes/prompt.js asks for it):   [mode: Gentle]
// Also removed: a time stamp like [Thu 14:32] she might copy from the user's messages.
// Memory and tool tags are removed in the main process by one stripper, so the page only ever sees mood tags.

const { TAG: MEMORY_TAG, hasVisible, couldBeMemoryTag, parseMemoryTags } = require('../memory/tags');

const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const TOOL_TAG = new RegExp('\\[\\s*(?:' +
  '(timer|remind|cancel|copy)\\s*:\\s*([^\\]]*?)' +            // 1, 2
  '|open\\s+([a-z]+)\\s*:\\s*([^\\]]*?)' +                      // 3, 4
  '|look\\s*:\\s*(screen)' +                                     // 5
  '|(clipboard)' +                                               // 6
  '|(weather)(?:\\s*:\\s*([^\\]]*?))?' +                         // 7, 8
  '|((?:' + DAYS.join('|') + ')\\s+\\d{1,2}:\\d{2})' +           // 9
  '|mode\\s*:\\s*([^\\]]*?)' +                                  // 10
  ')\\s*\\]', 'gi');

const MAX_ACTIONS = 3;
const MAX_HOLD = 4200;    // an unclosed "[copy: ..." longer than this is just text
const TOOL_TAG_NAMES = ['timer', 'remind', 'cancel', 'copy', 'open', 'look', 'clipboard', 'weather', 'mode'];
const OPEN_KINDS = { site: 'openSite', app: 'openApp', file: 'openFile' };

function splitBar(body) {
  const i = body.indexOf('|');
  return i < 0 ? [body.trim(), ''] : [body.slice(0, i).trim(), body.slice(i + 1).trim()];
}

function parseToolTags(text) {
  text = String(text);
  const actions = [], lookups = [];
  let mode = null, m;
  TOOL_TAG.lastIndex = 0;
  while ((m = TOOL_TAG.exec(text))) {
    const early = !hasVisible(text.slice(0, m.index));
    if (m[1]) {
      const name = m[1].toLowerCase(), body = m[2] || '';
      if (name === 'timer') { const [duration, label] = splitBar(body); actions.push({ tool: 'timers', type: 'timer', duration, label }); }
      else if (name === 'remind') { const [when, label] = splitBar(body); actions.push({ tool: 'timers', type: 'remind', when, label }); }
      else if (name === 'cancel') actions.push({ tool: 'timers', type: 'cancel', id: body.trim().toLowerCase() });
      else if (body) actions.push({ tool: 'clipboardSet', type: 'copy', text: body });
    } else if (m[3]) {
      const kind = m[3].toLowerCase();
      if (OPEN_KINDS[kind] && m[4].trim()) actions.push({ tool: OPEN_KINDS[kind], type: kind, target: m[4].trim() });
    } else if (m[5]) {
      if (early) lookups.push({ tool: 'screen' });
    } else if (m[6]) {
      if (early) lookups.push({ tool: 'clipboardRead' });
    } else if (m[7]) {
      if (early) lookups.push(m[8] && m[8].trim() ? { tool: 'weather', city: m[8].trim() } : { tool: 'weather' });
    } else if (m[10]) {
      mode = m[10].trim() || mode;
    }
  }
  return {
    text: text.replace(TOOL_TAG, ''),
    actions: actions.slice(0, MAX_ACTIONS),
    lookups,
    mode,
    dropped: Math.max(0, actions.length - MAX_ACTIONS)
  };
}

// Could s (starting with "[", no "]" yet) still grow into a tool tag or a time stamp?
function couldBeToolTag(s) {
  if (s.length > MAX_HOLD) return false;
  const inner = s.slice(1).replace(/^\s+/, '').toLowerCase();
  if (DAYS.some((d) => d.startsWith(inner))) return true;
  if (/^(mon|tue|wed|thu|fri|sat|sun)\s+\d{0,2}(:\d{0,2})?$/.test(inner)) return true;
  return TOOL_TAG_NAMES.some((name) => {
    if (name.startsWith(inner)) return true;
    if (!inner.startsWith(name)) return false;
    const rest = inner.slice(name.length);
    if (name === 'open') return /^(\s+[a-z]*)?\s*(:[\s\S]*)?$/.test(rest) && (rest === '' || /^\s/.test(rest));
    if (name === 'clipboard') return /^\s*$/.test(rest);
    if (name === 'look') return /^\s*(:\s*[a-z]*)?$/.test(rest);
    return /^\s*(:[\s\S]*)?$/.test(rest);
  });
}

const stripHidden = (s) => s.replace(MEMORY_TAG, '').replace(TOOL_TAG, '');

// Does the start of a reply (before visible text) ask for a lookup or a recall?
function opensWithLookup(s) {
  return !!(parseMemoryTags(s).recall || parseToolTags(s).lookups.length);
}

// Removes memory and tool tags from a streamed reply. Nothing is released until the reply has visible text,
// so an opening [recall: ...] or lookup never reaches the page (with lookups on, such a reply stays silent:
// the answer comes in the next request). A trailing "[..." that could still become a hidden tag is held
// until it is clearly one or clearly not. In the second request, lookups: false, so a repeated lookup tag
// is just removed.
function createHiddenTagStripper({ lookups = true } = {}) {
  let buf = '', started = false, silent = false;

  function push(delta) {
    if (silent) return '';
    buf += String(delta);
    if (!started && lookups && opensWithLookup(buf)) {
      silent = true;
      buf = '';
      return '';
    }
    buf = stripHidden(buf);
    if (!started) {
      if (!hasVisible(buf)) return '';
      started = true;
    }
    let cut = buf.length;
    for (let i = buf.indexOf('['); i >= 0; i = buf.indexOf('[', i + 1)) {
      if (buf.indexOf(']', i) < 0) {
        const tail = buf.slice(i);
        if (couldBeMemoryTag(tail) || couldBeToolTag(tail)) { cut = i; break; }
      }
    }
    const out = buf.slice(0, cut);
    buf = buf.slice(cut);
    return out;
  }

  function end() {
    if (silent) return '';
    const out = stripHidden(buf);
    buf = '';
    return out;
  }

  return { push, end };
}

module.exports = { TOOL_TAG_NAMES, MAX_ACTIONS, parseToolTags, createHiddenTagStripper, couldBeToolTag };
