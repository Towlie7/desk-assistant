// Downloads, checks and unpacks a set of files into one folder of its own, and removes or moves them again.
// Everything lives in that one folder, and removing deletes only what was put there. What differs between the
// two downloads (voice input in "Makise Voice", her natural voice in "Makise Speech") is in the two kinds below.
//
//   <dir>\downloads\<id>.part   a download in progress (deleted on failure or cancel)
//   <dir>\progress.json         ids of items already downloaded, checked and unpacked (for a retry)
//   <dir>\installed.json        written last: { engine, ... } with paths relative to <dir>

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { pipeline } = require('stream/promises');
const { Readable, Transform } = require('stream');

const TAR = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');   // Windows' own tar reads zip

function run(file, args, signal) {
  return new Promise((resolve, reject) => execFile(file, args, { windowsHide: true, signal }, (err, stdout, stderr) =>
    err ? reject(new Error((stderr || err.message).toString().trim())) : resolve(stdout)));
}

async function findFile(root, name) {
  for (const e of await fsp.readdir(root, { withFileTypes: true })) {
    const full = path.join(root, e.name);
    if (e.isFile() && e.name.toLowerCase() === name) return full;
    if (e.isDirectory()) { const f = await findFile(full, name); if (f) return f; }
  }
  return null;
}

async function folderSize(root) {
  let total = 0;
  for (const e of await fsp.readdir(root, { withFileTypes: true })) {
    const full = path.join(root, e.name);
    total += e.isDirectory() ? await folderSize(full) : (await fsp.stat(full)).size;
  }
  return total;
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const NO_SPACE = 'There is not enough free disk space for the voice files. Free some space or choose another install location, then try again.';
const plain = (err) => (err && err.code === 'ENOSPC') ? new Error(NO_SPACE) : err;

const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

// One second (or any length) of silence as a 16 kHz 16-bit mono WAV: the engine self-test.
function silentWav(ms) {
  const n = Math.round(16000 * ms / 1000);
  const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0, 'ascii'); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8, 'ascii');
  b.write('fmt ', 12, 'ascii'); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36, 'ascii'); b.writeUInt32LE(n * 2, 40);
  return b;
}

// Is there an NVIDIA card (so the fast GPU engine can be offered)?
function hasNvidiaGpu() {
  return run('nvidia-smi', ['-L']).then((out) => /GPU \d/.test(out), () => false);
}

// A kind says what a finished install looks like:
//   folder               the name of its folder, for messages
//   ready(dir, m)        what status() reports for manifest m, or null if files are missing
//   finish(dir, items)   the manifest fields to write once everything is unpacked
//   testArgs(dir, m)     what the self-test is given
const WHISPER_KIND = {
  folder: 'Makise Voice',
  ready(dir, m) {
    const s = { serverExe: path.join(dir, m.serverExe), modelPath: path.join(dir, m.modelFile), voskModel: path.join(dir, 'vosk', 'model.tar.gz') };
    return Object.values(s).every((f) => fs.existsSync(f)) ? s : null;
  },
  async finish(dir, items) {
    const bin = items.find((i) => i.unpack === 'zip');
    const model = items.find((i) => i.unpack === 'none');
    const serverExe = await findFile(path.join(dir, bin.file), 'whisper-server.exe');
    if (!serverExe) throw new Error('The speech engine download did not contain whisper-server.exe.');
    return { serverExe: path.relative(dir, serverExe), modelFile: model.file };
  },
  testArgs: (dir, m) => ({ serverExe: path.join(dir, m.serverExe), modelPath: path.join(dir, m.modelFile) })
};

const SPEECH_KIND = {
  folder: 'Makise Speech',
  ready(dir, m) {
    const modelPath = path.join(dir, m.modelFile);
    if (![modelPath, ...m.voices.map((v) => path.join(dir, 'voices', v + '.bin'))].every((f) => fs.existsSync(f))) return null;
    return { modelPath, modelFile: m.modelFile, voices: m.voices };
  },
  async finish(dir, items) {
    const isVoice = (i) => i.file.startsWith('voices/');
    return { modelFile: items.find((i) => !isVoice(i)).file, voices: items.filter(isVoice).map((i) => path.basename(i.file, '.bin')) };
  },
  testArgs: (dir, m) => ({ modelPath: path.join(dir, m.modelFile) })
};

