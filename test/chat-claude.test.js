const { test } = require('node:test');
const assert = require('node:assert/strict');
const c = require('../chat/claude.js');

const cached = { type: 'ephemeral' };
const chat = [{ role: 'user', content: 'hi' }, { role: 'assistant', content: 'hello' }, { role: 'user', content: 'look' }];
const system = { fixed: 'FIXED', changing: 'FACTS' };
const req = (o = {}) => c.claudeRequest({ model: 'claude-sonnet-5-5', system, history: chat, ...o });

test('fixed and changing text are cached separately, fixed first', () => {
  assert.deepEqual(c.claudeSystemBlocks(system), [
    { type: 'text', text: 'FIXED', cache_control: cached }, { type: 'text', text: 'FACTS', cache_control: cached }]);
  assert.equal(c.claudeSystemBlocks({ fixed: 'FIXED' }).length, 1);
});

test('lookup results and images go after the cache mark and leave everything before it alone', () => {
  const a = req(), b = req({ extra: 'FOUND', images: [{ mediaType: 'image/png', data: 'x' }] });
  assert.deepEqual(b.system, a.system);
  assert.deepEqual(b.messages.slice(0, -1), a.messages.slice(0, -1));
  const last = b.messages.at(-1).content;
  assert.deepEqual(last[0], a.messages.at(-1).content[0]);
  assert.deepEqual(last[0].cache_control, cached);
  assert.ok(last[1].text.endsWith('FOUND') && !last[1].cache_control);
  assert.equal(last[2].type, 'image');
});

test('low effort only where the model takes it', () => {
  for (const m of ['claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-4-6', 'claude-opus-4-5-20251101', 'claude-fable-5-2']) {
    assert.deepEqual(req({ model: m }).output_config, { effort: 'low' }, m);
  }
  for (const m of ['claude-haiku-4-5', 'claude-haiku-4-5-20251001', 'claude-sonnet-4-5', 'claude-sonnet-4-20250514', 'claude-3-5-haiku-20241022', 'other']) {
    assert.ok(!('output_config' in req({ model: m })), m);
  }
});

test('history is trimmed in chunks, so its start stays put between trims', () => {
  let h = [], starts = new Set();
  for (let n = 0; n < 60; n++) {
    h.push({ role: 'user', content: 'u' + n }, { role: 'assistant', content: 'a' + n });
    h = c.trimmedHistory(h);
    assert.ok(h.length <= c.MAX_HISTORY);
    assert.equal(h[0].role, 'user');
    assert.equal(h.at(-1).content, 'a' + n);
    starts.add(h[0].content);
  }
  assert.ok(starts.size <= 5, String(starts.size));
});

test('usage line', () => {
  assert.equal(c.usageLine({ cache_read_input_tokens: 5, cache_creation_input_tokens: 2, input_tokens: 1, output_tokens: 9 }),
    'cached 5, written 2, new 1, reply 9 tokens');
  assert.ok(c.usageLine(undefined).startsWith('cached 0'));
});
