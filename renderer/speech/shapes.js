// Which mouth shape goes with which sound. A cue is { t, end, aa, ih, ou, ee, oh }: from t to end (seconds),
// her mouth aims for that mix of the five VRM vowel shapes. All zero is a closed mouth.

const LEAD = 0.05;   // the model's sounds come about this much earlier than its own timings say (measured)

const shape = (aa = 0, ih = 0, ou = 0, ee = 0, oh = 0) => ({ aa, ih, ou, ee, oh });
const REST = shape();
const AA = shape(0.85), AE = shape(0.6, 0.2, 0, 0.1), UH = shape(0.5, 0.1), IH = shape(0.05, 0.6, 0, 0.1);
const EE = shape(0, 0.15, 0, 0.7), EH = shape(0.2, 0.1, 0, 0.45), OO = shape(0, 0, 0.8), UU = shape(0.05, 0, 0.55, 0, 0.05);
const OH = shape(0.05, 0, 0.05, 0, 0.8), AW = shape(0.25, 0, 0, 0, 0.6), ER = shape(0.15, 0.1, 0.3), SCHWA = shape(0.28, 0.18);

const VOWELS = {
  ɑ: AA, a: AA, ɐ: UH, ɒ: AW, æ: AE, ʌ: UH, ə: SCHWA, ᵊ: SCHWA, ɚ: ER, ɜ: ER, ɛ: EH, e: EH, ɪ: IH, ᵻ: IH, ɨ: IH,
  i: EE, y: EE, u: OO, ʊ: UU, o: OH, ɔ: AW, œ: EH, ø: OH
};
// The model writes diphthongs as single capitals.
const GLIDES = { A: [EH, EE], I: [AA, IH], O: [OH, UU], Q: [OH, UU], W: [AA, UU], Y: [AW, IH] };
const CLOSED = new Set([...'mbp']);
const LIP = new Set([...'fvɸβʋ']);
const ROUND = new Set([...'wɹʃʒʧʤɻʁ']);
const PAUSE = new Set([...'.,!?:;—…$()"“”']);
const MARKS = new Set([...'ˈˌ']);

const scaled = (s, k, round = 0) => shape(s.aa * k, s.ih * k, s.ou * k + round, s.ee * k, s.oh * k);

// The shape of a consonant: a small opening, already heading for the vowel after it.
function consonant(p, next) {
  if (CLOSED.has(p)) return REST;
  if (LIP.has(p)) return scaled(next, 0.12);
  if (ROUND.has(p)) return scaled(next, 0.2, 0.22);
  return scaled(next, 0.35);
}

const vowelOf = (p) => VOWELS[p] || (GLIDES[p] && GLIDES[p][0]);

// phonemes and durations line up one to one; durations can be in any unit, they are scaled to audioSeconds.
export function buildTimeline({ phonemes, durations, audioSeconds, lead = LEAD }) {
  const sum = durations.reduce((a, b) => a + b, 0);
  if (!phonemes.length || !(sum > 0)) return [];
  const k = audioSeconds / sum;
  const cues = [];
  const add = (from, to, s) => cues.push({ t: Math.max(0, from - lead), end: Math.max(0, to - lead), ...s });
  let t = 0, start = null;                 // start: where a stress mark began, for the sound after it
  phonemes.forEach((p, i) => {
    const from = start === null ? t : start;
    t += durations[i] * k;
    if (MARKS.has(p)) { start = from; return; }
    start = null;
    if (p === ' ' || p === 'ː') {          // a word gap or a long vowel: hold what she was doing
      if (cues.length) cues[cues.length - 1].end = Math.max(0, t - lead);
      return;
    }
    if (PAUSE.has(p)) { add(from, t, REST); return; }
    if (GLIDES[p]) {
      const mid = from + (t - from) * 0.55;
      add(from, mid, GLIDES[p][0]);
      add(mid, t, GLIDES[p][1]);
      return;
    }
    if (VOWELS[p]) { add(from, t, VOWELS[p]); return; }
    let next = SCHWA;
    for (let j = i + 1; j < phonemes.length && !PAUSE.has(phonemes[j]); j++) {
      const v = vowelOf(phonemes[j]);
      if (v) { next = v; break; }
    }
    add(from, t, consonant(p, next));
  });
  return cues;
}

// Windows voices only say when a word starts, so its sounds are guessed from the spelling.
const SPELLING = [
  ['tion', 'ʃən'], ['igh', 'I'], ['ough', 'O'], ['oo', 'u'], ['ee', 'i'], ['ea', 'i'], ['ou', 'W'], ['ow', 'O'], ['oa', 'O'], ['oi', 'Y'],
  ['oy', 'Y'], ['ai', 'A'], ['ay', 'A'], ['ey', 'A'], ['au', 'ɔ'], ['aw', 'ɔ'], ['ew', 'u'], ['ue', 'u'], ['er', 'ɚ'], ['ir', 'ɚ'], ['ur', 'ɚ'],
  ['th', 'θ'], ['sh', 'ʃ'], ['ch', 'ʧ'], ['ph', 'f'], ['wh', 'w'], ['ck', 'k'], ['ng', 'ŋ'], ['qu', 'kw'],
  ['a', 'æ'], ['e', 'ɛ'], ['i', 'ɪ'], ['o', 'ɑ'], ['u', 'ʌ'], ['y', 'i'], ['j', 'ʤ'], ['r', 'ɹ'], ['x', 'ks'], ['c', 'k'], ['q', 'k']
];
// Common words that are not said the way they are spelled.
const SAID = new Map(Object.entries({ oh: 'O', you: 'ju', your: 'jɔɹ', to: 'tu', do: 'du', who: 'hu', two: 'tu', into: 'ɪntu', the: 'ðə', me: 'mi', he: 'hi', she: 'ʃi', we: 'wi', be: 'bi', what: 'wʌt', was: 'wʌz' }));
const LONG = { a: 'A', i: 'I', o: 'O', u: 'u', y: 'I' };
export function guessWord(word, seconds) {
  let w = String(word).normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g, '');
  const sounds = [...(SAID.get(w) || '')];
  if (sounds.length) w = '';
  let tail = [];
  const silentE = w.match(/^(.*?)([aiouy])([^aeiouy])e$/);     // home, time: the vowel is long, the e silent
  if (silentE) { w = silentE[1]; tail = [LONG[silentE[2]], silentE[3] === 'c' ? 's' : silentE[3]]; }
  else if (/[aiouy][a-z]*[^aeiou]e$/.test(w)) w = w.slice(0, -1);
  else if (/[^aeiou]o$/.test(w)) { w = w.slice(0, -1); tail = ['O']; }   // no, hello
  while (w) {
    if (/^\d/.test(w)) { sounds.push('ə', 't'); w = w.slice(1); continue; }
    const hit = SPELLING.find(([s]) => w.startsWith(s));
    sounds.push(...(hit ? hit[1] : w[0]));
    w = w.slice(hit ? hit[0].length : 1);
  }
  sounds.push(...tail);
  return buildTimeline({ phonemes: sounds, durations: sounds.map((p) => vowelOf(p) ? 2 : 1), audioSeconds: seconds, lead: 0 });
}
