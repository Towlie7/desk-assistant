# Voice Input Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the user talk to Makise with "Hey Makise" / "Hey Christina" or Ctrl+Alt+V, transcribed locally by
whisper.cpp, with a one-click optional install in Settings > Voice.

**Architecture:** The renderer owns the microphone: an AudioWorklet feeds 16 kHz audio to Vosk (`vosk-browser`,
grammar limited to the wake phrases) and to a rolling pre-roll buffer; an endpointer cuts the request, which is
encoded as WAV and sent over IPC to the main process. The main process owns the downloaded files (installer) and
the `whisper-server.exe` child (engine), loaded on demand and unloaded after 10 idle minutes. Transcribed text
goes through one renderer function, `submitText()`, shared with typing.

**Tech Stack:** Electron 45, three.js renderer (ES modules via import map), `vosk-browser` 0.0.8 (Apache 2.0),
whisper.cpp Windows builds (MIT) + `ggml-large-v3-turbo-q5_0.bin` (MIT), Vosk `vosk-model-small-en-us-0.15`
(Apache 2.0), `node --test` for unit tests (Node built-in, no new test dependency).

**Spec:** `docs/superpowers/specs/2026-12-11-voice-input-design.md`

## Global Constraints

- Work in `H:\claude\desk-assistant` on branch `feature/voice-input` (never commit to `main` directly).
- Never commit anything in `models/`, any key, or any downloaded voice file. Voice files live only in the
  `Makise Voice` subfolder of the user-chosen folder (setting `voiceDir`, default `<userData>\voice`); nothing from there may appear in `dist\win-unpacked` or an installer.
- Downloads come only from: `github.com/ggml-org/whisper.cpp/releases`, `huggingface.co/ggerganov/whisper.cpp`,
  `alphacephei.com/vosk/models`. Each is pinned by exact URL, size and SHA-256 in `voice/catalog.js`.
- Triggers: the names `makise` and `christina`, with or without `hey` in front, defined once in `renderer/voice/wake.js`.
- Push-to-talk shortcut: `CommandOrControl+Alt+V` (global).
- Whisper idle unload: `600000` ms after the last request. Load starts on wake phrase / shortcut, in parallel with recording.
- End of speech: `800` ms silence; hard cap `20000` ms; after a wake phrase with no request, wait `5000` ms for speech; pre-roll `1500` ms.
- Audio never written to disk except the self-test sample; recordings are dropped after transcription.
- Spoken replies follow the existing **Voice replies** setting: off → text in chat and talking animation, no sound.
- Renderer has no Node access: everything privileged goes through `preload.js` (`window.api`) and `ipcMain`.
- All dev/manual testing uses `--user-data-dir=<scratch>\ud`, never the user's real settings or installed copy.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Microphone missing, unplugged mid-recording, or blocked by Windows privacy settings** → plain error in chat/Settings, listener stops, no retry loop, no crash. (Task 8)
2. **whisper-server dies** (GPU driver reset during a game, killed in Task Manager, port taken) → restarted once automatically, then a clear error; never a hung "thinking" state. (Task 5)
3. **Interrupted or corrupt download, disk full, cancel mid-file** → never marked ready; retry skips only files whose SHA-256 already matches; Remove works even while the engine runs (stop it first: Windows file locks). (Task 4)
4. **Voice input or wake phrases switched off while recording or transcribing** → mic released at once, late transcription result discarded, nothing sent. (Task 8)
5. **App quits while whisper-server runs or an install is downloading** → child process killed, downloads aborted, no orphan `whisper-server.exe` holding GPU memory. (Tasks 4, 5, 6)

---

## File Structure

