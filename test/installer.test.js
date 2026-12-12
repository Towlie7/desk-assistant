const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const { createVoiceInstaller, silentWav, SPEECH_KIND } = require('../voice/installer.js');

const TAR = 'C:\\Windows\\System32\\tar.exe';
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

// Real tiny zips, built once, so unpacking is tested for real.
const fixtures = fs.mkdtempSync(path.join(os.tmpdir(), 'voice-fx-'));
function zipOf(name, files) {
  const src = path.join(fixtures, name + '-src');
  for (const [rel, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(src, rel)), { recursive: true });
    fs.writeFileSync(path.join(src, rel), body);
  }
  const out = path.join(fixtures, name + '.zip');
  execFileSync(TAR, ['-a', '-cf', out, '-C', src, Object.keys(files)[0].split('/')[0]]);
  return fs.readFileSync(out);
}
const BIN = zipOf('bin', { 'Release/whisper-server.exe': 'exe', 'Release/ggml.dll': 'dll' });
const MODEL = Buffer.from('model-bytes-'.repeat(1000));
const VOSK = zipOf('vosk', { 'vosk-model-small-en-us-0.15/README': 'readme', 'vosk-model-small-en-us-0.15/am/final.mdl': 'mdl' });
const BODIES = { 'https://x/bin.zip': BIN, 'https://x/model.bin': MODEL, 'https://x/vosk.zip': VOSK };
const item = (id, label, url, file, unpack, body) => ({ id, label, url, file, unpack, size: body.length, sha256: sha(body) });
const CATALOG = {
  cpu: [
    item('whisper-bin-cpu', 'Whisper program', 'https://x/bin.zip', 'whisper-cpu', 'zip', BIN),
    item('whisper-model-cpu', 'Whisper model', 'https://x/model.bin', 'model.bin', 'none', MODEL),
    item('vosk-model', 'Wake-word model', 'https://x/vosk.zip', 'vosk', 'zip-to-targz', VOSK)
  ],
  gpu: []
};

function makeFetch(overrides = {}) {
  const calls = [];
  const f = async (url, opts = {}) => {
    calls.push(url);
    if (overrides[url]) return overrides[url](opts);
    return new Response(BODIES[url]);
  };
  f.calls = calls;
  return f;
}

let dir;
beforeEach(() => { dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'voice-inst-')), 'Makise Voice'); });
const okSelfTest = async () => {};

test('install downloads, checks and unpacks everything, then reports ready', async () => {
  const progress = [];
  const inst = createVoiceInstaller({ dir, fetch: makeFetch(), catalog: CATALOG, runSelfTest: okSelfTest });
  assert.equal(inst.status().state, 'none');
  await inst.install('cpu', (p) => progress.push(p));
  const s = inst.status();
  assert.equal(s.state, 'ready');
  assert.equal(s.engine, 'cpu');
  assert.equal(s.serverExe, path.join(dir, 'whisper-cpu', 'Release', 'whisper-server.exe'));
  assert.equal(s.modelPath, path.join(dir, 'model.bin'));
  assert.ok(fs.existsSync(s.serverExe));
  assert.ok(fs.existsSync(path.join(dir, 'vosk', 'model.tar.gz')));
  assert.ok(fs.existsSync(path.join(dir, 'installed.json')));
  assert.equal(progress.at(-1).overall, 1);
  // a fresh installer object finds the install on disk
  assert.equal(createVoiceInstaller({ dir, fetch: makeFetch(), catalog: CATALOG, runSelfTest: okSelfTest }).status().state, 'ready');
});

test('a wrong checksum is a problem and leaves nothing half-done', async () => {
  const bad = { ...CATALOG, cpu: CATALOG.cpu.map((i) => i.id === 'whisper-model-cpu' ? { ...i, sha256: '0'.repeat(64) } : i) };
  const inst = createVoiceInstaller({ dir, fetch: makeFetch(), catalog: bad, runSelfTest: okSelfTest });
  await assert.rejects(inst.install('cpu', () => {}), /Whisper model/);
  assert.equal(inst.status().state, 'problem');
  assert.match(inst.status().message, /Whisper model/);
  assert.ok(!fs.existsSync(path.join(dir, 'installed.json')));
  assert.deepEqual(fs.readdirSync(path.join(dir, 'downloads')).filter((f) => f.endsWith('.part')), []);
});

