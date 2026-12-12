// Runs the voice model (Kokoro) away from her page's animation. Messages in: load, synth, cancel. Out: ready or
// error (the engine cannot be used), done or failed (one sentence).

import { createPronouncer, chunkPhonemes, soundsOf } from './pronounce.js';

const ORT = 'app://local/node_modules/onnxruntime-web/dist/';
const RATE = 24000, STYLE = 256, MAX_SOUNDS = 500;   // the model itself stops at 509
// These parts of the model run wrong or slowly on the graphics card, so they stay on the CPU (as in HeadTTS).
const ON_CPU = ['/encoder/text_encoder/lstm/LSTM', '/encoder/predictor/text_encoder/lstms.0/LSTM',
  '/encoder/predictor/text_encoder/lstms.2/LSTM', '/encoder/predictor/text_encoder/lstms.4/LSTM',
  '/encoder/predictor/lstm/LSTM', '/encoder/shared/LSTM'];

let ort, session, pronounce, voicesUrl;
const voices = new Map();
let queue = [], busy = false, ready = false;

async function read(url, what) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${what} could not be read`);
  return r.arrayBuffer();
}

async function load({ device, modelUrl, voicesUrl: v }) {
  voicesUrl = v;
  ort = await import(ORT + (device === 'webgpu' ? 'ort.webgpu.min.mjs' : 'ort.wasm.min.mjs'));
  ort.env.wasm.wasmPaths = ORT;
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.max(1, Math.min(8, Math.floor((navigator.hardwareConcurrency || 2) / 2))) : 1;
  ort.env.logLevel = 'error';
  const [model, p] = await Promise.all([
    read(modelUrl, 'the voice model'),
    createPronouncer({ dictionary: new URL('./vendor/headtts/en-us.txt', import.meta.url).href })
  ]);
  pronounce = p;
  session = await ort.InferenceSession.create(model, {
    executionProviders: [device === 'webgpu' ? { name: 'webgpu', forceCpuNodeNames: ON_CPU } : 'wasm'],
    logSeverityLevel: 3
  });
  await run([...'həlˈO.'], new Float32Array(STYLE), 1);   // the first run is slow: get it over with
}

async function style(voice) {
  if (!voices.has(voice)) voices.set(voice, new Float32Array(await read(`${voicesUrl}${encodeURIComponent(voice)}.bin`, 'the voice')));
  return voices.get(voice);
}

async function run(phonemes, styleRow, speed) {
  const ids = [0, ...phonemes.map((p) => pronounce.tokens[p]), 0];
  const out = await session.run({
    input_ids: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]),
    style: new ort.Tensor('float32', styleRow, [1, STYLE]),
    speed: new ort.Tensor('float32', [speed], [1])
  });
  return { samples: Float32Array.from(out.waveform.data), durations: Array.from(out.durations.data, Number) };
}

async function synth({ text, voice, speed }) {
  const all = soundsOf(pronounce, text);
  if (!all) return null;
  const table = await style(voice);
  const parts = [];
  for (const phonemes of chunkPhonemes(all, MAX_SOUNDS)) {
    const at = phonemes.length * STYLE;                  // the voice has one row per sentence length
    const r = await run(phonemes, table.slice(at, at + STYLE), speed);
    if (!r.samples.length || r.samples.some(Number.isNaN)) throw new Error('the voice engine made broken audio');
    parts.push({ ...r, phonemes: ['$', ...phonemes, '$'] });
  }
  const samples = new Float32Array(parts.reduce((n, p) => n + p.samples.length, 0));
  let n = 0;
  for (const p of parts) { samples.set(p.samples, n); n += p.samples.length; }
  return { samples, sampleRate: RATE, phonemes: parts.flatMap((p) => p.phonemes), durations: parts.flatMap((p) => p.durations) };
}

async function next() {
  if (busy || !ready) return;
  busy = true;
  while (queue.length) {
    const job = queue.shift();
    try {
      const result = await synth(job);
      postMessage({ type: 'done', id: job.id, result }, result ? [result.samples.buffer] : []);
    } catch (err) {
      postMessage({ type: 'failed', id: job.id, message: err.message || String(err), healthy: !!err.healthy });
    }
  }
  busy = false;
}

self.onmessage = async ({ data }) => {
  if (data.type === 'synth') { queue.push(data); next(); }
  else if (data.type === 'cancel') queue = [];
  else if (data.type === 'load') {
    try { await load(data.opts); ready = true; postMessage({ type: 'ready' }); next(); }
    catch (err) { postMessage({ type: 'error', message: err.message || String(err) }); }
  }
};
