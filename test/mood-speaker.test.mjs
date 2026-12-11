import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSectionSpeaker } from '../renderer/mood/speaker.js';

function fakeSynth() {
  const queued = []; let cancels = 0;
  return {
    queued,
    get cancels() { return cancels; },
    speak(u) { queued.push(u); },
    cancel() { cancels++; }
  };
}
const make = (text) => ({ text });
const sections = [{ mood: 'surprised', text: 'Wait, really?' }, { mood: 'smug', text: 'Obviously.' }, { mood: 'happy', text: 'Yes!' }];

function record() {
  const log = [];
  return { log, cb: { onStart: () => log.push('start'), onSection: (i, m) => log.push(i + ':' + m), onEnd: () => log.push('end') } };
}

test('one utterance per section, mood at each start, end once after the last', () => {
  const synth = fakeSynth(); const sp = createSectionSpeaker({ synth, makeUtterance: make });
  const { log, cb } = record();
  sp.speak(sections, cb);
  assert.equal(synth.cancels, 1);
  assert.deepEqual(synth.queued.map((u) => u.text), ['Wait, really?', 'Obviously.', 'Yes!']);
  for (const u of synth.queued) { u.onstart(); u.onend(); }
  assert.deepEqual(log, ['start', '0:surprised', '1:smug', '2:happy', 'end']);
});

test('an error stops the rest of the reply, ends the run once, and later events do nothing', () => {
  const synth = fakeSynth(); const sp = createSectionSpeaker({ synth, makeUtterance: make });
  const { log, cb } = record();
  sp.speak(sections, cb);
  const [a, b, c] = synth.queued;
  a.onstart(); a.onend(); b.onstart(); b.onerror();
  assert.equal(synth.cancels, 2, 'the queued sections are cancelled, not left to speak');
  c.onstart(); c.onend();
  assert.deepEqual(log, ['start', '0:surprised', '1:smug', 'end']);
});

test('the utterances of a run are kept referenced while it speaks', () => {
  const synth = fakeSynth(); const sp = createSectionSpeaker({ synth, makeUtterance: make });
  const h = sp.speak(sections, record().cb);
  assert.deepEqual(h.utterances, synth.queued);   // Chromium can drop onend for an utterance nothing holds
});

test('a new speak cancels the old run: its end fires once, its events are ignored', () => {
  const synth = fakeSynth(); const sp = createSectionSpeaker({ synth, makeUtterance: make });
  const one = record(), two = record();
  sp.speak(sections, one.cb);
  const old = synth.queued.slice();
  old[0].onstart();
  sp.speak([{ mood: 'sad', text: 'Oh.' }], two.cb);
  old[0].onend(); old[1].onstart(); old[1].onerror();
  assert.deepEqual(one.log, ['start', '0:surprised', 'end']);
  const fresh = synth.queued[3];
  fresh.onstart(); fresh.onend();
  assert.deepEqual(two.log, ['start', '0:sad', 'end']);
});

test('cancel() ends the run once', () => {
  const synth = fakeSynth(); const sp = createSectionSpeaker({ synth, makeUtterance: make });
  const { log, cb } = record();
  const h = sp.speak(sections, cb);
  synth.queued[0].onstart();
  h.cancel(); h.cancel();
  synth.queued[0].onend();
  assert.deepEqual(log, ['start', '0:surprised', 'end']);
  assert.equal(synth.cancels, 2);
});

test('no sections: nothing spoken, no callbacks', () => {
  const synth = fakeSynth(); const sp = createSectionSpeaker({ synth, makeUtterance: make });
  const { log, cb } = record();
  const h = sp.speak([{ mood: 'happy', text: '  ' }], cb);
  h.cancel();
  assert.deepEqual(log, []);
  assert.equal(synth.queued.length, 0);
});