Main process (CommonJS):
- `voice/catalog.js` — pinned download list per engine.
- `voice/installer.js` — download, verify, extract, manifest, remove, cancel, self-test, GPU detection.
- `voice/engine.js` — whisper-server lifecycle and `transcribe()`.
- `voice/settings.js` — defaults and sanitising of the new settings keys.
- `main.js` — wires the above: IPC, shortcut, menu, `app://voicedata/` route, quit cleanup.
- `preload.js` — new `window.api.voice*` calls and events.

Renderer (ES modules):
- `renderer/voice/wake.js` — wake phrase list, Vosk grammar, Whisper-text matching/stripping (pure).
- `renderer/voice/wav.js` — Float32 → 16-bit WAV (pure).
- `renderer/voice/endpoint.js` — energy endpointer (pure).
- `renderer/voice/queue.js` — one-at-a-time send queue (pure).
- `renderer/voice/pcm-worklet.js` — AudioWorklet: resample to 16 kHz mono, post 20 ms frames.
- `renderer/voice/listener.js` — mic + Vosk + pre-roll + recording state machine.
- `renderer/renderer.js`, `renderer/chrome.js`, `renderer/index.html`, `renderer/style.css` — integration, mic indicator.
- `renderer/settings.html`, `renderer/settings.js`, `renderer/settings.css` — Voice input card.

Tests: `test/*.test.js` (CJS, main modules) and `test/*.test.mjs` (renderer modules), run by `npm test` = `node --test test/`.

---

### Task 1: Spike — engine, Vosk and download facts (throwaway, gate)

Nothing from this task is committed except the facts it writes into `voice/catalog.js` in Task 4.
Work in `<scratch>` = `C:\Users\xgnto\AppData\Local\Temp\claude\voice-spike` (create it).

- [ ] **Step 1:** Find the newest whisper.cpp release that has Windows assets (`gh release list --repo ggml-org/whisper.cpp`; tags like `bNNNN` carry the zips, `v1.9.x` tags may have none). Download `whisper-bin-win-cuda-12.4.0-x64.zip` and `whisper-bin-x64.zip` from it, and `ggml-large-v3-turbo-q5_0.bin` from `https://huggingface.co/ggerganov/whisper.cpp` at a pinned commit (`/resolve/<commit>/...`, find the commit with the HF API `https://huggingface.co/api/models/ggerganov/whisper.cpp`). Download `https://alphacephei.com/vosk/models/vosk-model-small-en-us-0.15.zip`. Record exact URL, byte size and SHA-256 (`Get-FileHash -Algorithm SHA256`) of all four.
- [ ] **Step 2:** Unzip the CUDA build; note the path of `whisper-server.exe` inside it. Run `whisper-server.exe --help`; record the flags for model, host, port, threads, language, flash attention and GPU on/off.
- [ ] **Step 3:** Start it with the model on `127.0.0.1:<port>`, record yourself saying "Hey Makise, what time is it?" (any recorder, save 16 kHz mono WAV), POST it: `curl.exe -F file=@clip.wav -F response_format=json http://127.0.0.1:<port>/inference`. Record: does it start on the RTX 5080 (stderr shows a CUDA device, no "no kernel image" / "unsupported" errors), the returned JSON shape, model load time, and transcription time. Repeat with the CPU build.
- [ ] **Step 4: Gate.** If the CUDA build fails on the RTX 5080, STOP and report to the user with the CPU timings (spec Risks lists the options). Do not continue past this step until the user decides. If it works, continue.
- [ ] **Step 5:** `npm i vosk-browser@0.0.8` in a scratch copy of the app (or a scratch Electron page served the same way, `app://`), load the Vosk model (vosk-browser needs a `.tar.gz`: repack with `tar -czf model.tar.gz -C <unzipped> vosk-model-small-en-us-0.15`), create a recognizer with grammar `["hey makise", "hey christina", "makise", "christina", "[unk]"]`, and check that saying all four triggers `result` events. If "makise" never matches, try spelled forms (`"hey ma kee say"`, `"hey makisay"`) and record which grammar strings work. Record CPU use while idle-listening (Task Manager, renderer process).
- [ ] **Step 6:** Write the findings to `<scratch>\findings.md` (URLs, sizes, hashes, zip layouts, flags, JSON shape, timings, working grammar strings). Later tasks take their values from it.