test('retrying skips files that already passed their check', async () => {
  let fail = true;
  const fetch1 = makeFetch({ 'https://x/vosk.zip': async () => { if (fail) throw new Error('network down'); return new Response(VOSK); } });
  const inst = createVoiceInstaller({ dir, fetch: fetch1, catalog: CATALOG, runSelfTest: okSelfTest });
  await assert.rejects(inst.install('cpu', () => {}), /network down/);
  assert.equal(inst.status().state, 'problem');
  fail = false;
  const fetch2 = makeFetch();
  const inst2 = createVoiceInstaller({ dir, fetch: fetch2, catalog: CATALOG, runSelfTest: okSelfTest });
  await inst2.install('cpu', () => {});
  assert.deepEqual(fetch2.calls, ['https://x/vosk.zip']);
  assert.equal(inst2.status().state, 'ready');
});

test('a connection that drops mid-file is a problem, and a retry succeeds', async () => {
  let drop = true;
  const dropping = () => new Response(new ReadableStream({
    start(c) { c.enqueue(MODEL.subarray(0, 100)); c.error(new Error('connection reset')); }
  }));
  const fetch1 = makeFetch({ 'https://x/model.bin': async () => drop ? dropping() : new Response(MODEL) });
  const inst = createVoiceInstaller({ dir, fetch: fetch1, catalog: CATALOG, runSelfTest: okSelfTest });
  await assert.rejects(inst.install('cpu', () => {}), /connection reset/);
  assert.equal(inst.status().state, 'problem');
  drop = false;
  await inst.install('cpu', () => {});
  assert.equal(inst.status().state, 'ready');
});

test('cancel stops the download and cleans up', async () => {
  const hanging = (opts) => new Response(new ReadableStream({
    start(c) {
      c.enqueue(MODEL.subarray(0, 10));
      opts.signal.addEventListener('abort', () => c.error(new DOMException('aborted', 'AbortError')));
    }
  }));
  let started;
  const begun = new Promise((r) => { started = r; });
  const inst = createVoiceInstaller({ dir, fetch: makeFetch({ 'https://x/model.bin': async (o) => { started(); return hanging(o); } }), catalog: CATALOG, runSelfTest: okSelfTest });
  const p = inst.install('cpu', () => {});
  await begun;
  assert.equal(inst.status().state, 'installing');
  inst.cancel();
  await assert.rejects(p, /cancelled/);
  assert.equal(inst.status().state, 'none');
  assert.deepEqual(fs.readdirSync(path.join(dir, 'downloads')).filter((f) => f.endsWith('.part')), []);
});

test('a failed self-test is a problem, keeps the files, and is not ready', async () => {
  const inst = createVoiceInstaller({ dir, fetch: makeFetch(), catalog: CATALOG, runSelfTest: async () => { throw new Error('GPU not supported'); } });
  await assert.rejects(inst.install('cpu', () => {}), /GPU not supported/);
  assert.equal(inst.status().state, 'problem');
  assert.match(inst.status().message, /GPU not supported/);
  assert.ok(fs.existsSync(path.join(dir, 'model.bin')));
});

