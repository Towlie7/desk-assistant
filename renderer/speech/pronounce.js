// Text to sounds, for the voice model: HeadTTS's English rules and dictionary (vendor/headtts, MIT), with a
// cleanup in front for what it would skip or misread, and our own words.

import { Language } from './vendor/headtts/language-en-us.mjs';
import tokens from './tokens.js';

// Names its rules get wrong.
export const OWN_WORDS = { MAKISE: 'mɑkˈisA', KURISU: 'kˈʊɹisu' };

const MONEY = { $: 'dollar', '£': 'pound', '€': 'euro' };
const SCALE = { k: 'thousand', m: 'million', bn: 'billion', b: 'billion' };

// Writes out symbols the way they are said.
export function spoken(text) {
  return String(text)
    .replace(/[‘’ʼ]/g, "'")
    .replace(/\bhttps?:\/\/[^\s)\]]*[^\s)\].,!?;:]/gi, 'the link')
    .replace(/([$£€])\s?(\d[\d,]*(?:\.\d+)?(?:[-–]\d+(?:\.\d+)?)?)(?:\s?(thousand|million|billion|trillion|bn|[kmb])\b)?/gi, (_, s, n, scale) => {
      const big = scale ? ' ' + (SCALE[scale.toLowerCase()] || scale) : '';
      return `${n}${big} ${MONEY[s]}${n === '1' && !big ? '' : 's'}`;
    })
    .replace(/(\d)\s?%/g, '$1 percent')
    .replace(/(\d)\s?°\s?([CF])\b/g, (_, d, u) => `${d} degrees ${u === 'C' ? 'Celsius' : 'Fahrenheit'}`)
    .replace(/(\d)\s?°/g, '$1 degrees')
    .replace(/\b(\d{1,2}):(\d{2})(?!:?\d)(?:\s?([ap])\.?m\b\.?)?/gi, (all, h, m, half) => {
      const tail = half ? ` ${half.toLowerCase()} m` : '';
      const mins = m === '00' ? (half ? '' : " o'clock") : m[0] === '0' ? ' oh ' + m[1] : ' ' + m;
      return h + mins + tail;
    })
    .replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, '$1 $2 $3')
    .replace(/(\d)\s[-–−]\s(?=\d[\d.,]*\s*=)/g, '$1 minus ')
    .replace(/(\d)\s[-–]\s(?=\d)/g, '$1 to ')
    // 3-5 is a range; 555-1234 and anything with more dashes is a phone number or a code.
    .replace(/(?<![\w.,-])(\d+(?:[.,]\d+)*)([-–])(\d+(?:[.,]\d+)*)(?![\d-])/g, (_, a, dash, b) =>
      a + (dash === '-' && a.length === 3 && b.length === 4 ? ' ' : ' to ') + b)
    .replace(/(\d)[-–](?=\d)/g, '$1 ')
    .replace(/(\S)\s*&\s*(?=\S)/g, '$1 and ')
    .replace(/(\d) ?\+ ?(?=\d)/g, '$1 plus ')
    .replace(/(\d) ?= ?(?=\d)/g, '$1 equals ');
}

// Returns text -> array of sounds, all known to the model. `dictionary` is a path (tests) or address (the app).
export async function createPronouncer({ dictionary }) {
  const language = new Language();
  await language.loadDictionary(dictionary);
  for (const [word, sounds] of Object.entries(OWN_WORDS)) language.dictionary[word] = [...sounds];
  const pronounce = (text) => language.generate(spoken(text)).phonemes.filter((p) => p in tokens);
  pronounce.tokens = tokens;
  return pronounce;
}

// The sounds of a sentence, or null if there is nothing to say in it (an emoji). Words it cannot read at all are an
// error rather than silence, so that another voice can try them.
export function soundsOf(pronounce, text) {
  const sounds = pronounce(text);
  if (sounds.some((p) => /\p{L}/u.test(p))) return sounds;
  if (/\p{L}/u.test(text)) throw Object.assign(new Error('the natural voice only speaks English'), { healthy: true });
  return null;
}

// The model takes a limited number of sounds at once (a long number can exceed it): cut between words.
export function chunkPhonemes(phonemes, max) {
  const out = [];
  let rest = phonemes;
  while (rest.length > max) {
    let cut = rest.lastIndexOf(' ', max - 1) + 1;
    if (cut <= 0) cut = max;
    out.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  if (rest.length) out.push(rest);
  return out;
}