---

### Task 2: Test harness and pure renderer modules

**Files:**
- Modify: `package.json` (add `"test": "node --test test/"`)
- Create: `renderer/voice/wake.js`, `renderer/voice/wav.js`, `renderer/voice/endpoint.js`, `renderer/voice/queue.js`
- Test: `test/wake.test.mjs`, `test/wav.test.mjs`, `test/endpoint.test.mjs`, `test/queue.test.mjs`

**Interfaces:**
- Produces:
  - `wake.js`: `export const WAKE_NAMES = ['makise', 'christina']`; `export const VOSK_GRAMMAR: string[]` (the strings that worked in Task 1 Step 5 for both names alone and with `hey`, plus `'[unk]'`); `export function isWakeResult(voskText: string): boolean`; `export function matchWake(whisperText: string): { matched: boolean, rest: string }`.
  - `wav.js`: `export function encodeWav(samples: Float32Array, sampleRate: number): ArrayBuffer` (16-bit PCM mono, 44-byte header).
  - `endpoint.js`: `export function createEndpointer({ frameMs = 20, silenceMs = 800, maxMs = 20000, startTimeoutMs = Infinity, minLevel = 0.01 } = {})` returning `{ feed(frame: Float32Array): 'waiting' | 'speech' | 'end' | 'timeout' | 'max' }`.
  - `queue.js`: `export function createSendQueue(send: (text: string) => Promise<void>)` returning `{ push(text: string): Promise<void>, get pending(): number }`.

- [ ] **Step 1: Write the failing tests**

```js
// test/wake.test.mjs
import { test } from 'node:test'; import assert from 'node:assert/strict';
import { matchWake, isWakeResult } from '../renderer/voice/wake.js';
const cases = [
  ['Hey Makise, what time is it?', true, 'what time is it?'],
  ['Hey, Makise. Open my notes.', true, 'Open my notes.'],
  ['hey makisay what is on my clipboard', true, 'what is on my clipboard'],
  ['Hey Christina, are you there?', true, 'are you there?'],
  ['Hey Kristina tell me a joke', true, 'tell me a joke'],
  ['Makise, how are you?', true, 'how are you?'],
  ['Christina what is the weather', true, 'what is the weather'],
  ['Hey Makise.', true, ''],
  ['I told Christina about the meeting yesterday and', false, ''],
  ['Hey Mike, pass the salt', false, ''],
  ['', false, ''],
];
for (const [text, matched, rest] of cases) test(`matchWake: ${text}`, () => assert.deepEqual(matchWake(text), { matched, rest }));
test('isWakeResult', () => { assert.equal(isWakeResult('hey makise'), true); assert.equal(isWakeResult('christina'), true); assert.equal(isWakeResult('[unk]'), false); assert.equal(isWakeResult(''), false); });
```

```js
// test/wav.test.mjs — header fields and clamping
// encodeWav(new Float32Array([0, 1, -1, 2]), 16000): byteLength 44 + 8; 'RIFF' at 0, 'WAVE' at 8, 'data' at 36;
// sampleRate at 24 = 16000; bitsPerSample at 34 = 16; samples (int16 LE from 44) = [0, 32767, -32768, 32767]
```

```js
// test/endpoint.test.mjs — 20 ms frames; loud = Float32Array(320).fill(0.2), quiet = Float32Array(320) (zeros)
// 1. quiet frames before any speech → 'waiting'; first loud → 'speech'
// 2. speech then 40 quiet frames (800 ms) → the 40th returns 'end', the 39th 'speech'
// 3. startTimeoutMs: 5000 and only quiet frames → frame 250 returns 'timeout'
// 4. continuous loud → frame 1000 (20 s) returns 'max'
// 5. a short gap of 20 quiet frames inside speech does not end it
```

