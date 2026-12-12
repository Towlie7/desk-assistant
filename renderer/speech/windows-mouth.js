// Her mouth when a Windows voice speaks. Windows says when each word starts (not every voice does), and the
// shapes are guessed from its spelling.

import { guessWord } from './shapes.js';

const seconds = (word, rate) => Math.min(0.8, 0.08 + 0.05 * word.length) / (rate || 1);

// now() is in seconds. attach(u) follows one SpeechSynthesisUtterance.
export function createWindowsMouth({ mouth, now }) {
  let cur = null;   // { u, since, words } while one is being spoken

  function attach(u) {
    u.addEventListener('start', () => { cur = { u, since: now(), words: 0 }; });
    u.addEventListener('boundary', (e) => {
      if (!cur || cur.u !== u || e.name !== 'word') return;
      cur.words++;
      const rest = u.text.slice(e.charIndex);
      const word = e.charLength ? rest.slice(0, e.charLength) : (rest.match(/^[^\s.,!?;:]+/) || [''])[0];
      const t = now();
      mouth.play(guessWord(word, seconds(word, u.rate)).map((c) => ({ ...c, t: c.t + t, end: c.end + t })), now);
    });
    const over = () => { if (cur && cur.u === u) { cur = null; mouth.stop(); } };
    u.addEventListener('end', over);
    u.addEventListener('error', over);
  }

  // Speaking for over a second without a single word boundary: this voice does not send them.
  const blind = () => !!cur && !cur.words && now() - cur.since > 1;

  return { attach, blind, get speaking() { return !!cur; } };
}
