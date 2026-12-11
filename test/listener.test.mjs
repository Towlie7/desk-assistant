import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createListener } from '../renderer/voice/listener.js';

const loud = () => new Float32Array(320).fill(0.2);
const quiet = () => new Float32Array(320);
const tick = () => new Promise((r) => setImmediate(r));

function rig({ transcripts = [], openFails = false } = {}) {
  let fails = openFails;
  const log = { fed: [], warm: 0, wavs: [], texts: [], errors: [], states: [], opened: 0, closed: 0 };
  let onFrame = null;
  let recognizer = null;
  const Vosk = {
    async createModel() {
      return {
        KaldiRecognizer: class {
          constructor() { this.handlers = {}; recognizer = this; }
          on(ev, fn) { this.handlers[ev] = fn; }
          acceptWaveformFloat(buf) { log.fed.push(buf.length); }
          remove() {}
        },
        terminate() {}
      };
    }
  };
  const pending = [];
  const api = {
    voiceWarm: () => { log.warm++; },
    voiceTranscribe: (wav) => { log.wavs.push(wav); return new Promise((r) => pending.push(r)); }
  };
  const openAudio = async ({ onFrame: f }) => {
    if (fails) { const e = new Error('denied'); e.name = 'NotAllowedError'; throw e; }
    log.opened++; onFrame = f;
    return () => { log.closed++; onFrame = null; };
  };
  const l = createListener({
    api, Vosk, openAudio,
    onState: (s) => log.states.push(s),
    onText: (t) => log.texts.push(t),
    onError: (m) => log.errors.push(m)
  });
  const say = (partial) => recognizer.handlers.partialresult({ result: { partial } });
  const frames = (make, n) => { for (let i = 0; i < n; i++) onFrame && onFrame(make()); };
  const talk = () => { frames(loud, 10); frames(quiet, 40); };   // some speech, then a pause
  const answer = async (text) => { await tick(); pending.shift()({ text }); await tick(); };
  return { l, log, say, frames, talk, answer, transcripts, get micOpen() { return !!onFrame; }, setOpenFails: (v) => { fails = v; } };
}

test('her name starts a recording; Whisper confirms it and the request is sent without the name', async () => {
  const r = rig();
  await r.l.start({ deviceId: '', wakeWords: true });
  assert.equal(r.l.state, 'idle');
  r.frames(loud, 20);                      // "Hey Makise" being said
  r.say('hey ma keys');
  assert.equal(r.log.warm, 1);
  assert.equal(r.l.state, 'recording');
  r.talk();
  assert.equal(r.l.state, 'transcribing');
  assert.equal(r.log.wavs.length, 1);
  assert.ok(r.log.wavs[0].byteLength > 44 + 20 * 320 * 2, 'pre-roll (the name) is in the recording');
  await r.answer(' Hey Makise, what time is it?');
  assert.deepEqual(r.log.texts, ['what time is it?']);
  assert.equal(r.l.state, 'idle');
});

test('a false alarm is dropped quietly', async () => {
  const r = rig();
  await r.l.start({ deviceId: '', wakeWords: true });
  r.say('kristina');
  r.talk();
  await r.answer('I told my sister about it yesterday.');
  assert.deepEqual(r.log.texts, []);
  assert.deepEqual(r.log.errors, []);
  assert.equal(r.l.state, 'idle');
});

test('just her name, then the request after a pause', async () => {
  const r = rig();
  await r.l.start({ deviceId: '', wakeWords: true });
  r.say('ma kee say');
  r.talk();
  await r.answer('Makise.');
  assert.equal(r.l.state, 'recording');
  r.talk();
  await r.answer('Tell me a joke.');
  assert.deepEqual(r.log.texts, ['Tell me a joke.']);
});

test('just her name and then silence: nothing is sent', async () => {
  const r = rig();
  await r.l.start({ deviceId: '', wakeWords: true });
  r.say('christina');
  r.talk();
  await r.answer('Christina.');
  r.frames(quiet, 250);                    // 5 s
  assert.equal(r.l.state, 'idle');
  assert.equal(r.log.wavs.length, 1);
  assert.deepEqual(r.log.texts, []);
});