```js
// test/queue.test.mjs
// 1. push('a'), push('b') while 'a' is unresolved: send called with 'a' only; after a resolves, 'b'; pending counts 2→1→0
// 2. a send that rejects does not stop the next one
```

- [ ] **Step 2:** Run `npm test` → FAIL (modules missing).
- [ ] **Step 3:** Implement the four modules. `matchWake`: lowercase, strip punctuation to spaces for matching; look in the first 4 words for a name token within Levenshtein distance 2 of `makise` or `christina` (also `ma kise` joined), optionally preceded by `hey`/`hi`/`hay`/`a`; `rest` is the original text after that name with leading `,.!? ` removed. Endpointer level = RMS of the frame; speech when RMS > `minLevel`.
- [ ] **Step 4:** Run `npm test` → all PASS.
- [ ] **Step 5:** Commit: `git add package.json renderer/voice test && git commit -m "feat(voice): wake matching, wav, endpointer, send queue"`.

---

### Task 3: Voice settings keys

**Files:**
- Create: `voice/settings.js`
- Modify: `main.js` (defaults block ~line 60–80, `sanitizeSettings` ~line 194)
- Test: `test/voice-settings.test.js`

**Interfaces:**
- Produces: `VOICE_DEFAULTS = { voiceInput: false, wakeWords: true, micDeviceId: '', voiceEngine: 'cpu', voiceDir: '' }` (`voiceDir` empty = default `<userData>\voice`; set only by main after the folder picker, never accepted from `settings:save`); `sanitizeVoiceSettings(p: object): object` returning only valid keys. `main.js` spreads `VOICE_DEFAULTS` into its defaults and `Object.assign(out, sanitizeVoiceSettings(p))` in `sanitizeSettings`; `publicSettings()` therefore carries them to both windows.

- [ ] **Step 1: Failing test** — booleans kept only if boolean; `micDeviceId` kept if string ≤ 200 chars; `voiceEngine` kept only if `'gpu'` or `'cpu'`; unknown keys dropped; `sanitizeVoiceSettings({ voiceInput: 'yes', voiceEngine: 'tpu', micDeviceId: 5 })` → `{}`.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Implement and wire into `main.js`.
- [ ] **Step 4:** `npm test` → PASS. Start the dev copy with a scratch `--user-data-dir`, open Settings, save: no errors in the console.
- [ ] **Step 5:** Commit `feat(voice): settings keys`.

---

### Task 4: Installer (download, verify, extract, remove, self-test)

**Files:**
- Create: `voice/catalog.js`, `voice/installer.js`
- Test: `test/installer.test.js`

**Interfaces:**
- Produces:
  - `catalog.js`: `module.exports = { gpu: Item[], cpu: Item[] }`, `Item = { id: 'whisper-bin' | 'whisper-model' | 'vosk-model', url, size, sha256, unpack: 'zip' | 'none' | 'zip-to-targz' }` with values from Task 1 findings. Both lists share the model and Vosk items.
  - `installer.js`: `createVoiceInstaller({ dir: string, fetch: typeof fetch, catalog, runSelfTest: (engine) => Promise<void> })` returning:
    - `status(): { state: 'none' | 'installing' | 'ready' | 'problem', engine: 'gpu' | 'cpu' | null, message?: string, serverExe?: string, modelPath?: string }`
    - `install(engine: 'gpu' | 'cpu', onProgress: (p: { step: string, overall: number }) => void): Promise<void>`
    - `cancel(): void`, `remove(): Promise<void>` (caller stops the engine first)
  - `hasNvidiaGpu(): Promise<boolean>` (runs `nvidia-smi -L`; false on any error).
  - `silentWav(ms: number): Buffer` (16 kHz 16-bit mono silence, used by the self-test).
