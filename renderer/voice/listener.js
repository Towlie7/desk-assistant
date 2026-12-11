// Her ears. Owns the microphone, listens for her name with Vosk (small, always on, runs here in the page),
// records the request, and has the main process's Whisper engine turn it into text.
//
// States reported through onState:
//   'off'           microphone closed
//   'idle'          microphone open, listening for her name
//   'recording'     recording a request
//   'transcribing'  turning the recording into text

import { VOSK_GRAMMAR, isWakeResult, matchWake } from './wake.js';
import { encodeWav } from './wav.js';
import { createEndpointer } from './endpoint.js';

const RATE = 16000;
const FRAME_MS = 20;
const PREROLL_FRAMES = 1500 / FRAME_MS;   // keep 1.5 s, so the name itself is in the recording
const FOLLOWUP_WAIT_MS = 5000;            // "Makise" ... how long to wait for the request
const MODEL_URL = 'app://local/voicedata/model.tar.gz';
const LEVEL = 0.01;          // RMS above this counts as sound (same as the endpointer)
const LEAD_FRAMES = 10;      // 200 ms before the sound starts goes to Vosk too
const HANG_FRAMES = 50;      // stop feeding Vosk after 1 s of quiet
const BATCH_FRAMES = 5;      // 100 ms per message to Vosk's worker
const level = (f) => { let s = 0; for (let i = 0; i < f.length; i++) s += f[i] * f[i]; return Math.sqrt(s / f.length); };
const MIC_ERROR = 'No microphone found, or Windows is blocking microphone access for desktop apps ' +
  '(Settings > Privacy & security > Microphone).';

// The real microphone: 16 kHz mono 20 ms frames through an AudioWorklet. Resolves to a function that closes it.
export async function openMicrophone({ deviceId, onFrame, onEnded }) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { deviceId: deviceId ? { exact: deviceId } : undefined, echoCancellation: true, noiseSuppression: true, autoGainControl: true }
  });
  let ctx;
  try {
    ctx = new AudioContext({ sampleRate: RATE });
    await ctx.audioWorklet.addModule(new URL('./pcm-worklet.js', import.meta.url));
  } catch (err) {
    stream.getTracks().forEach((t) => t.stop());
    if (ctx) ctx.close().catch(() => {});
    throw err;
  }
  const node = new AudioWorkletNode(ctx, 'pcm-frames');
  node.port.onmessage = (e) => onFrame(e.data);
  const silent = ctx.createGain();
  silent.gain.value = 0;
  ctx.createMediaStreamSource(stream).connect(node);
  node.connect(silent).connect(ctx.destination);   // keeps the graph running; nothing is heard
  for (const t of stream.getAudioTracks()) t.onended = onEnded;
  return () => {
    node.port.onmessage = null;
    stream.getTracks().forEach((t) => { t.onended = null; t.stop(); });
    ctx.close().catch(() => {});
  };
}