function createVoiceInstaller({ dir, fetch, catalog, runSelfTest, kind = WHISPER_KIND, createWriteStream = fs.createWriteStream }) {
  let state = null;        // 'installing' | 'problem' | null (= work it out from the disk)
  let message = '';        // why the last install failed (also shown while an older install still works)
  let abort = null;

  function status() {
    const s = { state: 'none', engine: null, dir };
    const m = readJson(path.join(dir, 'installed.json'));
    // An older install keeps working while another engine is downloaded: say what it is.
    if (state === 'installing') return { ...s, ...(m && kind.ready(dir, m) ? { engine: m.engine, ...kind.ready(dir, m) } : {}), state };
    if (m && state !== 'problem') {
      const files = kind.ready(dir, m);
      if (files) return { ...s, state: 'ready', engine: m.engine, ...files, message };
    }
    if (state === 'problem') return { ...s, state, message };
    return s;
  }

  async function download(item, onBytes) {
    const downloads = path.join(dir, 'downloads');
    await fsp.mkdir(downloads, { recursive: true });
    const part = path.join(downloads, item.id + '.part');
    const hash = crypto.createHash('sha256');
    let size = 0;
    try {
      const res = await fetch(item.url, { signal: abort.signal });
      if (!res.ok) throw new Error(`Could not download the ${item.label} (HTTP ${res.status}).`);
      const count = new Transform({
        transform(chunk, enc, cb) { hash.update(chunk); size += chunk.length; onBytes(chunk.length); cb(null, chunk); }
      });
      await pipeline(Readable.fromWeb(res.body), count, createWriteStream(part), { signal: abort.signal });
      if (size !== item.size || hash.digest('hex') !== item.sha256) {
        throw new Error(`The ${item.label} download did not pass its check (it may be damaged or changed). Try again.`);
      }
      return part;
    } catch (err) {
      await fsp.rm(part, { force: true }).catch(() => {});
      throw plain(err);
    }
  }

  async function unpack(item, file) {
    const dest = path.join(dir, item.file);
    await fsp.rm(dest, { recursive: true, force: true });
    if (item.unpack === 'none') {
      await fsp.mkdir(path.dirname(dest), { recursive: true });
      await fsp.rename(file, dest);
      return;
    }
    if (item.unpack === 'zip') {
      await fsp.mkdir(dest, { recursive: true });
      await run(TAR, ['-xf', file, '-C', dest], abort.signal);
    } else {   // zip-to-targz
      const tmp = dest + '.tmp';
      await fsp.rm(tmp, { recursive: true, force: true });
      await fsp.mkdir(tmp, { recursive: true });
      await run(TAR, ['-xf', file, '-C', tmp], abort.signal);
      const top = (await fsp.readdir(tmp))[0];
      await fsp.mkdir(dest, { recursive: true });
      await run(TAR, ['-czf', path.join(dest, 'model.tar.gz'), '-C', tmp, top], abort.signal);
      await fsp.rm(tmp, { recursive: true, force: true });
    }
    await fsp.rm(file, { force: true });
  }

  async function install(engine, onProgress) {
    if (state === 'installing') throw new Error('Already installing.');
    const items = catalog[engine];
    if (!items) throw new Error('Unknown speech engine.');
    state = 'installing';
    message = '';
    abort = new AbortController();
    const progressFile = path.join(dir, 'progress.json');
    try {
      await fsp.mkdir(dir, { recursive: true });
      // A working install stays usable (installed.json is only replaced at the end) and lends its shared files.
      const before = readJson(path.join(dir, 'installed.json'));
      const done = new Set(readJson(progressFile) || []);
      if (before && catalog[before.engine]) {
        const have = new Set(catalog[before.engine].map((i) => i.file));
        for (const i of items) if (have.has(i.file) && fs.existsSync(path.join(dir, i.file))) done.add(i.id);
      }
      const total = items.reduce((n, i) => n + i.size, 0);
      let bytes = items.filter((i) => done.has(i.id)).reduce((n, i) => n + i.size, 0);
      const report = (step) => onProgress({ step, overall: Math.min(1, bytes / total) * 0.98 });
      for (const item of items) {
        if (done.has(item.id) && fs.existsSync(path.join(dir, item.file))) continue;
        let last = 0;
        const file = await download(item, (n) => {
          bytes += n;
          const now = Date.now();
          if (now - last > 200) { last = now; report(`Downloading the ${item.label}`); }
        });
        report(`Unpacking the ${item.label}`);
        await unpack(item, file);
        done.add(item.id);
        await fsp.writeFile(progressFile, JSON.stringify([...done]));
      }
      const manifest = await kind.finish(dir, items);
      onProgress({ step: 'Testing the speech engine', overall: 0.99 });
      await runSelfTest({ engine, ...kind.testArgs(dir, manifest), signal: abort.signal });
      if (abort.signal.aborted) throw new Error('cancelled');
      await fsp.writeFile(path.join(dir, 'installed.json'), JSON.stringify({ engine, ...manifest }, null, 2));
      await fsp.rm(progressFile, { force: true });
      await fsp.rm(path.join(dir, 'downloads'), { recursive: true, force: true });
      // Switched engines: the other engine's files are no longer needed.
      const keep = new Set(items.map((i) => i.file));
      for (const other of Object.values(catalog).flat()) {
        if (!keep.has(other.file)) await fsp.rm(path.join(dir, other.file), { recursive: true, force: true });
      }
      state = null;
      onProgress({ step: 'Ready', overall: 1 });
    } catch (err) {
      const cancelled = abort.signal.aborted;
      state = null;
      message = cancelled ? '' : err.message;
      // Nothing usable on disk: it's a problem. An older install that still works stays ready, with the message.
      if (!cancelled && status().state !== 'ready') state = 'problem';
      if (cancelled) throw new Error('cancelled');
      throw err;
    } finally {
      abort = null;
    }
  }

  function cancel() { if (abort) abort.abort(); }

  async function remove() {
    cancel();
    const rm = (f) => fsp.rm(path.join(dir, f), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    const items = Object.values(catalog).flat();
    await rm('installed.json');              // first: a removal that stops half-way is not a working install
    await rm('progress.json');
    for (const i of items) { await rm(i.file); await rm(i.file + '.tmp'); await rm(path.join('downloads', i.id + '.part')); }
    // Then the folders, unless something of the user's is in them.
    const folders = new Set(['downloads', ...items.map((i) => path.dirname(i.file)).filter((f) => f !== '.'), '.']);
    for (const f of folders) await fsp.rmdir(path.join(dir, f)).catch(() => {});
    state = null;
    message = '';
  }

  // Move an installed copy (or nothing yet) to newDir. The old folder is only deleted once the new one is complete.
  async function move(newDir, onProgress) {
    if (state === 'installing') throw new Error('Wait for the install to finish first.');
    if (path.resolve(newDir) === path.resolve(dir)) return;
    if (fs.existsSync(dir)) {
      await fsp.mkdir(path.dirname(newDir), { recursive: true });
      if (fs.existsSync(newDir)) throw new Error(`There is already a "${kind.folder}" folder there. Remove or rename it first.`);
      onProgress({ step: 'Moving the voice files', overall: 0 });
      try {
        // Same drive: instant. A server that has just been stopped can hold its files for a moment: wait it out.
        for (let i = 0; ; i++) {
          try { await fsp.rename(dir, newDir); break; }
          catch (err) {
            if (!['EPERM', 'EBUSY', 'EACCES'].includes(err.code) || i >= 12) throw err;
            await wait(250);
          }
        }
      } catch (err) {
        if (err.code !== 'EXDEV') throw plain(err);
        try {
          await fsp.cp(dir, newDir, { recursive: true, errorOnExist: true });
          if (await folderSize(newDir) !== await folderSize(dir)) throw new Error('The copy is incomplete.');
        } catch (copyErr) {
          await fsp.rm(newDir, { recursive: true, force: true });
          throw plain(copyErr);
        }
        await fsp.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      }
      onProgress({ step: 'Ready', overall: 1 });
    }
    dir = newDir;
  }

  // Point at another folder without moving anything (nothing installed yet).
  function setDir(newDir) { dir = newDir; }

  return { status, install, cancel, remove, move, setDir };
}

module.exports = { createVoiceInstaller, silentWav, hasNvidiaGpu, WHISPER_KIND, SPEECH_KIND };