- `dir` is always `<chosen folder>\Makise Voice` (built by main, never the chosen folder itself). Also produces `move(newDir: string, onProgress): Promise<void>`: copy every file, verify sizes, then delete the old `dir`; on failure leave the old one intact and report.
- Layout in `dir`: `downloads\*.part`, `whisper-gpu\` or `whisper-cpu\` (unzipped build), `ggml-large-v3-turbo-q5_0.bin`, `vosk\model.tar.gz`, `installed.json` = `{ engine, serverExe, files: { [id]: sha256 } }`. `ready` only when `installed.json` exists and every listed file exists.

- [ ] **Step 1: Failing tests** with a fake `fetch` serving in-memory bytes (a tiny catalog whose hashes match those bytes; use a real tiny zip built in the test with `tar -a -cf` into `os.tmpdir()`):
  - install → `status().state === 'ready'`, manifest written, progress reaches `overall === 1`.
  - wrong SHA-256 → rejects with a message naming the file, `state === 'problem'`, no `installed.json`, the `.part` deleted.
  - second install after one good file already present → `fetch` not called for that file.
  - `cancel()` during download → rejects with `'cancelled'`, `state === 'none'`, no `.part` left.
  - fetch throws mid-stream (network drop) → `problem`, retry then succeeds.
  - `remove()` → `dir` gone, its parent untouched, `state === 'none'`.
  - `move()` → files at the new place, old `dir` gone, still `ready`; a failing copy leaves the old `dir` intact.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Implement. Stream to `.part` while hashing (`crypto.createHash('sha256')`), rename on match. Unzip with Windows' `tar -xf <zip> -C <dest>` (`child_process.execFile`); for `zip-to-targz` unzip then `tar -czf vosk\model.tar.gz -C <tmp> vosk-model-small-en-us-0.15`. Find `whisper-server.exe` under the unzipped folder and store its path. After files, call `runSelfTest(engine)`; on failure state `problem` with its message and keep the files (so "use CPU instead" downloads only the CPU build). Abort all fetches through one `AbortController` on `cancel()`.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `feat(voice): installer`.

---

### Task 5: Whisper engine lifecycle

**Files:**
- Create: `voice/engine.js`
- Test: `test/engine.test.js`

**Interfaces:**
- Consumes: `installer.status().serverExe`, `.modelPath`, `.engine`.
- Produces: `createWhisperEngine({ getPaths: () => ({ serverExe, modelPath, engine }), spawn = child_process.spawn, fetch, idleMs = 600000, startTimeoutMs = 30000 })` returning:
  - `warm(): Promise<void>` — starts the server if not running (free port via a `net` server on port 0); resolves when `GET /` answers. Calls while starting share one promise.
  - `transcribe(wav: Buffer): Promise<string>` — warms if needed, POSTs multipart `file` + `response_format=json` (+ flags from Task 1), returns trimmed `text`; resets the idle timer.
  - `stop(): void` — kills the child (`taskkill /pid <pid> /T /F` on Windows so CUDA child threads die), clears timers.
  - `get running(): boolean`.
- Server args: model, `--host 127.0.0.1`, `--port <free>`, `-l en`, threads = `Math.max(4, os.cpus().length - 4)`, plus GPU/flash-attention flags from Task 1 for `engine === 'gpu'`.

- [ ] **Step 1: Failing tests** with a fake `spawn` (EventEmitter child with `pid`, `kill`) and fake `fetch`, using `mock.timers`:
  - `transcribe` on a cold engine spawns once, returns the JSON `text` trimmed.
  - two concurrent `warm()` calls spawn once.
  - after `idleMs` with no request the child is stopped; a request at `idleMs - 1` keeps it.
  - child exits unexpectedly during `transcribe` → restarts once and retries; a second exit → rejects with `'Speech engine stopped unexpectedly'`.
  - server never answers → rejects after `startTimeoutMs` with `'Speech engine did not start'`, child killed.
  - `stop()` with a running child kills it and `running === false`.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `feat(voice): whisper engine with idle unload`.

---

### Task 6: Main-process wiring (IPC, shortcut, menu, data route, cleanup)

**Files:**
- Modify: `main.js`, `preload.js`

**Interfaces:**
- Consumes: Tasks 3–5.
- Produces (`window.api`):
  - `voiceStatus(): Promise<StatusWithGpu>` — installer status plus `gpuAvailable: boolean` and `sizes: { gpu: number, cpu: number }` (bytes, summed from `catalog.js`).
  - `voiceInstall(engine): Promise<{ ok: boolean, error?: string }>`; `voiceCancel(): void`; `voiceRemove(): Promise<{ ok: boolean, error?: string }>` (stops the engine and listener first).
  - `voiceChooseDir(): Promise<{ dir?: string, error?: string }>`: Windows folder picker (`dialog.showOpenDialog`, `openDirectory` + `createDirectory`); saves `voiceDir`; if installed, stops engine and listener and calls `installer.move()` with progress events. Status also carries `dir` (the full `Makise Voice` path) for display.
  - `voiceWarm(): void` (fire and forget); `voiceTranscribe(wav: ArrayBuffer): Promise<{ text?: string, error?: string }>`.
  - Events added to `EVENTS`: `'voice:progress'` `{ step, overall }`, `'voice:status'` (status object), `'ui:pushToTalk'`.
- `app://voicedata/<file>` serves files from `<voice dir>\vosk\` only (same `path.relative` containment check as `usermodels`), so the renderer can load `app://voicedata/model.tar.gz`.
- `CommandOrControl+Alt+V` sends `'ui:pushToTalk'` to the main window only when `settings.voiceInput` is true and status is `ready` (registration failure: console warning, like the existing shortcuts).
- Right-click menu: checkbox **Listen for her name** bound to `wakeWords`, shown only when voice input is ready and on.
- `will-quit`: `engine.stop()` and `installer.cancel()`. `voiceInput` switched off (settings save) → `engine.stop()`.
- Self-test (`runSelfTest`): start the engine with the new files, `transcribe(silentWav(1000))` must resolve (empty text is fine); for GPU also require the server's stderr to mention the CUDA device found in Task 1 and no CUDA error; then `stop()`.