test('switching engines removes the other engine\'s files', async () => {
  const GPU_BIN = zipOf('gbin', { 'Release/whisper-server.exe': 'gpu-exe' });
  const GPU_MODEL = Buffer.from('gpu-model');
  const bodies = { ...BODIES, 'https://x/gbin.zip': GPU_BIN, 'https://x/gmodel.bin': GPU_MODEL };
  const fetch = async (url) => new Response(bodies[url]);
  const both = {
    cpu: CATALOG.cpu,
    gpu: [
      item('whisper-bin-gpu', 'GPU program', 'https://x/gbin.zip', 'whisper-gpu', 'zip', GPU_BIN),
      item('whisper-model-gpu', 'GPU model', 'https://x/gmodel.bin', 'gmodel.bin', 'none', GPU_MODEL),
      CATALOG.cpu[2]
    ]
  };
  const inst = createVoiceInstaller({ dir, fetch, catalog: both, runSelfTest: okSelfTest });
  await inst.install('cpu', () => {});
  await inst.install('gpu', () => {});
  assert.equal(inst.status().engine, 'gpu');
  assert.ok(!fs.existsSync(path.join(dir, 'whisper-cpu')));
  assert.ok(!fs.existsSync(path.join(dir, 'model.bin')));
  assert.ok(fs.existsSync(path.join(dir, 'vosk', 'model.tar.gz')));
});

test('remove deletes the voice folder but nothing around it', async () => {
  const parent = path.dirname(dir);
  fs.writeFileSync(path.join(parent, 'keep.txt'), 'mine');
  const inst = createVoiceInstaller({ dir, fetch: makeFetch(), catalog: CATALOG, runSelfTest: okSelfTest });
  await inst.install('cpu', () => {});
  await inst.remove();
  assert.ok(!fs.existsSync(dir));
  assert.ok(fs.existsSync(path.join(parent, 'keep.txt')));
  assert.equal(inst.status().state, 'none');
});

test('move puts the files in the new place and removes the old ones', async () => {
  const inst = createVoiceInstaller({ dir, fetch: makeFetch(), catalog: CATALOG, runSelfTest: okSelfTest });
  await inst.install('cpu', () => {});
  const newDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'voice-new-')), 'Makise Voice');
  await inst.move(newDir, () => {});
  assert.ok(!fs.existsSync(dir));
  const s = inst.status();
  assert.equal(s.state, 'ready');
  assert.equal(s.dir, newDir);
  assert.ok(fs.existsSync(s.serverExe));
  assert.ok(s.serverExe.startsWith(newDir));
});

test('move works across drives (copy, then delete the old folder)', { skip: !fs.existsSync('H:\\') }, async () => {
  const inst = createVoiceInstaller({ dir, fetch: makeFetch(), catalog: CATALOG, runSelfTest: okSelfTest });
  await inst.install('cpu', () => {});
  const base = fs.mkdtempSync(path.join(__dirname, '..', '.superpowers', 'move-'));
  try {
    const newDir = path.join(base, 'Makise Voice');
    await inst.move(newDir, () => {});
    assert.ok(!fs.existsSync(dir));
    assert.equal(inst.status().state, 'ready');
    assert.ok(fs.existsSync(inst.status().serverExe));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('a failing move leaves the old files intact', async () => {
  const inst = createVoiceInstaller({ dir, fetch: makeFetch(), catalog: CATALOG, runSelfTest: okSelfTest });
  await inst.install('cpu', () => {});
  const blocker = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'voice-blk-')), 'afile');
  fs.writeFileSync(blocker, 'x');                                    // a file where a folder is needed
  await assert.rejects(inst.move(path.join(blocker, 'Makise Voice'), () => {}));
  assert.equal(inst.status().state, 'ready');
  assert.equal(inst.status().dir, dir);
  assert.ok(fs.existsSync(inst.status().serverExe));
});

test('silentWav is a valid 16 kHz mono WAV of the right length', () => {
  const w = silentWav(1000);
  assert.equal(w.toString('ascii', 0, 4), 'RIFF');
  assert.equal(w.readUInt32LE(24), 16000);
  assert.equal(w.length, 44 + 32000);
});

// ---- review fixes

