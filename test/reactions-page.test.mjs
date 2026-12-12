import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { bubbleSeconds, createBubble } from '../renderer/reactions/bubble.js';
import { createNudge } from '../renderer/reactions/nudge.js';
const { gripOf, dragBounds } = createRequire(import.meta.url)('../reactions/drag.js');

test('a bubble stays long enough to read', () => {
  assert.equal(bubbleSeconds('Hm.'), 5);
  assert.equal(bubbleSeconds('x'.repeat(200)), 10);
  const mid = bubbleSeconds('x'.repeat(80));
  assert.ok(mid > 5 && mid < 10);
});

// Just enough of an element for the bubble; time moves by hand.
function bubbleRig() {
  const listeners = {};
  const text = { textContent: '' };
  const el = { hidden: true, offsetHeight: 80, querySelector: () => text, addEventListener: (n, f) => { listeners[n] = f; } };
  const c = { t: 0, jobs: [], heights: [], opened: [], speaking: false };
  const b = createBubble({
    el, setHeight: (h) => c.heights.push(h), onOpen: (line) => c.opened.push(line), isSpeaking: () => c.speaking,
    setTimer: (f, ms) => { const j = { f, at: c.t + ms }; c.jobs.push(j); return j; },
    clearTimer: (j) => { c.jobs = c.jobs.filter((x) => x !== j); }
  });
  c.pass = (s) => {
    const end = c.t + s * 1000;
    for (;;) {
      const j = c.jobs.filter((x) => x.at <= end).sort((a, d) => a.at - d.at)[0];
      if (!j) break;
      c.jobs = c.jobs.filter((x) => x !== j); c.t = j.at; j.f();
    }
    c.t = end;
  };
  return { b, c, el, text, fire: (n) => listeners[n] && listeners[n]({}) };
}

test('it shows, makes room above her, and goes away by itself', () => {
  const { b, c, el, text } = bubbleRig();
  b.show('Hm.');
  assert.equal(el.hidden, false); assert.equal(text.textContent, 'Hm.'); assert.equal(b.visible, true);
  assert.ok(c.heights.at(-1) >= 80);
  c.pass(4.9); assert.equal(b.visible, true);
  c.pass(1); assert.equal(el.hidden, true); assert.equal(c.heights.at(-1), 0); assert.equal(b.visible, false);
});

test('it stays while the mouse is on it or she is still saying it', () => {
  const { b, c, fire } = bubbleRig();
  b.show('Hm.'); fire('mouseenter');
  c.pass(60); assert.equal(b.visible, true);
  fire('mouseleave'); c.pass(4); assert.equal(b.visible, false);
  c.speaking = true; b.show('Hm.');
  c.pass(20); assert.equal(b.visible, true);
  c.speaking = false; c.pass(3); assert.equal(b.visible, false);
});

test('a new line replaces the old one and gets its own time', () => {
  const { b, c, text } = bubbleRig();
  b.show('One.'); c.pass(4); b.show('Two.');
  c.pass(4); assert.equal(b.visible, true); assert.equal(text.textContent, 'Two.');
  c.pass(2); assert.equal(b.visible, false);
});

test('a click opens it once', () => {
  const { b, c, fire } = bubbleRig();
  b.show('Hm.'); fire('click'); fire('click');
  assert.deepEqual(c.opened, ['Hm.']); assert.equal(b.visible, false); assert.equal(c.heights.at(-1), 0);
});

test('a nudge moves her and settles, at any frame rate', () => {
  for (const fps of [20, 120]) for (const kind of ['click', 'poked', 'lift', 'drop']) {
    const n = createNudge();
    assert.deepEqual(n.update(1 / fps), { y: 0, tilt: 0 });
    n.kick(kind);
    let most = 0, last;
    for (let i = 0; i < fps * 2; i++) { last = n.update(1 / fps); most = Math.max(most, Math.abs(last.y), Math.abs(last.tilt)); }
    assert.ok(most > 0.008 && most < 0.12, `${kind} at ${fps}: ${most}`);
    assert.ok(Math.abs(last.y) < 0.001 && Math.abs(last.tilt) < 0.001, `${kind} at ${fps} settles`);
  }
});

test('while dragged she stays under the cursor when her window grows or shrinks', () => {
  const grip = gripOf({ x: 900, y: 700 }, { x: 800, y: 600, width: 320, height: 420 });
  const small = dragBounds({ x: 950, y: 720 }, grip, { width: 320, height: 420 });
  const tall = dragBounds({ x: 950, y: 720 }, grip, { width: 320, height: 520 });
  assert.deepEqual(small, { x: 850, y: 620, width: 320, height: 420 });
  assert.equal(tall.y + tall.height, small.y + small.height);
  assert.equal(tall.x + tall.width, small.x + small.width);
});
