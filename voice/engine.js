// Runs whisper-server.exe (the speech-to-text engine) only while it is needed: it starts on the first request
// (or as soon as she hears her name), and is stopped after idleMs without a request so it holds no GPU memory.

const os = require('os');
const net = require('net');
const path = require('path');
const childProcess = require('child_process');

const PROMPT = 'Makise, Christina.';   // helps Whisper spell her names

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
  });
}

// Whole process tree: the GPU build's worker threads must not outlive it.
function killTree(child) {
  try { childProcess.execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {}); }
  catch { try { child.kill(); } catch { /* already gone */ } }
}

// The server answered, but with an error: it is running, so restarting it would not help.
class ServerReplyError extends Error {}

function createWhisperEngine({
  getPaths,
  spawn = childProcess.spawn,
  fetch = globalThis.fetch,
  kill = killTree,
  findPort = freePort,
  wait = (ms) => new Promise((r) => setTimeout(r, ms)),
  idleMs = 600000,
  startTimeoutMs = 30000,
  requestTimeoutMs = 60000,   // a 20 s recording takes a few seconds even on the CPU build
  pingTimeoutMs = 1000,
  stopWaitMs = 5000
}) {
  let child = null;
  let port = 0;
  let ready = false;
  let starting = null;
  let idleTimer = null;
  let logText = '';
  let gen = 0;                // bumped by stop(): work begun before it must not start the server again
  const gone = new WeakSet(); // children that have exited

  const base = () => `http://127.0.0.1:${port}`;
  const stoppedError = () => new Error('Speech engine was stopped.');

  function resetIdle() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(stop, idleMs);
    if (idleTimer && idleTimer.unref) idleTimer.unref();
  }

  // Kills one server and resolves once it has exited (or after stopWaitMs), so its files can be moved or deleted.
  function killAndWait(c) {
    if (!c) return Promise.resolve();
    const exited = new Promise((resolve) => {
      if (gone.has(c)) return resolve();
      c.once('exit', resolve);
      const t = setTimeout(resolve, stopWaitMs);
      if (t.unref) t.unref();
    });
    if (child === c) { child = null; ready = false; }
    kill(c);
    return exited;
  }

  function stop() {
    gen++;
    clearTimeout(idleTimer);
    idleTimer = null;
    const c = child;
    child = null;
    ready = false;
    starting = null;
    return killAndWait(c);
  }

  async function start() {
    const g = gen;
    const { serverExe, modelPath, engine } = getPaths() || {};
    if (!serverExe || !modelPath) throw new Error('Voice input is not installed.');
    port = await findPort();
    if (g !== gen) throw stoppedError();
    const threads = Math.max(4, os.cpus().length - 4);
    const args = ['-m', modelPath, '--host', '127.0.0.1', '--port', String(port), '-l', 'en', '-t', String(threads)];
    if (engine === 'cpu') args.push('-ng');
    logText = '';
    const c = spawn(serverExe, args, { cwd: path.dirname(serverExe), windowsHide: true });
    child = c;
    let exited = false;
    const onLog = (d) => { logText = (logText + d.toString()).slice(-8000); };
    const onGone = () => { exited = true; gone.add(c); if (child === c) { child = null; ready = false; } };
    if (c.stderr) c.stderr.on('data', onLog);
    if (c.stdout) c.stdout.on('data', onLog);
    c.on('exit', onGone);
    c.on('error', (err) => { onLog(String(err && err.message)); onGone(); });

    const until = Date.now() + startTimeoutMs;
    const tries = Math.max(1, Math.ceil(startTimeoutMs / 250));
    for (let i = 0; i < tries && Date.now() < until; i++) {
      if (exited) break;
      if (g !== gen) { killAndWait(c); throw stoppedError(); }
      try {
        const res = await fetch(base() + '/', { method: 'GET', signal: AbortSignal.timeout(pingTimeoutMs) });
        if (g !== gen) { killAndWait(c); throw stoppedError(); }
        if (res.ok && !exited) { ready = true; resetIdle(); return; }
      } catch (err) {
        if (g !== gen) { killAndWait(c); throw stoppedError(); }
        /* not listening yet */
      }
      await wait(250);
    }
    if (g !== gen) { killAndWait(c); throw stoppedError(); }
    killAndWait(c);
    throw new Error('Speech engine did not start.');
  }

  function warm() {
    if (ready && child) { resetIdle(); return Promise.resolve(); }
    if (!starting) {
      const p = start().finally(() => { if (starting === p) starting = null; });
      starting = p;
    }
    return starting;
  }

  async function request(wav) {
    const form = new FormData();
    form.append('file', new Blob([wav], { type: 'audio/wav' }), 'speech.wav');
    form.append('response_format', 'json');
    form.append('prompt', PROMPT);
    const res = await fetch(base() + '/inference', { method: 'POST', body: form, signal: AbortSignal.timeout(requestTimeoutMs) });
    if (!res.ok) throw new ServerReplyError(`Speech engine error (HTTP ${res.status}).`);
    const data = await res.json();
    return String(data.text || '').trim();
  }

  async function transcribe(wav) {
    const g = gen;
    for (let attempt = 0; attempt < 2; attempt++) {
      await warm();
      if (g !== gen) throw stoppedError();
      const c = child;
      try {
        const text = await request(wav);
        if (g !== gen) throw stoppedError();
        resetIdle();
        return text;
      } catch (err) {
        if (g !== gen) throw stoppedError();
        if (err instanceof ServerReplyError) throw err;   // it answered: the server is fine
        // No answer (connection dropped, crashed, or hung): replace the server and try once more.
        await killAndWait(c);
        if (g !== gen) throw stoppedError();
      }
    }
    stop();
    throw new Error('Speech engine stopped unexpectedly.');
  }

  return {
    warm, transcribe, stop,
    log: () => logText,
    get running() { return !!child; }
  };
}

module.exports = { createWhisperEngine };
