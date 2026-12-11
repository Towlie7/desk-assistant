// The memory part of her system prompt: how to use the memory tags (memory/tags.js), today's date,
// and what she knows about the user. It is sent with every message, so it is kept small (a budget on
// the facts) and identical between messages on the same day (so services can cache it).

const MAX_FACT_CHARS = 6000;   // about 1,500 tokens
const idNum = (id) => Number(String(id).slice(1)) || 0;

function factsWithinBudget(facts, maxChars = MAX_FACT_CHARS) {
  const newest = (facts || []).slice().sort((a, b) => String(b.updated).localeCompare(String(a.updated)));
  const sent = [];
  let used = 0;
  for (const f of newest) {
    if (used + f.text.length > maxChars) continue;
    sent.push(f);
    used += f.text.length;
  }
  sent.sort((a, b) => idNum(a.id) - idNum(b.id));
  return { sent, skipped: newest.length - sent.length };
}

function memorySection({ facts, today, auto }) {
  const { sent } = factsWithinBudget(facts);
  const saving = auto
    ? 'When you learn something lasting about the user (their name, preferences, people and pets in their life, ' +
      'ongoing projects or plans), save it without being asked, and say so briefly in your own voice ("Noted."). ' +
      'Also save anything they ask you to remember. Skip small talk and one-off details.'
    : 'Save something only when the user asks you to remember it, and say so briefly in your own voice ("Noted.").';
  return [
    'Memory. You remember the user between conversations. Today is ' + today + '.',
    'To save a fact, write [remember: the fact] anywhere in your reply. When a saved fact changes, replace it by id: ' +
      '[remember f3: the new version]. When the user asks you to forget something, write [forget f3]. ' + saving,
    'You also keep the full text of past conversations, but never bring up past conversations unless the user asks. ' +
      'If answering needs something from an earlier conversation that is not in this chat, reply with only ' +
      '[recall: a few keywords] and nothing else; you will then be shown what was found. You may add a date range ' +
      'when the user gives one, like [recall: book | 2026-12-01..2026-12-08].',
    'The user never sees these tags, so never mention them.',
    'What you know about the user:\n' + (sent.length ? sent.map((f) => `- (${f.id}) ${f.text}`).join('\n') : '(nothing yet)')
  ].join('\n');
}

function recallSection(hits) {
  if (!hits || !hits.length) return 'Nothing found in past conversations. Say you do not remember; do not guess.';
  return 'From your past conversations:\n' + hits.map((h) => `[${h.date}] ${h.text}`).join('\n') +
    '\nAnswer from this. Do not write a recall tag again.';
}

// Claude's system prompt as blocks: the usual text is cached; what a recall found is used once, so it
// goes in its own block after the cache mark and never rewrites the cache.
function claudeSystemBlocks(system, extra = '') {
  const blocks = [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }];
  if (extra) blocks.push({ type: 'text', text: extra });
  return blocks;
}

module.exports = { MAX_FACT_CHARS, factsWithinBudget, memorySection, recallSection, claudeSystemBlocks };