function bothEngines() {
  const GPU_BIN = zipOf('gbin2', { 'Release/whisper-server.exe': 'gpu-exe' });
  const GPU_MODEL = Buffer.from('gpu-model');
  const bodies = { ...BODIES, 'https://x/gbin.zip': GPU_BIN, 'https://x/gmodel.bin': GPU_MODEL };
  const calls = [];
  const fetch = async (url) => { calls.push(url); return new Response(bodies[url]); };
  fetch.calls = calls;
  const catalog = {
    cpu: CATALOG.cpu,
    gpu: [
      item('whisper-bin-gpu', 'GPU program', 'https://x/gbin.zip', 'whisper-gpu', 'zip', GPU_BIN),
      item('whisper-model-gpu', 'GPU model', 'https://x/gmodel.bin', 'gmodel.bin', 'none', GPU_MODEL),
      CATALOG.cpu[2]
    ]
  };
  return { fetch, catalog };
}

test('a full disk while saving a download is a plain problem, not a crash', async () => {
  const { Writable } = require('stream');
  const createWriteStream = () => new Writable({
    write(chunk, enc, cb) { const e = new Error('ENOSPC: no space left on device, write'); e.code = 'ENOSPC'; cb(e); }
  });
  const inst = createVoiceInstaller({ dir, fetch: makeFetch(), catalog: CATALOG, runSelfTest: okSelfTest, createWriteStream });
  await assert.rejects(inst.install('cpu', () => {}), /not enough (free )?disk space/i);
  assert.equal(inst.status().state, 'problem');
  assert.match(inst.status().message, /disk space/i);
});

test('a failed switch to the other engine keeps the working one, and does not fetch the shared model again', async () => {
  const { fetch, catalog } = bothEngines();
  const inst = createVoiceInstaller({
    dir, fetch, catalog,
    runSelfTest: async ({ engine }) => { if (engine === 'gpu') throw new Error('GPU not supported'); }
  });
  await inst.install('cpu', () => {});
  await assert.rejects(inst.install('gpu', () => {}), /GPU not supported/);
  const s = inst.status();
  assert.equal(s.state, 'ready');
  assert.equal(s.engine, 'cpu');
  assert.match(s.message, /GPU not supported/);
  assert.equal(fetch.calls.filter((u) => u === 'https://x/vosk.zip').length, 1);
});

test('cancel during the self-test stops it', async () => {
  let sawAbort = false;
  let inst;
  inst = createVoiceInstaller({
    dir, fetch: makeFetch(), catalog: CATALOG,
    runSelfTest: ({ signal }) => new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => { sawAbort = true; reject(new Error('stopped')); });
      setImmediate(() => inst.cancel());
    })
  });
  await assert.rejects(inst.install('cpu', () => {}), /cancelled/);
  assert.ok(sawAbort);
  assert.equal(inst.status().state, 'none');
});

test('move waits out a folder that is still briefly locked', { skip: process.platform !== 'win32' }, async () => {
  const inst = createVoiceInstaller({ dir, fetch: makeFetch(), catalog: CATALOG, runSelfTest: okSelfTest });
  await inst.install('cpu', () => {});
  const fd = fs.openSync(path.join(dir, 'model.bin'), 'r');     // like a server that is still exiting
  setTimeout(() => fs.closeSync(fd), 400);
  const to = path.join(path.dirname(dir), 'elsewhere', 'Makise Voice');
  await inst.move(to, () => {});
  assert.ok(fs.existsSync(path.join(to, 'model.bin')));
  assert.ok(!fs.existsSync(dir));
});

// ---- the natural voice ("Makise Speech"): the same installer, another kind of download

