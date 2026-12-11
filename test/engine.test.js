const { test, mock, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('events');
const { createWhisperEngine } = require('../voice/engine.js');

afterEach(() => mock.timers.reset());

// A pretend whisper-server: spawn makes a child; fetch answers like the server would.
function rig({ upAfter = 0, inference, ping, onSpawn, onFindPort, slowExit = false, wait = async () => {}, requestTimeoutMs = 60000, pingTimeoutMs = 1000 } = {}) {
  const children = [];
  const killed = [];
  let pings = 0;
  const spawn = (exe, args) => {
    const c = new EventEmitter();
    c.pid = 1000 + children.length;
    c.exe = exe; c.args = args;
    c.stderr = new EventEmitter();
    c.alive = true;
    children.push(c);
    if (onSpawn) onSpawn(c);
    return c;
  };
  const kill = (c) => {
    killed.push(c.pid);
    const die = () => { if (c.alive) { c.alive = false; c.emit('exit', 1); } };
    if (slowExit) setTimeout(die, 30); else die();
  };
  const fetch = async (url, opts = {}) => {
    const live = children.at(-1);
    if (!live || !live.alive) throw new TypeError('fetch failed');
    if (!opts.method || opts.method === 'GET') {
      if (ping) return ping(live, opts);
      if (pings++ < upAfter) throw new TypeError('fetch failed');
      return new Response('ok');
    }
    return inference ? inference(live, opts) : Response.json({ text: ' Hello there.\n' });
  };
  const engine = createWhisperEngine({
    getPaths: () => ({ serverExe: 'C:\\v\\whisper-server.exe', modelPath: 'C:\\v\\model.bin', engine: 'gpu' }),
    spawn, fetch, kill,
    findPort: async () => { if (onFindPort) await onFindPort(engine); return 50123; },
    wait,
    idleMs: 600000,
    startTimeoutMs: 1000,
    requestTimeoutMs, pingTimeoutMs
  });
  return { engine, children, killed };
}

const WAV = Buffer.from('RIFF....WAVE');

test('transcribe on a cold engine starts the server once and returns the text', async () => {
  const { engine, children } = rig({ upAfter: 2 });
  assert.equal(engine.running, false);
  assert.equal(await engine.transcribe(WAV), 'Hello there.');
  assert.equal(children.length, 1);
  assert.equal(engine.running, true);
  const a = children[0].args;
  assert.deepEqual(a.slice(0, 2), ['-m', 'C:\\v\\model.bin']);
  assert.ok(a.includes('--port') && a.includes('50123') && a.includes('127.0.0.1'));
  assert.equal(a[a.indexOf('-l') + 1], 'en');
});

test('two warm calls at once start one server', async () => {
  const { engine, children } = rig({ upAfter: 3 });
  await Promise.all([engine.warm(), engine.warm()]);
  assert.equal(children.length, 1);
});

test('unloads after 10 idle minutes, and a request in time keeps it', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const { engine, killed } = rig();
  await engine.transcribe(WAV);
  mock.timers.tick(600000 - 1);
  await engine.transcribe(WAV);           // resets the timer
  mock.timers.tick(600000 - 1);
  assert.deepEqual(killed, []);
  assert.equal(engine.running, true);
  mock.timers.tick(1);
  assert.deepEqual(killed, [1000]);
  assert.equal(engine.running, false);
});

test('a crash during a request restarts the server once and retries', async () => {
  let first = true;
  const { engine, children } = rig({
    inference: (child) => {
      if (first) { first = false; child.alive = false; child.emit('exit', 3221225477); throw new TypeError('fetch failed'); }
      return Response.json({ text: ' Again.' });
    }
  });
  assert.equal(await engine.transcribe(WAV), 'Again.');
  assert.equal(children.length, 2);
});

test('a second crash gives up with a plain message', async () => {
  const { engine } = rig({
    inference: (child) => { child.alive = false; child.emit('exit', 1); throw new TypeError('fetch failed'); }
  });
  await assert.rejects(engine.transcribe(WAV), /Speech engine stopped unexpectedly/);
  assert.equal(engine.running, false);
});

test('a server that never answers is stopped and reported', async () => {
  const { engine, killed } = rig({ upAfter: Infinity });
  await assert.rejects(engine.warm(), /Speech engine did not start/);
  assert.deepEqual(killed, [1000]);
  assert.equal(engine.running, false);
});

test('a server that exits while starting is reported at once', async () => {
  const { engine } = rig({
    upAfter: Infinity,
    wait: () => new Promise((r) => setImmediate(r)),
    onSpawn: (c) => setImmediate(() => {
      c.stderr.emit('data', Buffer.from('ggml_cuda_init: no CUDA devices\n'));
      c.alive = false; c.emit('exit', 1);
    })
  });
  await assert.rejects(engine.warm(), /Speech engine did not start/);
  assert.match(engine.log(), /no CUDA devices/);
});

test('stop kills a running server', async () => {
  const { engine, killed } = rig();
  await engine.warm();
  engine.stop();
  assert.deepEqual(killed, [1000]);
  assert.equal(engine.running, false);
});

// Never answers until the request is aborted.
const hang = (opts) => new Promise((_, reject) => {
  if (opts.signal) opts.signal.addEventListener('abort', () => reject(opts.signal.reason || new Error('aborted')));
});

test('a request the server never answers is given up on, and the server restarted once', async () => {
  let first = true;
  const { engine, children, killed } = rig({
    requestTimeoutMs: 40,
    inference: (child, opts) => { if (first) { first = false; return hang(opts); } return Response.json({ text: ' Again.' }); }
  });
  assert.equal(await engine.transcribe(WAV), 'Again.');
  assert.equal(children.length, 2);
  assert.deepEqual(killed, [1000]);
});

test('a startup check that never answers counts as not started', async () => {
  const { engine } = rig({ pingTimeoutMs: 20, ping: (c, opts) => hang(opts) });
  await assert.rejects(engine.warm(), /Speech engine did not start/);
  assert.equal(engine.running, false);
});

test('a connection error seen before the exit still counts as a crash and is retried', async () => {
  let first = true;
  const { engine, children } = rig({
    inference: (child) => {
      if (first) { first = false; child.alive = false; setImmediate(() => child.emit('exit', 1)); throw new TypeError('fetch failed'); }
      return Response.json({ text: ' Again.' });
    }
  });
  assert.equal(await engine.transcribe(WAV), 'Again.');
  assert.equal(children.length, 2);
});

test('stop during a request does not start the server again', async () => {
  let eng;
  const r = rig({ inference: (child) => { eng.stop(); throw new TypeError('fetch failed'); } });
  eng = r.engine;
  await assert.rejects(r.engine.transcribe(WAV), /stopped/);
  assert.equal(r.children.length, 1);
  assert.equal(r.engine.running, false);
});

test('stop while the server is starting leaves nothing running', async () => {
  const r = rig({ onFindPort: (engine) => { engine.stop(); } });
  await assert.rejects(r.engine.warm(), /stopped/);
  assert.equal(r.children.filter((c) => c.alive).length, 0);
  assert.equal(r.engine.running, false);
});

test('stop resolves once the server has exited', async () => {
  const r = rig({ slowExit: true });
  await r.engine.warm();
  await r.engine.stop();
  assert.equal(r.children[0].alive, false);
});
