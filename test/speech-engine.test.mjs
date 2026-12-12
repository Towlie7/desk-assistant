import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSpeechEngine } from '../renderer/speech/engine.js';

const OPTS = { device: 'wasm', modelUrl: 'm', voicesUrl: 'v' };
const tick = () => new Promise((r) => setImmediate(r));

// A worker that answers when told to.
function setup(extra = {}) {
  const workers = [];
  const makeWorker = () => {
    const w = {
      posted: [], dead: false,
      postMessage(m) { w.posted.push(m); },
      terminate() { w.dead = true; },
      reply(data) { w.onmessage({ data }); },
      of(type) { return w.posted.filter((m) => m.type === type); }
    };
    workers.push(w);
    return w;
  };
  return { workers, engine: createSpeechEngine({ makeWorker, ...extra }) };
}
const result = (n) => ({ samples: new Float32Array(n), sampleRate: 24000, phonemes: ['a'], durations: [1] });

test('warm twice loads once', async () => {
  const { engine, workers } = setup();
  const a = engine.warm(OPTS), b = engine.warm(OPTS);
  assert.equal(workers.length, 1);
  assert.equal(workers[0].of('load').length, 1);
  workers[0].reply({ type: 'ready' });
  await a; await b;
});

test('warming with other files starts afresh', async () => {
  const { engine, workers } = setup();
  engine.warm(OPTS).catch(() => {});
  engine.warm({ ...OPTS, modelUrl: 'other' }).catch(() => {});
  await tick();
  assert.equal(workers.length, 2);
  assert.ok(workers[0].dead);
});

test('requests resolve in order', async () => {
  const { engine, workers } = setup();
  engine.warm(OPTS);
  const done = [];
  const p = ['one', 'two'].map((text) => engine.synth({ text, voice: 'af_heart', speed: 1 }).then((r) => done.push([text, r.samples.length])));
  workers[0].reply({ type: 'ready' });
  await tick();
  const ids = workers[0].of('synth').map((m) => m.id);
  assert.equal(ids.length, 2);
  workers[0].reply({ type: 'done', id: ids[0], result: result(1) });
  workers[0].reply({ type: 'done', id: ids[1], result: result(2) });
  await Promise.all(p);
  assert.deepEqual(done, [['one', 1], ['two', 2]]);
});

test('nothing to say resolves to null', async () => {
  const { engine, workers } = setup();
  engine.warm(OPTS);
  const p = engine.synth({ text: '😀', voice: 'v', speed: 1 });
  workers[0].reply({ type: 'ready' });
  await tick();
  workers[0].reply({ type: 'done', id: workers[0].of('synth')[0].id, result: null });
  assert.equal(await p, null);
});

test("cancelAll rejects waiting requests with 'cancelled', and late answers are ignored", async () => {
  const { engine, workers } = setup();
  engine.warm(OPTS);
  workers[0].reply({ type: 'ready' });
  const p = engine.synth({ text: 'one', voice: 'v', speed: 1 });
  await tick();
  engine.cancelAll();
  await assert.rejects(p, /cancelled/);
  workers[0].reply({ type: 'done', id: workers[0].of('synth')[0].id, result: result(1) });
  assert.equal(workers[0].of('cancel').length, 1);
  assert.equal(workers[0].dead, false);
});

test('a worker error rejects everything waiting and the next synth starts a new worker', async () => {
  const { engine, workers } = setup();
  engine.warm(OPTS);
  workers[0].reply({ type: 'ready' });
  const a = engine.synth({ text: 'one', voice: 'v', speed: 1 }), b = engine.synth({ text: 'two', voice: 'v', speed: 1 });
  await tick();
  workers[0].onerror({ message: 'device lost' });
  await assert.rejects(a, /device lost/);
  await assert.rejects(b, /device lost/);
  assert.ok(workers[0].dead);
  const c = engine.synth({ text: 'three', voice: 'v', speed: 1 });
  assert.equal(workers.length, 2);
  assert.deepEqual(workers[1].of('load')[0].opts, OPTS);
  workers[1].reply({ type: 'ready' });
  await tick();
  workers[1].reply({ type: 'done', id: workers[1].of('synth')[0].id, result: result(3) });
  assert.equal((await c).samples.length, 3);
});

test('a load that fails rejects warm and synth', async () => {
  const { engine, workers } = setup();
  const w = engine.warm(OPTS);
  const s = engine.synth({ text: 'one', voice: 'v', speed: 1 });
  workers[0].reply({ type: 'error', message: 'no adapter' });
  await assert.rejects(w, /no adapter/);
  await assert.rejects(s, /no adapter/);
});

test('one sentence it cannot speak rejects only itself', async () => {
  const { engine, workers } = setup();
  engine.warm(OPTS);
  workers[0].reply({ type: 'ready' });
  const a = engine.synth({ text: 'one', voice: 'v', speed: 1 }), b = engine.synth({ text: 'two', voice: 'v', speed: 1 });
  await tick();
  const [i, j] = workers[0].of('synth').map((m) => m.id);
  workers[0].reply({ type: 'failed', id: i, message: 'broken audio', healthy: true });
  workers[0].reply({ type: 'done', id: j, result: result(2) });
  await assert.rejects(a, /broken audio/);
  assert.equal((await b).samples.length, 2);
});

test('it stops after idleMs with nothing to do, not while working', async () => {
  const { engine, workers } = setup({ idleMs: 30 });
  engine.warm(OPTS);
  workers[0].reply({ type: 'ready' });
  const p = engine.synth({ text: 'one', voice: 'v', speed: 1 });
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(workers[0].dead, false);
  workers[0].reply({ type: 'done', id: workers[0].of('synth')[0].id, result: result(1) });
  await p;
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(workers[0].dead, true);
});

test('stop ends the worker and rejects what is waiting', async () => {
  const { engine, workers } = setup();
  const w = engine.warm(OPTS);
  engine.stop();
  await assert.rejects(w, /cancelled/);
  assert.ok(workers[0].dead);
});

test('after a failed sentence the next one gets a fresh engine', async () => {
  const { engine, workers } = setup();
  engine.warm(OPTS);
  workers[0].reply({ type: 'ready' });
  const a = engine.synth({ text: 'a', voice: 'v', speed: 1 });
  const b = engine.synth({ text: 'b', voice: 'v', speed: 1 });
  const id = workers[0].of('synth')[0].id;
  workers[0].reply({ type: 'failed', id, message: 'device lost' });
  await assert.rejects(a, /device lost/);
  await assert.rejects(b);
  assert.ok(workers[0].dead);
  assert.equal(engine.ready, false);
  engine.warm(OPTS);
  assert.equal(workers.length, 2);
});

test('text it cannot speak is no reason to restart', async () => {
  const { engine, workers } = setup();
  engine.warm(OPTS);
  assert.equal(engine.ready, false);
  workers[0].reply({ type: 'ready' });
  assert.equal(engine.ready, true);
  const a = engine.synth({ text: 'a', voice: 'v', speed: 1 });
  workers[0].reply({ type: 'failed', id: workers[0].of('synth')[0].id, message: 'only English', healthy: true });
  await assert.rejects(a, /only English/);
  assert.equal(workers[0].dead, false);
});
