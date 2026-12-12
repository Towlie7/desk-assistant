import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWindowsMouth } from '../renderer/speech/windows-mouth.js';

function setup() {
  let clock = 10;
  const mouth = { cues: null, stops: 0, play(c, f) { mouth.cues = c; mouth.clock = f; }, stop() { mouth.stops++; mouth.cues = null; } };
  const wm = createWindowsMouth({ mouth, now: () => clock });
  const utter = (text, rate = 1) => {
    const u = Object.assign(new EventTarget(), { text, rate });
    u.fire = (type, extra = {}) => u.dispatchEvent(Object.assign(new Event(type), extra));
    wm.attach(u);
    return u;
  };
  return { wm, mouth, utter, tick: (s) => { clock += s; } };
}
const word = (charIndex, charLength) => ({ name: 'word', charIndex, charLength });

test("a word boundary shapes that word of the utterance's text, from now", () => {
  const t = setup();
  const u = t.utter('Hello boom');
  u.fire('start');
  u.fire('boundary', word(6, 4));
  assert.equal(t.mouth.clock(), 10);
  assert.ok(Math.abs(t.mouth.cues[0].t - 10) < 1e-9);
  assert.ok(t.mouth.cues.some((c) => c.ou > 0.5));
  const end = t.mouth.cues.at(-1).end;
  assert.ok(end > 10.1 && end < 10.8, String(end));
});

test('a faster voice gives shorter words', () => {
  const len = (rate) => { const t = setup(); const u = t.utter('wonderful', rate); u.fire('start'); u.fire('boundary', word(0, 9)); return t.mouth.cues.at(-1).end - 10; };
  assert.ok(Math.abs(len(2) - len(1) / 2) < 1e-9);
});

test('a boundary without a length finds the end of the word itself', () => {
  const t = setup();
  const u = t.utter('mom, dad');
  u.fire('start');
  u.fire('boundary', word(0, 0));
  assert.equal(t.mouth.cues.filter((c) => c.aa + c.ih + c.ou + c.ee + c.oh === 0).length, 2);   // the two m's
});

test('sentence boundaries are ignored', () => {
  const t = setup();
  const u = t.utter('Hello');
  u.fire('start');
  u.fire('boundary', { name: 'sentence', charIndex: 0, charLength: 5 });
  assert.equal(t.mouth.cues, null);
});

test('the end, or an error, closes the mouth; late boundaries do nothing', () => {
  for (const last of ['end', 'error']) {
    const t = setup();
    const u = t.utter('Hello');
    u.fire('start');
    u.fire('boundary', word(0, 5));
    u.fire(last);
    assert.equal(t.mouth.stops, 1);
    u.fire('boundary', word(0, 5));
    assert.equal(t.mouth.cues, null);
  }
});

test('the late end of a cancelled utterance does not touch the next one', () => {
  const t = setup();
  const a = t.utter('Hello'), b = t.utter('World');
  a.fire('start');
  b.fire('start');
  b.fire('boundary', word(0, 5));
  a.fire('error');
  assert.equal(t.mouth.stops, 0);
  assert.ok(t.mouth.cues);
});

test('blind: a voice that sends no word boundaries, after a second', () => {
  const t = setup();
  assert.equal(t.wm.blind(), false);
  const u = t.utter('Hello');
  u.fire('start');
  t.tick(0.9);
  assert.equal(t.wm.blind(), false);
  t.tick(0.2);
  assert.equal(t.wm.blind(), true);
  u.fire('boundary', word(0, 5));
  assert.equal(t.wm.blind(), false);
  u.fire('end');
  t.tick(5);
  assert.equal(t.wm.blind(), false);
});
