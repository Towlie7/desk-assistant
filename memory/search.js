// Keyword search over past conversations, for [recall: ...]. Each hit is the matching message with the
// one before and after it, so she sees it in context. Simple on purpose: a few years of chat text is
// small, and exact words (titles, names) are what recall is for.

const MAX_HIT = 600;

function stem(w) {
  for (const end of ['ing', 'es', 'ed', 's']) {
    if (w.length > end.length + 2 && w.endsWith(end)) return w.slice(0, -end.length);
  }
  return w;
}

const stems = (text) => new Set((String(text).toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []).map(stem));

function localDate(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const line = (m) => (m.role === 'user' ? 'You: ' : 'Her: ') + m.text;

// The three messages, cut to MAX_HIT characters with the matching message kept in view.
function hitText(prev, m, next) {
  const before = prev ? line(prev) + ' / ' : '';
  const full = before + line(m) + (next ? ' / ' + line(next) : '');
  if (full.length <= MAX_HIT) return full;
  const start = Math.max(0, Math.min(before.length - 100, full.length - MAX_HIT));
  return full.slice(start, start + MAX_HIT);
}

function searchSessions(sessions, { query, from, to } = {}, limit = 5) {
  const want = stems(query);
  if (!want.size) return [];
  const found = [];
  for (const s of sessions || []) {
    const msgs = s.messages || [];
    msgs.forEach((m, i) => {
      const date = localDate(m.at);
      if ((from && date < from) || (to && date > to)) return;
      const have = stems(m.text);
      let score = 0;
      for (const w of want) if (have.has(w)) score++;
      if (score) found.push({ score, at: String(m.at), date, text: hitText(msgs[i - 1], m, msgs[i + 1]) });
    });
  }
  found.sort((a, b) => b.score - a.score || b.at.localeCompare(a.at));
  return found.slice(0, limit).map(({ date, text }) => ({ date, text }));
}

module.exports = { searchSessions };