- [ ] **Step 1:** Implement the wiring.
- [ ] **Step 2:** Verify via CDP on the dev copy (`--user-data-dir=<scratch>\ud --remote-debugging-port=9333 --inspect=9339`): `await window.api.voiceStatus()` → `state: 'none'`, `gpuAvailable: true`; `window.api.voiceInstall('gpu')` runs to `ready` with progress events (real download, ~1.3 GB, run once); `voiceTranscribe` with a WAV of your Task 1 clip returns its text; `voiceRemove()` → `none` and the folder is gone.
- [ ] **Step 3:** Quit the dev copy during a transcription and during an install; check Task Manager: no `whisper-server.exe` left.
- [ ] **Step 4:** `npm test` still PASS. Commit `feat(voice): main-process wiring`.

---

### Task 7: Settings UI — Voice input card

**Files:**
- Modify: `renderer/settings.html` (Voice page, ~line 88), `renderer/settings.js`, `renderer/settings.css`

**Interfaces:**
- Consumes: Task 6 `window.api.voice*` and events; settings keys from Task 3.

- [ ] **Step 1:** Change the Voice page `data-sub` to `"Talk to her, and have her talk back."` Add a second card **Voice input**, in the existing card/switchrow/field styles, containing in order: status pill (`Not installed` / `Installing… 61%` / `Ready (GPU)` / `Ready (CPU)` / `Problem: <message>`); switch **Voice input on** (`voiceInput`, disabled until ready); radio **Speech engine** GPU (`~1.3 GB, fastest`, shown only if `gpuAvailable`, preselected) / CPU (`~600 MB`), sizes from `voiceStatus().sizes`; **Install location** (path + **Change…** → `voiceChooseDir`); **Download & install** button that becomes a progress bar + **Cancel** while installing, and **Use CPU instead** when the GPU self-test failed; **Microphone** select filled from `navigator.mediaDevices.enumerateDevices()` (`audioinput`, first option "Default"), saved as `micDeviceId`; switch **Listen for her name ("Makise" / "Christina")** (`wakeWords`); read-only line **Push-to-talk: Ctrl+Alt+V**; **Remove voice files** ghost button with a `confirm()` naming the size freed.
- [ ] **Step 2:** Verify by CDP screenshot of the Settings window at each state (none, installing, ready, problem), in two themes. The window must not grow taller than its current landscape size; the card scrolls within the page like the others.
- [ ] **Step 3:** Commit `feat(voice): settings card`.

