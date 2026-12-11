// Her names as wake words. Two listeners use this file:
//  - Vosk (always on, tiny, low accuracy) hears a name and starts a recording;
//  - Whisper (accurate) then confirms the name really opened the request, and strips it off.

export const WAKE_NAMES = ['makise', 'christina'];

// Vosk's small English model doesn't know "makise", so it listens for words that sound like it.
// ("makes a" and "my case a" were tried and dropped: ordinary speech triggered them.)
export const VOSK_GRAMMAR = [
  'hey ma kee say', 'hey mackie say', 'hey ma keys a', 'ma kee say', 'mackie say', 'ma keys a',
  'hey christina', 'christina', 'hey kristina', 'kristina', '[unk]'
];
const VOSK_NAME_WORDS = ['ma kee', 'ma keys', 'mackie', 'christina', 'kristina'];

// True when a Vosk result (partial or final) contains one of her names.
export function isWakeResult(voskText) {
  const t = ' ' + String(voskText || '').toLowerCase().replace(/\s+/g, ' ').trim() + ' ';
  return VOSK_NAME_WORDS.some((w) => t.includes(' ' + w + ' '));
}

const GREETINGS = new Set(['hey', 'hi', 'hay', 'hello', 'ok', 'okay', 'oh', 'a', 'um', 'uh']);

function levenshtein(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cur = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
  }
  return row[b.length];
}

const isName = (w) => w.length >= 4 && WAKE_NAMES.some((n) => levenshtein(w, n) <= 2);
const norm = (w) => w.toLowerCase().replace(/[^a-z]/g, '');

// Whisper's text of a recording: did it open with one of her names? If so, what was asked after it.
// The name must be the first word, or come straight after a greeting ("Hey Makise", "Okay, Christina"),
// so "I told Christina about it" is not a request to her.
export function matchWake(whisperText) {
  const text = String(whisperText || '');
  const tokens = [];
  const re = /\S+/g;
  let m;
  while ((m = re.exec(text)) && tokens.length < 4) tokens.push({ w: norm(m[0]), end: m.index + m[0].length });
  const words = tokens.filter((t) => t.w);
  const start = words.length && GREETINGS.has(words[0].w) ? 1 : 0;
  for (const span of [1, 2]) {   // "Makise" or split in two ("Ma Kise")
    const parts = words.slice(start, start + span);
    if (parts.length < span) continue;
    if (isName(parts.map((p) => p.w).join(''))) {
      const rest = text.slice(parts[span - 1].end).replace(/^[\s,.!?:;-]+/, '').trim();
      return { matched: true, rest };
    }
  }
  return { matched: false, rest: '' };
}