test('switching off while transcribing drops the result and closes the mic', async () => {
  const r = rig();
  await r.l.start({ deviceId: '', wakeWords: true });
  r.say('hey ma keys');
  r.talk();
  r.l.stop();
  assert.equal(r.l.state, 'off');
  assert.equal(r.micOpen, false);
  await r.answer('Hey Makise, open my notes.');
  assert.deepEqual(r.log.texts, []);
});

test('while she is speaking her name is ignored', async () => {
  const r = rig();
  await r.l.start({ deviceId: '', wakeWords: true });
  r.l.pause();
  r.say('hey ma keys');
  assert.equal(r.l.state, 'idle');
  r.l.resume();
  r.say('hey ma keys');
  assert.equal(r.l.state, 'recording');
});

test('push-to-talk with name listening off opens the mic only for the request', async () => {
  const r = rig();
  await r.l.start({ deviceId: '', wakeWords: false });
  assert.equal(r.micOpen, false);
  assert.equal(r.l.state, 'off');
  await r.l.pushToTalk();
  assert.equal(r.l.state, 'recording');
  r.talk();
  await r.answer('What is on my clipboard?');
  assert.deepEqual(r.log.texts, ['What is on my clipboard?']);
  assert.equal(r.micOpen, false);
  assert.equal(r.l.state, 'off');
});

test('push-to-talk that hears nothing says so', async () => {
  const r = rig();
  await r.l.start({ deviceId: '', wakeWords: false });
  await r.l.pushToTalk();
  r.talk();
  await r.answer('');
  assert.deepEqual(r.log.errors, ["I didn't catch that."]);
});

test('a blocked microphone is a plain error and the listener stops', async () => {
  const r = rig({ openFails: true });
  await r.l.start({ deviceId: '', wakeWords: true });
  assert.equal(r.l.state, 'off');
  assert.equal(r.log.errors.length, 1);
  assert.match(r.log.errors[0], /Privacy & security > Microphone/);
});

test('silence is not sent to the wake-word listener', async () => {
  const r = rig();
  await r.l.start({ deviceId: '', wakeWords: true });
  r.frames(quiet, 500);                    // 10 s of a quiet room
  assert.deepEqual(r.log.fed, []);
});

test('sound reaches the wake-word listener in 100 ms batches, with the moment before it', async () => {
  const r = rig();
  await r.l.start({ deviceId: '', wakeWords: true });
  r.frames(quiet, 50);
  r.frames(loud, 10);
  const total = r.log.fed.reduce((a, b) => a + b, 0);
  assert.ok(r.log.fed.every((n) => n === 5 * 320), 'batches of 5 frames');
  assert.ok(total >= (10 + 10) * 320, 'includes lead-in before the sound');
  r.frames(quiet, 100);                    // talking stopped: feeding stops after a while
  const after = r.log.fed.length;
  r.frames(quiet, 100);
  assert.equal(r.log.fed.length, after);
});

test('after a microphone error, push-to-talk tries the mic again (and name listening comes back)', async () => {
  const r = rig({ openFails: true });
  await r.l.start({ deviceId: '', wakeWords: true });
  assert.equal(r.log.errors.length, 1);
  r.setOpenFails(false);                   // plugged back in / allowed
  await r.l.pushToTalk();
  assert.equal(r.l.state, 'recording');
  r.talk();
  await r.answer('Hello there.');
  assert.deepEqual(r.log.texts, ['Hello there.']);
  assert.equal(r.l.state, 'idle');
  assert.equal(r.micOpen, true);
});

test('push-to-talk pressed again before any sound arrives does not get stuck', async () => {
  const r = rig();
  await r.l.start({ deviceId: '', wakeWords: false });
  await r.l.pushToTalk();
  await r.l.pushToTalk();                  // no audio frame has arrived yet
  await tick();
  assert.deepEqual(r.log.errors, ["I didn't hear anything."]);
  assert.equal(r.l.state, 'off');
  assert.equal(r.micOpen, false);
});
