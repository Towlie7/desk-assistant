// Speaks with the natural voice. It has the shape of window.speechSynthesis (speak, cancel, and utterances with
// onstart, onend and onerror), so the rest of her speaking code does not care which voice is in use.
//
// An utterance is { text, voice, rate, onstart, onend, onerror }. Its sentences are all asked for at once and
// played back to back as they arrive. If one cannot be made, what was already made is still heard, and then
// onerror gets { error, rest }, where rest is the text not spoken yet; anything queued after it is dropped.

import { splitSentences } from './sentences.js';
import { buildTimeline } from './shapes.js';

const SOON = 0.03;   // seconds ahead a sound is scheduled, so its start is not cut off

// The model leaves a good deal of silence around a sentence. Returns the part to play, and where it starts (seconds).
const BEFORE = 0.05, AFTER = 0.25, QUIET = 0.01;
function trimSilence(samples, rate) {
  let a = 0, b = samples.length;
  while (a < b && Math.abs(samples[a]) < QUIET) a++;
  if (a === b) return { samples, from: 0 };
  while (Math.abs(samples[b - 1]) < QUIET) b--;
  a = Math.max(0, a - Math.round(BEFORE * rate));
  b = Math.min(samples.length, b + Math.round(AFTER * rate));
  return { samples: samples.subarray(a, b), from: a / rate };
}

// The first words may take firstMs while the engine is still loading, and readyMs once it runs (a slow computer
// needs a while for a long sentence); later ones laterMs. A running engine that takes longer is stuck: it is stopped.
// audio: { now(), heard(), play(samples, rate, at, { onStart, onEnd }) -> { end, stop() } } (audio.js)
export function createNaturalSynth({ engine, audio, mouth, firstMs = 8000, readyMs = 20000, laterMs = 30000 }) {
  let run = null;   // everything since the last cancel: { queue, sounds, cues, nextAt, tail, any, over, stop }

  // Waits for one sentence, but not too long, nor after the run was cancelled.
  function inTime(r, made) {
    let timer;
    return Promise.race([made, r.over, new Promise((_, reject) => {
      const giveUp = () => { reject(new Error('the voice engine took too long')); if (engine.ready) engine.stop(); };
      if (r.any) { timer = setTimeout(giveUp, laterMs); return; }
      timer = setTimeout(() => {
        if (engine.ready) timer = setTimeout(giveUp, readyMs - firstMs); else giveUp();
      }, firstMs);
    })]).finally(() => clearTimeout(timer));
  }

  function cancel() {
    if (!run) return;
    const r = run;
    run = null;
    r.stop();
    for (const s of r.sounds) s.stop();
    engine.cancelAll();
    mouth.stop();
  }

  function speak(u) {
    const fresh = !run;
    if (fresh) run = { queue: [], sounds: new Set(), cues: [], nextAt: 0, tail: Promise.resolve(), any: false };
    if (fresh) { const r = run; r.over = new Promise((resolve) => { r.stop = resolve; }); }
    const parts = splitSentences(u.text).map((text) => {
      const made = engine.synth({ text, voice: u.voice, speed: u.rate });
      made.catch(() => {});                  // handled when its turn comes, or no longer wanted
      return { text, made };
    });
    run.queue.push({ u, parts });
    if (fresh) work(run);
  }

  // Plays one finished sentence after the one before it. Resolves when it has been heard.
  function schedule(r, sound, onStart) {
    const at = Math.max(audio.now() + SOON, r.nextAt);
    const { samples, from } = trimSilence(sound.samples, sound.sampleRate);
    return new Promise((resolve) => {
      const s = audio.play(samples, sound.sampleRate, at, {
        onStart: () => { if (run === r) onStart(); },
        onEnd: () => { r.sounds.delete(s); resolve(); }
      });
      r.sounds.add(s);
      r.nextAt = s.end;
      const cues = buildTimeline({ phonemes: sound.phonemes, durations: sound.durations, audioSeconds: sound.samples.length / sound.sampleRate });
      const t0 = at - from;                  // when the untrimmed sentence would have started
      r.cues = r.cues.filter((c) => c.end > audio.heard() - 1)
        .concat(cues.map((c) => ({ ...c, t: Math.max(at, c.t + t0), end: Math.min(s.end, c.end + t0) })).filter((c) => c.end > c.t));
      mouth.play(r.cues, audio.heard);
    });
  }

  async function work(r) {
    while (run === r && r.queue.length) {
      const { u, parts } = r.queue[0];
      let started = false, heard = r.tail;   // heard: resolves once everything so far has been heard
      const start = () => { if (!started) { started = true; u.onstart(); } };
      for (let i = 0; i < parts.length; i++) {
        let sound;
        try {
          sound = await inTime(r, parts[i].made);
        } catch (err) {
          await heard;
          if (run !== r) return;
          cancel();                          // the rest of the queue is the caller's to deal with
          u.onerror({ error: err.message, rest: parts.slice(i).map((p) => p.text).join(' ') });
          return;
        }
        if (run !== r) return;
        r.any = true;
        if (sound) heard = Promise.all([heard, schedule(r, sound, start)]);
      }
      r.tail = heard.then(() => {
        if (run !== r) return;
        start();                             // nothing in it could be said: it still starts and ends
        u.onend();
      });
      r.queue.shift();
    }
    await r.tail;
    if (run !== r) return;
    if (r.queue.length) return work(r);      // more was added while the last of it played
    run = null;
    mouth.stop();
  }

  return { speak, cancel };
}
