const { test } = require('node:test');
const assert = require('node:assert/strict');
const { reactionRequest, cleanLine, ownLinesNote } = require('../reactions/prompt.js');

const event = (o) => ({ kind: 'back', long: false, awayMs: 0, workMs: 0, ...o });
const build = (o = {}) => reactionRequest({
  event: event({ long: true, awayMs: 3 * 3600000 }), persona: 'You are Kurisu.', moods: true,
  facts: 'What you know about the user:\n- (f1) Has a cat called Schro.', now: new Date(2026, 11, 9, 14, 5), recent: ['Back already?'], ...o
});
const textOf = (r) => [r.system.fixed, r.system.changing, r.user].join('\n');

test('the request says who she is, what happened and what not to repeat', () => {
  const t = textOf(build());
  for (const part of ['You are Kurisu.', '3 hours', 'Wednesday', '14:05', 'Back already?', 'Schro', '[smug]', '25 words']) assert.ok(t.includes(part), part);
});

test('facts and moods can be left out', () => {
  assert.ok(!/Schro|know about the user/.test(textOf(build({ facts: '' }))));
  assert.ok(!textOf(build({ moods: false })).includes('[smug]'));
});

test('it never teaches her tool or memory tags', () => {
  assert.ok(!/\[(remember|forget|recall|open|timer|remind|copy|look|clipboard|weather)/i.test(textOf(build())));
});

test('every kind of event has its own description', () => {
  const said = ['back', 'work', 'morning', 'midday', 'night', 'chat'].map((kind) => build({ event: event({ kind, workMs: 2 * 3600000 }) }).user);
  assert.equal(new Set(said).size, 6);
  assert.ok(said.every((s) => s && !/undefined|NaN/.test(s)));
  assert.ok(build({ event: event({ kind: 'morning', awayMs: 9 * 3600000 }) }).user.includes('9 hours'));
  assert.ok(build({ event: event({ awayMs: 20 * 60000 }) }).user.includes('20 minutes'));
});

test('an answer is cleaned to one line', () => {
  assert.deepEqual(cleanLine('[smug] "Back already?"'), { text: 'Back already?', mood: 'smug' });
  assert.deepEqual(cleanLine('[Excited]: “Back already?”\n'), { text: 'Back already?', mood: 'happy' });
  assert.deepEqual(cleanLine('So.\n\nYou came back.'), { text: 'So. You came back.', mood: null });
  assert.deepEqual(cleanLine('[annoyed] **Finally.** [smug] I noticed.'), { text: 'Finally. I noticed.', mood: 'annoyed' });
  assert.deepEqual(cleanLine('[happy] Hi. [open site: https://x.com] [remember: x]'), { text: 'Hi.', mood: 'happy' });
  assert.deepEqual(cleanLine('She said "no" and "yes".'), { text: 'She said "no" and "yes".', mood: null });
});

test('an answer that is no line at all is refused', () => {
  for (const bad of ['', '   ', '[smug]', '""', '[recall: cats]', 'x'.repeat(201), null, undefined]) assert.equal(cleanLine(bad), null);
  assert.equal(cleanLine('x'.repeat(200)).text.length, 200);
});

test('what she said on her own goes along with the next message', () => {
  const line = (h, text) => ({ at: new Date(2026, 11, 9, h, 5).getTime(), text });
  assert.equal(ownLinesNote([]), '');
  assert.equal(ownLinesNote([line(14, 'Back already?')]), '[You said on your own at 14:05: "Back already?"] ');
  const four = ownLinesNote([line(9, 'one'), line(10, 'two'), line(11, 'three'), line(12, 'four')]);
  assert.ok(!four.includes('one') && four.includes('two') && four.includes('four'));
});
