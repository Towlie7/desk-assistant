// Her modes: the included ones with the user's changes, and the user's own. Settings hold `mode` (the one in
// use), `modeEdits` (changes to included modes, by id) and `ownModes`. Reading never fails: whatever is in the
// file, every mode that comes out is complete and valid, and Kurisu is always there.

const { BUILT_IN_MODES, CORE_PROMPT, OLD_DEFAULT_PROMPT } = require('./builtin');
const { MOOD_NAMES } = require('../mood/prompt');

const MAX_OWN = 20, MAX_NAME = 30, MAX_MANNER = 2000;
const OWN_ID = /^own-[a-z0-9]{1,20}$/;
const SPEAKS_UP = ['usual', 'off', 'quiet', 'normal', 'chatty'];
const GESTURES = ['calm', 'normal', 'lively'];
const FIELDS = ['name', 'manner', 'speaksUp', 'gestures', 'leans', 'rare', 'voice'];
const MOODS = MOOD_NAMES.filter((m) => m !== 'neutral');

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const builtIn = (id) => BUILT_IN_MODES.find((m) => m.id === id);
const sorted = (v) => (Array.isArray(v) ? [...v].sort() : v);
const same = (a, b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));   // moods in another order are the same moods

// The name as it is kept, or null when it cannot be one (her tags and the menu need it on one line, without brackets).
function cleanName(name) {
  const s = typeof name === 'string' ? name.trim() : '';
  return s && s.length <= MAX_NAME && !/[[\]:|\r\n]/.test(s) ? s : null;
}
function cleanVoice(v) {
  if (!isObject(v) || typeof v.name !== 'string') return null;
  const num = (x, otherwise) => (x !== null && Number.isFinite(Number(x)) ? Math.min(2, Math.max(0.5, Number(x))) : otherwise);
  return { name: v.name.slice(0, 200), pitch: num(v.pitch, 1.1), rate: num(v.rate, 1.05) };
}

// raw on top of base: every field that is missing or wrong comes from base.
function complete(raw, base, id) {
  const moods = (list, otherwise) => [...new Set(Array.isArray(list) ? list : otherwise)].filter((m) => MOODS.includes(m));
  const leans = moods(raw.leans, base.leans);
  return {
    id,
    base: base.base,
    name: cleanName(raw.name) || base.name,
    manner: typeof raw.manner === 'string' ? raw.manner.slice(0, MAX_MANNER) : base.manner,
    speaksUp: SPEAKS_UP.includes(raw.speaksUp) ? raw.speaksUp : base.speaksUp,
    gestures: GESTURES.includes(raw.gestures) ? raw.gestures : base.gestures,
    leans,
    rare: moods(raw.rare, base.rare).filter((m) => !leans.includes(m)),
    voice: cleanVoice(raw.voice === undefined ? base.voice : raw.voice)
  };
}
const ownMode = (raw) => complete(raw, builtIn(raw.base) || BUILT_IN_MODES[0], raw.id);

function allModes(settings) {
  const edits = isObject(settings.modeEdits) ? settings.modeEdits : {};
  const own = [];
  for (const raw of Array.isArray(settings.ownModes) ? settings.ownModes : []) {
    if (own.length >= MAX_OWN) break;
    if (!isObject(raw) || !OWN_ID.test(raw.id) || !cleanName(raw.name) || own.some((m) => m.id === raw.id)) continue;
    own.push(ownMode(raw));
  }
  return [...BUILT_IN_MODES.map((m) => complete(isObject(edits[m.id]) ? edits[m.id] : {}, m, m.id)), ...own];
}

function activeMode(settings) {
  const modes = allModes(settings);
  return modes.find((m) => m.id === settings.mode) || modes[0];
}

// What the Settings page sends (every mode, complete) to what is saved, or { error } for the user.
function splitModes(list) {
  const modeEdits = {}, ownModes = [], names = new Set();
  for (const raw of Array.isArray(list) ? list : []) {
    if (!isObject(raw)) continue;
    const original = builtIn(raw.id);
    if (!original && !OWN_ID.test(raw.id)) continue;
    const name = cleanName(raw.name);
    if (!name) return { error: `A personality needs a name of 1 to ${MAX_NAME} characters, without [ ] : or |.` };
    if (names.has(name.toLowerCase())) return { error: `There are two personalities called "${name}". Give one another name.` };
    names.add(name.toLowerCase());
    if (!original) { ownModes.push(ownMode(raw)); continue; }
    const mode = complete(raw, original, raw.id);
    const changed = FIELDS.filter((k) => !same(mode[k], original[k]));
    if (changed.length) modeEdits[raw.id] = Object.fromEntries(changed.map((k) => [k, mode[k]]));
  }
  if (ownModes.length > MAX_OWN) return { error: `You can have at most ${MAX_OWN} personalities of your own.` };
  return { modeEdits, ownModes };
}

// The mode in use as the rest of the program needs it. voice: null = the usual voice.
function effective(settings) {
  const { id, name, base, speaksUp, voice, gestures, rare } = activeMode(settings);
  const usual = settings.reactionLevel;
  return { id, name, base, level: speaksUp === 'usual' || usual === 'off' ? usual : speaksUp, voice, gestures, rare };
}

// Settings from before there were modes: what to change in them. An edited prompt keeps working as it did, in a
// mode without a manner of its own.
function migrateModes(saved) {
  if (saved.mode !== undefined || saved.ownModes !== undefined || saved.modeEdits !== undefined || typeof saved.systemPrompt !== 'string') return {};
  if (saved.systemPrompt === OLD_DEFAULT_PROMPT) return { systemPrompt: CORE_PROMPT, mode: 'kurisu' };
  return {
    mode: 'own-before',
    ownModes: [{ id: 'own-before', base: 'kurisu', name: 'My prompt', manner: '', speaksUp: 'usual', gestures: 'normal', leans: [], rare: [], voice: null }]
  };
}

module.exports = { allModes, activeMode, splitModes, effective, migrateModes };
