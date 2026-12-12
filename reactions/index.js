// Makes her act on her own: asks the rules (engine.js) whether something is due, checks that you are not busy
// (busy.js), finds a line (lines.js, or the AI through prompt.js) and has the page show it. Everything from
// outside comes in as a function, so tests run without Electron. A line nobody asked for never shows an error:
// when the AI does not answer, a built-in line takes its place.

const { parseOwnLines, poolFor } = require('./lines');
const { reactionRequest, cleanLine } = require('./prompt');

const BUILT_IN_SHARE = 1 / 3;      // of the lines, also when an AI is on
const LIMIT_REST = 3600000;        // no AI requests for this long after "limit reached"
const SAVE_EVERY = 60000;
const KEEP_LINES = 3;              // of her own lines, for your next message

function createReactions({ engine, picker, busyCheck, ask, getSettings, getFacts, getInput, show, save,
  getMode = () => ({ manner: '', set: 'kurisu' }),   // her manner for the AI, and whose built-in lines she uses
  now = Date.now, random = Math.random, log = console.log, aiTimeout = 15000 }) {
  let running = false, blocked = false, lastChatAt = 0, talks = 0;   // talks: bumps when you talk to her or change the level
  let aiRestUntil = 0, canCheck = null, savedAt = -Infinity, nextId = 1;
  let switches = 0;                // bumps when her level or mode changes: a line written before that is not hers any more
  let forgets = 0;                 // bumps when she has to forget something
  let ready = null;                // { event, line }: a line that is waiting for its moment
  let said = [];                   // her own lines since your last message: { at, text }

  function store() {
    savedAt = now();
    try { save({ ...engine.snapshot(), recent: picker.recent }); } catch (err) { log('[reactions] could not save:', err.message); }
  }
  // The user's own lines stay on this PC, so they are not kept for the chat.
  function remember(line) { if (!line.own) said = said.concat({ at: now(), text: line.text }).slice(-KEEP_LINES); }

  async function askAI(event) {
    const s = getSettings();
    const request = reactionRequest({
      event, persona: s.systemPrompt, manner: getMode().manner, moods: s.moods !== false, now: new Date(now()),
      facts: s.reactionFacts !== false ? getFacts() : '', recent: picker.shareable
    });
    const before = forgets;
    let timer;
    const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('No answer in time.')), aiTimeout); });
    try {
      const line = cleanLine(await Promise.race([ask(request), late]));
      if (!line) throw new Error('The answer was not a usable line.');
      if (forgets !== before) throw new Error('She was told to forget something meanwhile.');
      picker.noteAI(line.text);
      return { ...line, own: false };
    } finally { clearTimeout(timer); }
  }

  async function findLine(event, { insist = false } = {}) {
    const s = getSettings();
    let note = '';
    const useAI = s.reactionSource !== 'builtin' && (insist || (now() >= aiRestUntil && random() >= BUILT_IN_SHARE));
    if (useAI) {
      try { return { line: await askAI(event), from: 'ai', note, asked: true }; } catch (err) {
        if (err.status === 429) aiRestUntil = now() + LIMIT_REST;
        note = err.message;
        log('[reactions] built-in line instead of the AI:', note);
      }
    }
    return { line: picker.pick(poolFor(event), parseOwnLines(s.reactionLines), { workMs: event.workMs, set: getMode().set }), from: 'builtin', note, asked: useAI };
  }

  async function isBusy() {
    const r = await busyCheck();
    canCheck = r.known;
    return r.busy;
  }

  async function speakUp(event) {
    const before = talks;
    const interrupted = () => blocked || talks !== before;
    if (await isBusy()) { engine.postpone(); return; }
    if (interrupted()) { engine.postpone(); return; }
    if (!ready || ready.event !== event) {
      const mode = switches;
      const found = await findLine(event);
      if (switches !== mode) { engine.postpone(); return; }
      ready = { event, line: found.line };
      if (interrupted()) { engine.postpone(); return; }
      if (found.asked && (await isBusy() || interrupted())) { engine.postpone(); return; }   // that took a moment: look again
    }
    const { line } = ready;
    if (!await show({ id: nextId++, text: line.text, mood: line.mood })) { engine.postpone(); return; }
    ready = null;
    engine.spoke(event);
    remember(line);
    store();
  }

  return {
    async tick() {
      if (running) return;
      const event = engine.tick({ ...getInput(), blocked, lastChatAt });
      if (now() - savedAt >= SAVE_EVERY) store();
      if (!event) return;
      running = true;
      try { await speakUp(event); } catch (err) { log('[reactions]', err.message); engine.postpone(); } finally { running = false; }
    },
    touch(kind, opening) {
      const r = engine.touch(kind, { opening: opening === true });
      if (!r.line) return { react: r.react, poked: false, line: null };
      const line = picker.pick(r.line, parseOwnLines(getSettings().reactionLines), { set: getMode().set });
      remember(line);
      return { react: r.react, poked: r.line === 'poked', line: { text: line.text, mood: line.mood } };
    },
    // The button in Settings: no limits, and it says why the AI was not used.
    async sayNow() {
      if (running) return { from: null, note: 'She is about to say something already.' };
      running = true;
      try {
        const { line, from, note } = await findLine({ kind: 'chat', long: false, awayMs: 0, workMs: 0 }, { insist: true });
        if (!await show({ id: nextId++, text: line.text, mood: line.mood })) return { from: null, note: 'She is in the middle of something. Try again in a moment.' };
        remember(line);
        return { from, note };
      } finally { running = false; }
    },
    setLevel(name) { talks++; switches++; ready = null; engine.setLevel(name); },
    setPageBlocked(b) { blocked = !!b; },
    chatted() { lastChatAt = now(); talks++; },
    takeOwnLines() { const lines = said; said = []; return lines; },
    giveBack(lines) { said = lines.concat(said).slice(-KEEP_LINES); },
    clearOwnLines() { said = []; },
    // Her memory was cut back: no line that may mention the old facts is kept, shown or sent along.
    forget() { forgets++; ready = null; said = []; picker.forgetAI(); store(); },
    status: () => ({ canCheck }),
    store
  };
}

module.exports = { createReactions };