const SPEECH_BODIES = {
  'https://s/gpu.onnx': Buffer.from('gpu-onnx'), 'https://s/cpu.onnx': Buffer.from('cpu-onnx'),
  'https://s/af_heart.bin': Buffer.from('heart'), 'https://s/bf_emma.bin': Buffer.from('emma')
};
function speechSetup() {
  const fetch = async (url) => { fetch.calls.push(url); return new Response(SPEECH_BODIES[url]); };
  fetch.calls = [];
  const it = (id, file) => item(id, id, 'https://s/' + path.basename(file), file, 'none', SPEECH_BODIES['https://s/' + path.basename(file)]);
  const voices = [it('voice-af_heart', 'voices/af_heart.bin'), it('voice-bf_emma', 'voices/bf_emma.bin')];
  const catalog = { gpu: [it('speech-model-gpu', 'gpu.onnx'), ...voices], cpu: [it('speech-model-cpu', 'cpu.onnx'), ...voices] };
  const sdir = path.join(path.dirname(dir), 'Makise Speech');
  return { fetch, sdir, inst: createVoiceInstaller({ dir: sdir, fetch, catalog, runSelfTest: okSelfTest, kind: SPEECH_KIND }) };
}

test('speech kind: install puts model and voices in place and lists the voices', async () => {
  const { inst, sdir } = speechSetup();
  await inst.install('cpu', () => {});
  const s = inst.status();
  assert.equal(s.state, 'ready');
  assert.equal(s.engine, 'cpu');
  assert.equal(s.modelFile, 'cpu.onnx');
  assert.equal(s.modelPath, path.join(sdir, 'cpu.onnx'));
  assert.deepEqual(s.voices, ['af_heart', 'bf_emma']);
  assert.equal(fs.readFileSync(path.join(sdir, 'voices', 'bf_emma.bin'), 'utf8'), 'emma');
});

test('speech kind: a missing voice file means not installed', async () => {
  const { inst, sdir } = speechSetup();
  await inst.install('cpu', () => {});
  fs.rmSync(path.join(sdir, 'voices', 'af_heart.bin'));
  assert.equal(inst.status().state, 'none');
});

test('switching speech engines keeps the shared voices', async () => {
  const { inst, sdir, fetch } = speechSetup();
  await inst.install('cpu', () => {});
  fetch.calls.length = 0;
  await inst.install('gpu', () => {});
  assert.deepEqual(fetch.calls, ['https://s/gpu.onnx']);
  assert.equal(inst.status().engine, 'gpu');
  assert.ok(!fs.existsSync(path.join(sdir, 'cpu.onnx')));
  assert.deepEqual(inst.status().voices, ['af_heart', 'bf_emma']);
});

test('move names the right folder when one is already there', async () => {
  const { inst, sdir } = speechSetup();
  await inst.install('cpu', () => {});
  const taken = path.join(path.dirname(sdir), 'other', 'Makise Speech');
  fs.mkdirSync(taken, { recursive: true });
  await assert.rejects(inst.move(taken, () => {}), /"Makise Speech"/);
  assert.equal(inst.status().state, 'ready');
});

test('remove leaves files that are not ours, in both kinds', async () => {
  const { inst, sdir } = speechSetup();
  fs.mkdirSync(path.join(sdir, 'voices'), { recursive: true });
  fs.writeFileSync(path.join(sdir, 'my recording.wav'), 'mine');
  fs.writeFileSync(path.join(sdir, 'voices', 'mine.txt'), 'mine');
  await inst.install('cpu', () => {});
  await inst.remove();
  assert.deepEqual(fs.readdirSync(sdir).sort(), ['my recording.wav', 'voices']);
  assert.deepEqual(fs.readdirSync(path.join(sdir, 'voices')), ['mine.txt']);
  assert.equal(inst.status().state, 'none');

  const v = createVoiceInstaller({ dir, fetch: makeFetch(), catalog: CATALOG, runSelfTest: okSelfTest });
  await v.install('cpu', () => {});
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'mine');
  await v.remove();
  assert.deepEqual(fs.readdirSync(dir), ['notes.txt']);
});

test('while switching engines, status still lists what works now', async () => {
  const { inst } = speechSetup();
  await inst.install('cpu', () => {});
  const run = inst.install('gpu', () => {});
  const s = inst.status();
  assert.equal(s.state, 'installing');
  assert.equal(s.engine, 'cpu');
  assert.deepEqual(s.voices, ['af_heart', 'bf_emma']);
  await run;
  assert.equal(inst.status().engine, 'gpu');
});