---

### Task 8: Listening in the renderer and the shared send path

**Files:**
- Create: `renderer/voice/pcm-worklet.js`, `renderer/voice/listener.js`
- Modify: `renderer/renderer.js` (send path ~line 1813–1850, `speak()` ~1798, settings handler ~1870), `renderer/chrome.js`, `renderer/index.html` (import map + mic indicator next to `#gearBtn`), `renderer/style.css`, `package.json` (dependency `vosk-browser@0.0.8`)

**Interfaces:**
- Consumes: Task 2 modules; Task 6 `window.api.voiceWarm`, `voiceTranscribe`, `'ui:pushToTalk'`.
- Produces:
  - `listener.js`: `createListener({ api, onState, onText, onError })` returning `{ start({ deviceId, wakeWords }): Promise<void>, stop(): void, pushToTalk(): void, pause(): void, resume(): void }`. `onState(s)` with `s ∈ 'off' | 'idle' | 'recording' | 'transcribing'`; `onText(text)` called with the request text (wake phrase already stripped); `onError(message)`.
  - `chrome.js`: `export function setMic(state: 'off' | 'idle' | 'recording' | 'transcribing')`.
  - `renderer.js`: `submitText(text: string): Promise<void>` — the single path for typed and spoken messages, through `createSendQueue`; `sendMessage()` becomes "read input box, clear it, `submitText`".

Behaviour (`listener.js`):
- `start`: `getUserMedia({ audio: { deviceId, echoCancellation: true, noiseSuppression: true } })`, AudioWorklet posting 20 ms 16 kHz frames; keep a 1500 ms ring buffer; if `wakeWords`, load Vosk from `app://voicedata/model.tar.gz` with `VOSK_GRAMMAR` and feed it frames.
- Vosk `result` with `isWakeResult` (while not paused) → `api.voiceWarm()`, `onState('recording')`, record = pre-roll + frames, endpointer (`silenceMs 800`, `maxMs 20000`); on `end`/`max` → `encodeWav` → `onState('transcribing')` → `voiceTranscribe` → `matchWake`: no match → drop silently; match with `rest` → `onText(rest)`; match with empty `rest` → record again with `startTimeoutMs 5000` and `onText(<that whole transcription>)` unless it is empty.
- `pushToTalk()`: same flow without the wake check and without needing Vosk; pressing again while recording ends the recording now. If voice input is on but wake words are off, the mic opens only for this request and closes after.
- `pause()`/`resume()`: Vosk results ignored while paused (push-to-talk still works).
- Push-to-talk whose transcription is empty → `onError("I didn't catch that.")`; an empty wake-phrase follow-up is dropped silently.
- `stop()`: stop tracks, close the AudioContext, terminate Vosk, and mark any in-flight transcription as stale so its result is discarded.
- Device gone (`track.onended`) or `getUserMedia` rejects → `onError('No microphone found, or Windows is blocking microphone access for desktop apps (Settings > Privacy & security > Microphone).')`, then `stop()`.