export function createListener({ api, onState, onText, onError, Vosk = globalThis.Vosk, openAudio = openMicrophone }) {
  let opts = null;           // { deviceId, wakeWords } while started
  let gen = 0;               // bumps on stop(): late results from before are dropped
  let closeAudio = null;
  let model = null, rec = null;
  let paused = false;
  let ring = [];
  let recording = null;      // { kind: 'wake' | 'followup' | 'ptt', frames, ep }
  let state = 'off';

  const setState = (s) => { if (s !== state) { state = s; onState(s); } };
  const restState = () => (closeAudio ? 'idle' : 'off');

  async function openMic() {
    if (closeAudio) return;
    const g = gen;
    const close = await openAudio({
      deviceId: opts.deviceId,
      onFrame: (f) => { if (g === gen) onFrame(f); },
      onEnded: () => { if (g === gen) fail(MIC_ERROR); }
    });
    if (g !== gen) { close(); return; }
    closeAudio = close;
  }

  function closeMic() {
    if (closeAudio) closeAudio();
    closeAudio = null;
    ring = [];
  }

  async function loadVosk() {
    if (!Vosk) throw new Error('The wake-word listener is missing.');
    if (!model) model = await Vosk.createModel(MODEL_URL);
    newRecognizer();
  }

  // A fresh recognizer forgets what it heard: used after every request.
  function newRecognizer() {
    voskActive = false; batch = [];
    if (rec) { try { rec.remove(); } catch { /* gone */ } }
    rec = null;
    if (!model || !opts || !opts.wakeWords) return;
    rec = new model.KaldiRecognizer(RATE, JSON.stringify(VOSK_GRAMMAR));
    rec.on('partialresult', (m) => { if (heard(m.result.partial)) begin('wake'); });
    rec.on('result', (m) => { if (heard(m.result.text)) begin('wake'); });
  }
  const heard = (text) => !paused && !recording && state === 'idle' && isWakeResult(text);

  function onFrame(frame) {
    ring.push(frame);
    if (ring.length > PREROLL_FRAMES) ring.shift();
    if (recording) {
      recording.frames.push(frame);
      const r = recording.ep.feed(frame);
      if (r === 'end' || r === 'max') finish();
      else if (r === 'timeout') giveUp();
      return;
    }
    if (rec && !paused && state === 'idle') feedVosk(frame);
  }

  // Vosk only hears the room while there is sound (plus the moment before it), in 100 ms batches:
  // in a quiet room it costs nothing.
  let voskActive = false, quietRun = 0, batch = [];
  function feedVosk(frame) {
    const loud = level(frame) > LEVEL;
    if (!voskActive) {
      if (!loud) return;
      voskActive = true;
      quietRun = 0;
      batch = ring.slice(-(LEAD_FRAMES + 1));   // ring already holds this frame
    } else {
      batch.push(frame);
      quietRun = loud ? 0 : quietRun + 1;
    }
    while (batch.length >= BATCH_FRAMES) {
      const chunk = new Float32Array(BATCH_FRAMES * frame.length);
      batch.splice(0, BATCH_FRAMES).forEach((f, i) => chunk.set(f, i * f.length));
      rec.acceptWaveformFloat(chunk, RATE);
    }
    if (quietRun >= HANG_FRAMES) { voskActive = false; batch = []; }
  }

  function begin(kind) {
    if (recording) return;
    api.voiceWarm();
    const pre = kind === 'wake' ? ring.slice() : [];
    const ep = createEndpointer({ frameMs: FRAME_MS, startTimeoutMs: kind === 'wake' ? Infinity : FOLLOWUP_WAIT_MS });
    for (const f of pre) ep.feed(f);   // the name was just said: the endpointer starts in speech
    recording = { kind, frames: pre, ep };
    setState('recording');
  }

  // Nobody spoke after "Makise" or the shortcut.
  function giveUp() {
    const kind = recording.kind;
    recording = null;
    afterRequest();
    if (kind === 'ptt') onError("I didn't hear anything.");
  }

  async function finish() {
    if (!recording.frames.length) { giveUp(); return; }   // stopped before any sound arrived
    const { kind, frames } = recording;
    recording = null;
    setState('transcribing');
    const samples = new Float32Array(frames.length * frames[0].length);
    frames.forEach((f, i) => samples.set(f, i * f.length));
    const g = gen;
    let res;
    try { res = await api.voiceTranscribe(encodeWav(samples, RATE)); }
    catch (err) { res = { error: err.message }; }
    if (g !== gen) return;                  // switched off meanwhile: drop it
    if (res.error) { afterRequest(); onError(res.error); return; }
    const text = String(res.text || '').trim();
    const m = matchWake(text);
    if (kind === 'wake') {
      if (!m.matched) { afterRequest(); return; }                        // a false alarm: ignore
      if (!m.rest) { newRecognizer(); begin('followup'); return; }       // just her name: wait for the request
      afterRequest(); onText(m.rest); return;
    }
    afterRequest();
    const said = m.matched ? m.rest : text;
    if (said) onText(said);
    else if (kind === 'ptt') onError("I didn't catch that.");
  }

  function afterRequest() {
    newRecognizer();
    if (!opts || !opts.wakeWords) closeMic();
    setState(restState());
  }

  // The mic failed: let it go, but keep the settings so the next push-to-talk tries again (no retry loop).
  function fail(message) {
    gen++;
    recording = null;
    closeMic();
    setState('off');
    onError(message);
  }

  return {
    async start(o) {
      stop();
      opts = { deviceId: o.deviceId || '', wakeWords: !!o.wakeWords };
      if (!opts.wakeWords) return;          // push-to-talk only: the mic opens per request
      const g = gen;
      try {
        await loadVosk();
        if (g !== gen) return;
        await openMic();
        if (g === gen && closeAudio) setState('idle');
      } catch (err) {
        if (g !== gen) return;
        fail(err && err.name === 'NotAllowedError' || err && err.name === 'NotFoundError' || err && err.name === 'OverconstrainedError'
          ? MIC_ERROR : 'Could not start listening: ' + (err && err.message || err));
      }
    },

    stop,

    async pushToTalk() {
      if (!opts) return;
      if (recording) { if (recording.kind !== 'wake') finish(); return; }   // pressed again: done talking
      if (state === 'transcribing') return;
      const g = gen;
      try { await openMic(); } catch { if (g === gen) fail(MIC_ERROR); return; }
      if (g !== gen) return;
      begin('ptt');
    },

    pause() { paused = true; },
    resume() { paused = false; },
    get state() { return state; }
  };

  function stop() {
    gen++;
    recording = null;
    if (rec) { try { rec.remove(); } catch { /* gone */ } rec = null; }
    if (model) { try { model.terminate(); } catch { /* gone */ } model = null; }
    closeMic();
    opts = null;
    setState('off');
  }
}
