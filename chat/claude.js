// Building the Claude request: what is marked for caching, how hard the model thinks, and how the
// conversation is trimmed. Caching matches from the start of the request (system prompt, then messages)
// and stops at the first difference, so what rarely changes goes first and one-off text goes last.

const MAX_TOKENS = 4096;       // her hidden thinking counts towards this, not just the reply
const MAX_HISTORY = 40;        // messages kept in a chat...
const TRIMMED_HISTORY = 20;    // ...and how many are left after a trim
const CACHED = { type: 'ephemeral' };

// system: { fixed, changing }. Two cached blocks: a new fact or timer rewrites only the second one.
function claudeSystemBlocks({ fixed, changing = '' }) {
  return [fixed, changing].filter(Boolean).map((text) => ({ type: 'text', text, cache_control: CACHED }));
}

// The conversation is cached up to the user's latest message. What a lookup or recall found, and a
// screenshot, come after that mark: they are used once, so they never change what is cached.
function claudeMessages(history, extra = '', images = []) {
  return history.map((m, i) => {
    if (i !== history.length - 1) return { role: m.role, content: m.content };
    const content = [{ type: 'text', text: m.content, cache_control: CACHED }];
    if (extra) content.push({ type: 'text', text: '(Added by the app, not written by the user.)\n' + extra });
    for (const im of images) content.push({ type: 'image', source: { type: 'base64', media_type: im.mediaType, data: im.data } });
    return { role: m.role, content };
  });
}

// Older models refuse the effort setting: it starts with Opus 4.5, Sonnet 4.6 and Haiku 5.5.
const EFFORT_FROM = { opus: 4.5, sonnet: 4.6, haiku: 5.5, fable: 5, mythos: 5 };
function supportsEffort(model) {
  const m = /claude-(opus|sonnet|haiku|fable|mythos)-(\d+)(?:-(\d{1,2}))?(?!\d)/.exec(String(model));
  return !!m && Number(`${m[2]}.${m[3] || 0}`) >= EFFORT_FROM[m[1]];
}

function claudeRequest({ model, system, history, extra, images }) {
  return {
    model,
    max_tokens: MAX_TOKENS,
    ...(supportsEffort(model) ? { output_config: { effort: 'low' } } : {}),   // short chat replies: quick and cheap
    system: claudeSystemBlocks(system),
    messages: claudeMessages(history, extra, images)
  };
}

// Trimmed in one go rather than a message at a time: dropping the oldest message on every turn would
// change the start of the conversation every time, and it could never be read from the cache.
function trimmedHistory(history) {
  if (history.length <= MAX_HISTORY) return history;
  const kept = history.slice(-TRIMMED_HISTORY);
  while (kept.length && kept[0].role !== 'user') kept.shift();   // APIs want the first message from the user
  return kept;
}

// One log line per request. "cached" is input read from the cache, "written" is input saved to it.
function usageLine(usage) {
  const u = usage || {};
  return `cached ${u.cache_read_input_tokens || 0}, written ${u.cache_creation_input_tokens || 0}, ` +
    `new ${u.input_tokens || 0}, reply ${u.output_tokens || 0} tokens`;
}

module.exports = { MAX_HISTORY, TRIMMED_HISTORY, claudeSystemBlocks, claudeMessages, supportsEffort, claudeRequest, trimmedHistory, usageLine };
