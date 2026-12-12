// The tools part of her system prompt (only tools not set to Never), the hidden time stamp put in front of
// each user message, and the text that carries lookup results into the second request. The section only
// changes when the tool settings or the weather city change; the pending timers, which change often, are
// a separate text (pendingSection), so the section can stay cached.

const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const pad = (n) => String(n).padStart(2, '0');
const dateTime = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };

function timeStamp(d = new Date()) {
  return `[${DAY[d.getDay()]} ${pad(d.getHours())}:${pad(d.getMinutes())}]`;
}

const isOn = (modes, id) => !!(modes && modes[id] && modes[id] !== 'never');

function toolsSection({ modes, city = '' }) {
  const on = (id) => isOn(modes, id);
  const actions = [], lookups = [];
  if (on('timers')) {
    actions.push('[timer: 10m | label] starts a timer (90s, 10m, 1h30m); [remind: YYYY-MM-DD HH:MM | what] or [remind: HH:MM | what] sets a reminder; [cancel: r3] cancels one.');
  }
  if (on('openSite')) actions.push('[open site: https://...] opens a website.');
  if (on('openApp')) actions.push('[open app: name] opens an app from the Start menu.');
  if (on('openFile')) actions.push('[open file: full path] opens a file or folder (Documents\\notes.txt, Desktop\\..., Downloads\\... work too).');
  if (on('clipboardSet')) actions.push('[copy: text] puts text on the clipboard.');
  if (on('screen')) lookups.push('[look: screen] shows you the user\'s screen.');
  if (on('clipboardRead')) lookups.push('[clipboard] shows you the text on the clipboard.');
  if (on('weather')) {
    lookups.push(city
      ? `[weather] gives the weather for ${city}; [weather: city] for another place.`
      : '[weather: city] gives the weather for a place (no home city is set; if the user asks about "the weather", ask them to set one in Settings > Tools or to name a city).');
  }
  if (!actions.length && !lookups.length) return '';

  const out = ['Tools. You can do things on the user\'s PC with tags. The user never sees the tags, so never mention them.'];
  if (actions.length) out.push('Actions (anywhere in your reply; they run after you finish):\n' + actions.map((a) => '- ' + a).join('\n'));
  if (lookups.length) out.push('Lookups (reply with only the tag or tags and nothing else; you will then be shown the result):\n' + lookups.map((a) => '- ' + a).join('\n'));
  out.push('Use an action only when the user asks for it or clearly wants it, and say in a few words what you are doing. ' +
    'Never write a tag as an example or when explaining. If the user declines something, accept it. ' +
    'Each user message starts with the local time, like [Thu 14:32]; never write that yourself.');
  return out.join('\n');
}

function pendingSection({ modes, pending = [] }) {
  if (!isOn(modes, 'timers')) return '';
  return 'Pending timers and reminders: ' + (pending.length
    ? '\n' + pending.map((p) => `- ${p.id}: ${dateTime(p.due)}, ${p.label || (p.kind === 'timer' ? 'timer' : 'reminder')}`).join('\n')
    : 'none.');
}

function lookupSection(texts) {
  if (!texts || !texts.length) return '';
  return 'Lookup results:\n' + texts.join('\n\n') + '\nAnswer from this. Do not write lookup tags again.';
}

module.exports = { toolsSection, pendingSection, timeStamp, lookupSection, dateTime };
