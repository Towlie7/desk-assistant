const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseToolTags, createHiddenTagStripper } = require('../tools/tags.js');

test('timer parsed, mood tag kept', () => {
  const r = parseToolTags('[happy] Sure. [timer: 10m | tea]');
  assert.equal(r.text, '[happy] Sure. ');
  assert.deepEqual(r.actions, [{ tool: 'timers', type: 'timer', duration: '10m', label: 'tea' }]);
  assert.deepEqual(r.lookups, []);
});

test('each action tag parses', () => {
  const a = (s) => parseToolTags('Ok. ' + s).actions[0];
  assert.deepEqual(a('[remind: 2026-12-12 09:00 | call mom]'), { tool: 'timers', type: 'remind', when: '2026-12-12 09:00', label: 'call mom' });
  assert.deepEqual(a('[timer: 90s]'), { tool: 'timers', type: 'timer', duration: '90s', label: '' });
  assert.deepEqual(a('[cancel: R3]'), { tool: 'timers', type: 'cancel', id: 'r3' });
  assert.deepEqual(a('[open site: https://youtube.com]'), { tool: 'openSite', type: 'site', target: 'https://youtube.com' });
  assert.deepEqual(a('[Open App: Spotify]'), { tool: 'openApp', type: 'app', target: 'Spotify' });
  assert.deepEqual(a('[open file: Documents\\notes.txt]'), { tool: 'openFile', type: 'file', target: 'Documents\\notes.txt' });
  assert.deepEqual(a('[copy: hello there]'), { tool: 'clipboardSet', type: 'copy', text: 'hello there' });
});

test('lookups only before visible text', () => {
  const r = parseToolTags('[thinking] [look: screen] [weather: Tokyo] [clipboard]');
  assert.deepEqual(r.lookups, [{ tool: 'screen' }, { tool: 'weather', city: 'Tokyo' }, { tool: 'clipboardRead' }]);
  assert.equal(r.text.trim(), '[thinking]');
  const late = parseToolTags('Hmm. [weather]');
  assert.deepEqual(late.lookups, []);
  assert.equal(late.text, 'Hmm. ');
});

test('weather without a city', () => {
  assert.deepEqual(parseToolTags('[weather]').lookups, [{ tool: 'weather' }]);
});

test('at most three actions', () => {
  const r = parseToolTags('Ok [timer: 1m] [timer: 2m] [timer: 3m] [timer: 4m]');
  assert.equal(r.actions.length, 3);
  assert.equal(r.dropped, 1);
});

test('normal brackets left alone, unknown open kind stripped', () => {
  const s = 'arr[1] [citation needed] [docs](http://x) set a [timer] ok';
  assert.equal(parseToolTags(s).text, s);
  const r = parseToolTags('Hi [open thing: x] there');
  assert.equal(r.text, 'Hi  there');
  assert.deepEqual(r.actions, []);
});

test('an echoed time stamp is removed', () => {
  assert.equal(parseToolTags('[Thu 14:32] Hi').text, ' Hi');
});

const run = (pieces, opts) => {
  const st = createHiddenTagStripper(opts);
  const outs = pieces.map((p) => st.push(p));
  return { outs, end: st.end() };
};

test('stripper removes a tool tag split across pieces', () => {
  const { outs, end } = run(['Done [tim', 'er: 5m] ok']);
  assert.equal(outs.join('') + end, 'Done  ok');
  for (const o of outs) assert.ok(!o.includes('['), JSON.stringify(o));
});

test('stripper holds an opening lookup', () => {
  const { outs, end } = run(['[thinking] ', '[look: scr', 'een]', ' Let me see.']);
  assert.deepEqual(outs, ['', '', '', '']);
  assert.equal(end, '');
});

test('second-round stripper does not go silent on a lookup tag', () => {
  const { outs, end } = run(['[thinking] [look: screen]', ' It is a code editor.'], { lookups: false });
  assert.equal(outs.join('') + end, '[thinking]  It is a code editor.');
});

test('stripper strips memory and tool tags together', () => {
  const { outs, end } = run(['Noted. [remember: x] ', 'Set. [timer: 5m | tea]', ' Bye']);
  assert.equal(outs.join('') + end, 'Noted.  Set.  Bye');
});

test('copy body ends at the first ]', () => {
  const r = parseToolTags('Ok [copy: a]b] d');
  assert.equal(r.actions[0].text, 'a');
  assert.equal(r.text, 'Ok b] d');
});

test('a long copy is held until it closes', () => {
  const long = 'x'.repeat(3000);
  const { outs, end } = run(['Here. [copy: ' + long.slice(0, 1500), long.slice(1500), '] Done']);
  assert.equal(outs.join('') + end, 'Here.  Done');
});

test('the mode tag is read and hidden', () => {
  const r = parseToolTags('[happy] Sure. [mode: Gentle]');
  assert.deepEqual([r.mode, r.text, r.actions], ['Gentle', '[happy] Sure. ', []]);
  assert.equal(parseToolTags('[mode: Gentle] No, wait. [Mode: Study buddy ]').mode, 'Study buddy');
  assert.equal(parseToolTags('Hello.').mode, null);
  assert.equal(parseToolTags('See [model: x].').text, 'See [model: x].');
});

test('the mode tag never shows while the reply streams in', () => {
  const st = createHiddenTagStripper();
  let out = '';
  for (const c of 'Sure. [mode: Gentle] Better?') { out += st.push(c); assert.ok(!/\[/.test(out), out); }
  assert.equal(out + st.end(), 'Sure.  Better?');
});
