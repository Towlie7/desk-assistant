// A best guess at the mood of a reply that came without a mood tag (small models forget them).
// Each rule adds its weight when one of its patterns matches; the highest total wins if it reaches 1.
// A tie or nothing confident means neutral: a wrong mood looks worse than none.

const RULES = [
  { mood: 'thinking', weight: 1, patterns: [/\bhm+\b/i, /\blet me (think|see)\b/i, /\bi wonder\b/i, /\bperhaps\b/i] },
  { mood: 'surprised', weight: 1, patterns: [/\?!|!\?/, /\b(wait|what|whoa|really)\b[^.]*[?!]/i, /\bno way\b/i] },
  { mood: 'smug', weight: 1, patterns: [/\bobviously\b/i, /\bof course\b/i, /\bas (i|expected)\b/i, /\bi (did )?told you\b/i, /\bi did tell you\b/i] },
  { mood: 'sad', weight: 1, patterns: [/\b(sorry|unfortunately|sadly)\b/i, /\bthat'?s (rough|hard|sad)\b/i, /\bi miss\b/i] },
  { mood: 'happy', weight: 1, patterns: [/\b(ha){2,}\b/i, /\b(great|wonderful|glad|love|yay|nice)\b/i, /!\s*$/] },
  { mood: 'annoyed', weight: 1, patterns: [/\bugh\b/i, /\b(seriously|idiot|whatever)\b/i, /^\s*fine\b|\bfine\.\s*$/i, /\bhonestly\b[^.]*\./i] },
  { mood: 'flustered', weight: 2, patterns: [/\b([a-z])-\1/i, /\bnot like i\b/i, /\bb-but\b/i, /\bshut up\b/i] },
  { mood: 'curious', weight: 1, patterns: [/\binteresting\b/i, /\bhow (does|do|did)\b/i, /\btell me more\b/i, /\bcurious\b/i] }
];

// rare: moods she rarely shows in her mode; those are never guessed, only shown when she says so herself.
export function guessMood(text, rare = []) {
  const s = String(text || '');
  const score = {};
  for (const r of RULES) {
    for (const p of r.patterns) if (p.test(s)) score[r.mood] = (score[r.mood] || 0) + r.weight;
  }
  let best = 'neutral', top = 0, tie = false;
  for (const [mood, v] of Object.entries(score)) {
    if (v > top) { best = mood; top = v; tie = false; } else if (v === top) tie = true;
  }
  return top >= 1 && !tie && !rare.includes(best) ? best : 'neutral';
}
