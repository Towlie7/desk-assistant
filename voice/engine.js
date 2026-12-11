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

function createWhisperEngine({
  getPaths,
  spawn = childProcess.spawn,
  fetch = globalThis.fetch,
  kill = killTree,
  findPort = freePort,
  wait = (ms) => new Promise((r) => setTimeout(r, ms)),
  idleMs = 600000,
  startTimeoutMs = 30000
}) {
  let child = null;
  let port = 0;
  let ready = false;
  let starting = null;
  let idleTimer = null;
  let logText = '';

  const base = () => `http://127.0.0.1:${port}`;

  function resetIdle() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(stop, idleMs);
    if (idleTimer && idleTimer.unref) idleTimer.unref();
  }

  function stop() {
    clearTimeout(idleTimer);
    idleTimer = null;
    const c = child;
    child = null;
    ready = false;
    starting = null;
    if (c) kill(c);
  }

  async function start() {
    const { serverExe, modelPath, engine } = getPaths() || {};
    if (!serverExe || !modelPath) throw new Error('Voice input is not installed.');
    port = await findPort();
    const threads = Math.max(4, os.cpus().length - 4);
    const args = ['-m', modelPath, '--host', '127.0.0.1', '--port', String(port), '-l', 'en', '-t', String(threads)];
    if (engine === 'cpu') args.push('-ng');
    logText = '';
    const c = spawn(serverExe, args, { cwd: path.dirname(serverExe), windowsHide: true });
    child = c;
    let exited = false;
    const onLog = (d) => { logText = (logText + d.toString()).slice(-8000); };
    if (c.stderr) c.stderr.on('data', onLog);
    if (c.stdout) c.stdout.on('data', onLog);
    c.on('exit', () => { exited = true; if (child === c) { child = null; ready = false; } });
    c.on('error', (err) => { exited = true; onLog(String(err && err.message)); if (child === c) { child = null; ready = false; } });

    const tries = Math.max(1, Math.ceil(startTimeoutMs / 250));
    for (let i = 0; i < tries; i++) {
      if (exited) break;
      try {
        const res = await fetch(base() + '/', { method: 'GET' });
        if (res.ok && !exited) { ready = true; resetIdle(); return; }
      } catch { /* not listening yet */ }
      await wait(250);
    }
    if (child === c) stop();
    throw new Error('Speech engine did not start.');
  }

  function warm() {
    if (ready && child) { resetIdle(); return Promise.resolve(); }
    if (!starting) starting = start().finally(() => { starting = null; });
    return starting;
  }

  async function request(wav) {
    const form = new FormData();
    form.append('file', new Blob([wav], { type: 'audio/wav' }), 'speech.wav');
    form.append('response_format', 'json');
    form.append('prompt', PROMPT);
    const res = await fetch(base() + '/inference', { method: 'POST', body: form });
    if (!res.ok) throw new Error(`Speech engine error (HTTP ${res.status}).`);
    const data = await res.json();
    return String(data.text || '').trim();
  }

  async function transcribe(wav) {
    for (let attempt = 0; attempt < 2; attempt++) {
      await warm();
      const c = child;
      try {
        const text = await request(wav);
        resetIdle();
        return text;
      } catch (err) {
        const died = !child || child !== c;
        if (!died) throw err;            // the server is fine; the request itself failed
        if (attempt === 1) break;        // it died twice: give up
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
