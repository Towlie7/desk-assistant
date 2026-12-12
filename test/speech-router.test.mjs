import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRouter } from '../renderer/speech/router.js';
import { createSectionSpeaker } from '../renderer/mood/speaker.js';

function fake() { const s = { said: [], cancels: 0, speak(u) { s.said.push(u); }, cancel() { s.cancels++; } }; return s; }
function setup() {
  const natural = fake(), windows = fake(), problems = [], events = [];
  const router = createRouter({ natural, windows, toWindows: (text) => ({ text, win: true }), onProblem: (m) => problems.push(m) });
  const utter = (name, text, isNatural = true) => ({
    text, natural: isNatural, onstart: () => events.push(name + ' start'), onend: () => events.push(name + ' end'), onerror: () => events.push(name + ' error')
  });
  return { router, natural, windows, problems, events, utter };
}

test('each kind of voice goes to its own synth', () => {
  const t = setup();
  t.router.speak(t.utter('a', 'hi'));
  const w = t.utter('b', 'ho', false);
  t.router.speak(w);
  assert.equal(t.natural.said.length, 1);
  assert.deepEqual(t.windows.said, [w]);
});

test('an engine failure hands exactly the text that is left to Windows, and onend fires once', () => {
  const t = setup();
  t.router.speak(t.utter('a', 'One. Two. Three.'));
  const n = t.natural.said[0];
  n.onstart();
  n.onerror({ error: 'device lost', rest: 'Two. Three.' });
  assert.deepEqual(t.windows.said.map((u) => u.text), ['Two. Three.']);
  t.windows.said[0].onstart();
  t.windows.said[0].onend();
  assert.deepEqual(t.events, ['a start', 'a end']);
  assert.deepEqual(t.problems, ['device lost']);
});

test('after a failure the rest of that reply stays on Windows, in order', () => {
  const t = setup();
  t.router.speak(t.utter('a', 'One.'));
  t.router.speak(t.utter('b', 'Two.'));
  t.natural.said[0].onerror({ error: 'x', rest: 'One.' });
  t.router.speak(t.utter('c', 'Three.'));
  assert.deepEqual(t.windows.said.map((u) => u.text), ['One.', 'Two.', 'Three.']);
  for (const u of t.windows.said) { u.onstart(); u.onend(); }
  assert.deepEqual(t.events, ['a start', 'a end', 'b start', 'b end', 'c start', 'c end']);
});

test('the next reply tries the natural voice again', () => {
  const t = setup();
  t.router.speak(t.utter('a', 'One.'));
  t.natural.said[0].onerror({ error: 'x', rest: 'One.' });
  t.router.cancel();
  t.router.speak(t.utter('b', 'Two.'));
  assert.equal(t.natural.said.length, 2);
});

test('cancel reaches both, and late failures are ignored', () => {
  const t = setup();
  t.router.speak(t.utter('a', 'One.'));
  t.router.cancel();
  assert.deepEqual([t.natural.cancels, t.windows.cancels], [1, 1]);
  t.natural.said[0].onerror({ error: 'x', rest: 'One.' });
  assert.equal(t.windows.said.length, 0);
});

test('a Windows failure after the handover is passed on', () => {
  const t = setup();
  t.router.speak(t.utter('a', 'One.'));
  t.natural.said[0].onerror({ error: 'x', rest: 'One.' });
  t.windows.said[0].onerror();
  assert.deepEqual(t.events, ['a error']);
});

test('a success clears the reported problem', () => {
  const t = setup();
  t.router.speak(t.utter('a', 'One.'));
  t.natural.said[0].onstart();
  t.natural.said[0].onend();
  assert.deepEqual(t.problems, ['']);
});

test('with the section speaker: moods still start with their words across a handover', () => {
  const t = setup();
  const log = [];
  const sp = createSectionSpeaker({ synth: t.router, makeUtterance: (text) => ({ text, natural: true }) });
  sp.speak([{ mood: 'smug', text: 'One.' }, { mood: 'happy', text: 'Two.' }], { onStart: () => log.push('start'), onSection: (i, m) => log.push(m), onEnd: () => log.push('end') });
  t.natural.said[0].onstart();
  t.natural.said[0].onend();
  t.natural.said[1].onerror({ error: 'x', rest: 'Two.' });
  t.windows.said[0].onstart();
  t.windows.said[0].onend();
  assert.deepEqual(log, ['start', 'smug', 'happy', 'end']);
});
