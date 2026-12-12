// Her page's side of the voice engine: starts the worker that runs it (worker.js) when first needed, passes it
// sentences, and stops it after a while without any, which frees its memory.

export function createSpeechEngine({ makeWorker, idleMs = 600000 }) {
  let worker = null, loaded = null, opts = null, ready = false;   // loaded: { promise, resolve, reject } of the current worker
  let nextId = 1, idleTimer = 0;
  const waiting = new Map();                       // id -> { resolve, reject }

  function rejectWaiting(err) {
    const all = [...waiting.values()];
    waiting.clear();
    for (const w of all) w.reject(err);
  }
  function shutDown(err) {
    clearTimeout(idleTimer);
    if (!worker) return;
    worker.onmessage = worker.onerror = null;
    worker.terminate();
    worker = null;
    ready = false;
    loaded.reject(err);
    loaded = null;
    rejectWaiting(err);
  }
  function restIfIdle() {
    clearTimeout(idleTimer);
    if (waiting.size) return;
    idleTimer = setTimeout(() => shutDown(new Error('cancelled')), idleMs);
    if (idleTimer.unref) idleTimer.unref();        // in tests: do not keep the process alive for it
  }

  function start() {
    const w = worker = makeWorker();
    const l = loaded = {};
    l.promise = new Promise((resolve, reject) => { l.resolve = resolve; l.reject = reject; });
    l.promise.catch(() => {});                     // whoever waits for it handles it
    w.onerror = (e) => shutDown(new Error((e && e.message) || 'the voice engine stopped'));
    w.onmessage = ({ data }) => {
      if (data.type === 'ready') { ready = true; l.resolve(); restIfIdle(); return; }
      if (data.type === 'error') { shutDown(new Error(data.message)); return; }
      const req = waiting.get(data.id);
      if (!req) return;                            // cancelled meanwhile
      waiting.delete(data.id);
      if (data.type === 'done') req.resolve(data.result);
      else {
        req.reject(new Error(data.message));
        // After a graphics reset it would fail for good: start afresh next time. (healthy: only the text was at fault.)
        if (!data.healthy) { shutDown(new Error(data.message)); return; }
      }
      restIfIdle();
    };
    w.postMessage({ type: 'load', opts });
  }

  // Gets the engine ready. opts: { device: 'webgpu' | 'wasm', modelUrl, voicesUrl }.
  function warm(o) {
    if (worker && JSON.stringify(o) !== JSON.stringify(opts)) shutDown(new Error('cancelled'));
    opts = o;
    if (!worker) start();
    return loaded.promise;
  }

  // One sentence to { samples, sampleRate, phonemes, durations }, or null if there is nothing to say in it.
  function synth({ text, voice, speed }) {
    if (!opts) return Promise.reject(new Error('the voice engine is not set up'));
    if (!worker) start();
    clearTimeout(idleTimer);
    const id = nextId++;
    return new Promise((resolve, reject) => {
      waiting.set(id, { resolve, reject });
      worker.postMessage({ type: 'synth', id, text, voice, speed });   // the worker finishes loading first
    });
  }

  function cancelAll() {
    if (!waiting.size) return;
    worker.postMessage({ type: 'cancel' });
    rejectWaiting(new Error('cancelled'));
    restIfIdle();
  }

  return { warm, synth, cancelAll, stop: () => shutDown(new Error('cancelled')), get ready() { return ready; } };
}