Integration (`renderer.js`):
- Start/stop the listener from `settings.voiceInput`, `wakeWords`, `micDeviceId` on load and on `'settings:changed'` (restart only when one of those three changed).
- `onText` → open the chat (`toggleChat(true)`), `submitText(text)`. While queued, the user message shows with class `msg user waiting`.
- `onState('recording')` → look at the user (`lookTarget.x = 0; lookTarget.y = 0; attention.lastCursorAt = clock.elapsedTime`) and `chrome.setMic('recording')`; `'idle'` → `setMic('idle')`; `'off'` → `setMic('off')`.
- `speak()`: `u.onstart` also calls `listener.pause()`; `u.onend/onerror` call `listener.resume()`.
- `'ui:pushToTalk'` → `speechSynthesis.cancel()` then `listener.pushToTalk()`.
- `onError` → `addMsg('err', message)`.
- Mic indicator: small mic glyph next to `#gearBtn`, hidden when `off`, dim when `idle`, accent colour with a gentle pulse when `recording`, spinner-dot when `transcribing`; uses theme variables (`--accent`).

- [ ] **Step 1:** Add `"vosk-browser": "0.0.8"` to `dependencies` (`npm i vosk-browser@0.0.8`); load `app://local/node_modules/vosk-browser/dist/vosk.js` as a classic `<script>` in `index.html` before the module script (it sets `window.Vosk`).
- [ ] **Step 2:** Implement `pcm-worklet.js`, `listener.js`, `setMic`, and the integration.
- [ ] **Step 3:** `npm test` PASS (pure modules unchanged).
- [ ] **Step 4:** Manual checks on the dev copy (scratch user data, voice installed from Task 6), each confirmed with a CDP screenshot or console log:
  - "Hey Makise, what's two plus two?" → user message "what's two plus two?", reply arrives; with Voice replies off: text only, mouth moves, no sound; on: spoken.
  - "Hey Christina, …" works the same.
  - "Hey Makise" … pause … "tell me a joke" → sent as "tell me a joke"; "Hey Makise" then 5 s silence → nothing sent, back to idle.
  - Ctrl+Alt+V, speak, pause → sent without a wake phrase; Ctrl+Alt+V twice ends early.
  - Ask something with Voice replies on whose answer says "Makise": no self-trigger.
  - Two requests in a row while she is thinking → second waits (shown as waiting), then sends.
  - Turn Voice input off mid-recording → mic indicator off at once, nothing sent.
  - Unplug or disable the microphone while listening → the error line, no loop.
  - 10 minutes idle → `whisper-server.exe` gone from Task Manager; next request still works (slower).
  - Idle listening CPU: renderer process at a few % of one core (Task Manager), 30 minutes of normal talking/video nearby with no false sends.
- [ ] **Step 5:** Commit `feat(voice): wake phrases, push-to-talk and shared send path`.

---

### Task 9: Packaging check and docs

**Files:**
- Modify: `README.md` (new **Voice input** subsection under **Voice**)

- [ ] **Step 1:** README: how to install voice input from Settings, the two wake phrases, Ctrl+Alt+V, that everything runs on the PC, download sizes, GPU vs CPU, the 10-minute unload, how to remove it, the Windows microphone privacy setting, and the licences of the downloaded parts (whisper.cpp MIT, Whisper model MIT, Vosk Apache 2.0).
- [ ] **Step 2:** `npx electron-builder --win dir --publish never`; check `dist\win-unpacked\resources\app.asar` (via `npx asar list`) contains `node_modules/vosk-browser/dist/vosk.js` and no `.bin`, `.tar.gz`, `whisper-*` or `voice\` data. Run `dist\win-unpacked\Project Makise.exe --user-data-dir=<scratch>\ud2`, install CPU voice from Settings, one wake-phrase request works.
- [ ] **Step 3:** `npm test` PASS. Commit `docs(voice): README`.
