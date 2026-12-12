// When she may act on her own: greetings, long work, the time of day, small talk, clicks and drags, with the
// limits that keep her from being annoying. Only rules here: no timers and no Electron, so tests can turn the
// clock. reactions/index.js asks it every couple of seconds and makes what comes out happen.

const MIN = 60000, HOUR = 60 * MIN;

// max lines a day, the shortest gap between two, and how long after her last line small talk may come (a
// random moment in that range; null = never).
const LEVELS = {
  off: { max: 0, gap: 0, chat: null, kinds: [] },
  quiet: { max: 3, gap: 2 * HOUR, chat: null, kinds: ['back', 'work'] },
  normal: { max: 8, gap: 45 * MIN, chat: [60 * MIN, 150 * MIN], kinds: ['back', 'work', 'morning', 'midday', 'night', 'chat'] },
  chatty: { max: 20, gap: 15 * MIN, chat: [25 * MIN, 60 * MIN], kinds: ['back', 'work', 'morning', 'midday', 'night', 'chat'] }
};
const LEVEL_NAMES = Object.keys(LEVELS);

const AWAY = 15 * MIN, LONG_AWAY = 3 * HOUR;     // no input for this long = you were away
const BREAK = 5 * MIN, WORK = 2 * HOUR;          // a break this long restarts the work clock
const PAUSE_S = 3, GONE_S = 300;                 // she speaks in a pause, and never to an empty chair
const PATIENCE = 10 * MIN, RETRY = MIN;          // how long a line waits for its moment; busy: ask again after
const CHAT_QUIET = 10 * MIN;                     // no small talk this soon after a real conversation
const DAYTIMES = [['morning', 5, 11], ['midday', 12, 14], ['night', 0, 5]];
const SMALL = ['morning', 'midday', 'night', 'chat'];
const TOUCH = { react: 20000, line: 2 * MIN, chance: 0.2, pokes: 4, within: 6000, drag: 10 * MIN };

const pad = (n) => String(n).padStart(2, '0');
const dayOf = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const num = (v) => (Number.isFinite(v) && v > 0 ? v : 0);

function createEngine({ now = Date.now, random = Math.random, saved = {}, level = 'normal' } = {}) {
  let rules = LEVELS[level] || LEVELS.normal;
  let day = typeof saved.day === 'string' ? saved.day : '';
  let count = num(saved.count);
  let lastLineAt = num(saved.lastLineAt);
  let lastInput = num(saved.lastSeen);
  const done = saved.done && typeof saved.done === 'object' ? { ...saved.done } : {};   // time-of-day kind -> the day it was last used
  let activeSince = 0, lastWorkAt = 0;
  let chatFrom = 0, chatDraw = random();
  let pending = null;                              // { event, since, notBefore }: waiting for its moment
  const touched = { react: -Infinity, line: -Infinity, drag: -Infinity, clicks: [] };

  const allowed = (kind) => rules.kinds.includes(kind);

  function today(t) {
    const d = dayOf(t);
    if (d !== day) { day = d; count = 0; }
  }

  // Follows your input: returns how long you were away if you have just come back, else 0.
  function follow(t, idle) {
    const input = t - idle * 1000;
    if (lastInput > t) {                           // the clock was set back
      lastInput = input;
      lastLineAt = Math.min(lastLineAt, t);
      activeSince = lastWorkAt = chatFrom = input;
      pending = null;
    }
    const gone = lastInput ? input - lastInput : 0;
    if (!activeSince || gone >= BREAK) activeSince = lastWorkAt = chatFrom = input;
    lastInput = Math.max(lastInput, input);
    return gone >= AWAY ? gone : 0;
  }

  // What is due right now, most important first.
  function due(t, awayMs, smallTalk) {
    if (count >= rules.max || (lastLineAt && t - lastLineAt < rules.gap)) return null;
    const hour = new Date(t).getHours();
    const daytime = DAYTIMES.find(([kind, from, to]) => hour >= from && hour < to && allowed(kind) && done[kind] !== dayOf(t));
    const event = (kind, more) => ({ kind, long: false, awayMs: 0, workMs: 0, ...more });
    if (awayMs) {
      const long = awayMs >= LONG_AWAY;
      return event(daytime && daytime[0] === 'morning' ? 'morning' : 'back', { long, awayMs });
    }
    if (lastInput - lastWorkAt >= WORK) return event('work', { workMs: lastInput - activeSince });
    if (!smallTalk) return null;
    if (daytime) return event(daytime[0]);
    if (rules.chat) {
      const wait = rules.chat[0] + chatDraw * (rules.chat[1] - rules.chat[0]);
      if (t - Math.max(chatFrom, lastLineAt) >= wait) return event('chat');
    }
    return null;
  }

  function newChatWait(t) { chatFrom = Math.max(chatFrom, t); chatDraw = random(); }

  // idle: seconds since your last input. blocked: she is in a conversation right now. lastChatAt: your last message.
  function tick({ idle, locked = false, blocked = false, lastChatAt = 0 }) {
    const t = now();
    today(t);
    if (locked) return null;
    const awayMs = follow(t, idle);
    if (!rules.max) return null;
    const smallTalk = t - lastChatAt >= CHAT_QUIET;

    if (pending) {
      const { event, since } = pending;
      const greeted = event.awayMs && lastChatAt > since;        // you already talked to her: too late for "welcome back"
      if (t - since >= PATIENCE || greeted || (!smallTalk && SMALL.includes(event.kind) && !event.awayMs)) drop();
    }
    if (!pending || awayMs) {
      const event = due(t, awayMs, smallTalk);
      if (event) {
        pending = { event, since: t, notBefore: t };
        if (event.kind === 'work') lastWorkAt = lastInput;      // said or not, the next one is two hours on
        if (SMALL.includes(event.kind) && event.kind !== 'chat') done[event.kind] = dayOf(t);
      }
    }
    if (!pending || blocked || t < pending.notBefore || idle < PAUSE_S || idle >= GONE_S) return null;
    return pending.event;
  }

  function spoke() {
    const t = now();
    today(t);
    count++;
    lastLineAt = t;
    pending = null;
    newChatWait(t);
  }
  function postpone() { if (pending) pending.notBefore = now() + RETRY; }
  function drop() { pending = null; newChatWait(now()); }

  // Clicks and drags: never counted. opening: the click opens the chat (one that closes it gets no line).
  function touch(kind, { opening = false } = {}) {
    if (!rules.max) return { react: false, line: null };
    const t = now();
    for (const k of ['react', 'line', 'drag']) if (touched[k] > t) touched[k] = -Infinity;   // the clock was set back
    if (kind === 'drag') {
      const line = t - touched.drag >= TOUCH.drag;
      if (line) touched.drag = t;
      return { react: true, line: line ? 'drag' : null };
    }
    const mayTalk = t - touched.line >= TOUCH.line;
    touched.clicks = touched.clicks.filter((c) => c <= t && t - c <= TOUCH.within).concat(t);
    if (touched.clicks.length >= TOUCH.pokes && mayTalk) {
      touched.clicks = [];
      touched.react = touched.line = t;
      return { react: true, line: 'poked' };
    }
    if (t - touched.react < TOUCH.react) return { react: false, line: null };
    touched.react = t;
    const line = opening && mayTalk && random() < TOUCH.chance;
    if (line) touched.line = t;
    return { react: true, line: line ? 'click' : null };
  }

  return {
    tick, spoke, postpone, drop, touch,
    setLevel(name) {
      const next = LEVELS[name] || LEVELS.normal;
      if (next !== rules) { rules = next; pending = null; }
    },
    snapshot: () => ({ day, count, lastLineAt, lastSeen: lastInput, done: { ...done } })
  };
}

module.exports = { LEVELS, LEVEL_NAMES, createEngine };
