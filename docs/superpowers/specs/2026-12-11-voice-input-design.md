# Voice input: wake phrases and push-to-talk (design)

Date: 2026-12-11. Status: draft for approval.

## Intent

Let the user talk to Makise instead of typing. Saying "Hey Makise" or "Hey Christina", or pressing a shortcut,
starts a spoken message. It is turned into text on the user's own PC and sent exactly as if it had been typed.
Typing in the chat stays as it is. This is the first of a planned run of features (then mood-driven expressions,
tools, persistent memory and so on), so it should leave clean seams (for example a single "send this text" path)
rather than special cases.

## Goals

- Her two names, "Makise" and "Christina", are the triggers, with or without "Hey" in front, said in one
  breath with the request ("Makise, what time is it?", "Hey Christina, …"). *(Decided by the user.)* Because a
  bare name is easier to say by accident ("I told Christina…"), the name only counts near the start of what
  was said (the Whisper check below).
- A push-to-talk keyboard shortcut as a fallback, with no wake phrase needed.
- All recognition runs locally: nothing the user says leaves the PC.
- Voice input is optional. Settings > Voice offers a one-click download and install of everything it needs,
  with progress, plus a way to remove it again.
- Fast on the user's PC (RTX 5080, Ryzen 9 5900X, 32 GB): under about a second from the end of speech to the
  text appearing, on the GPU, once the engine is loaded. The first request after 10 quiet minutes may take a
  few seconds longer while it loads (the user's choice, to free GPU memory while unused).

## Non-goals (for now)

- Online speech services (Groq, Gemini and others). They were considered and rejected: see Approaches.
- Live word-by-word transcription while speaking. Whisper works on the finished clip.
- Custom wake phrases set by the user. The two are fixed for now; the list should live in one place so it can
  become a setting later.
- Speaker identification, or ignoring other people in the room.
- Non-English speech.

## Anti-goals (a failure even if it works)

- Sending audio anywhere off the PC, or keeping recordings on disk after they have been transcribed.
- Putting whisper.cpp or any speech model (Whisper or Vosk) in the installer or a release, public or private.
  They are downloaded on request only. *(Builder's call, marked as mine: the small Vosk recogniser code itself,
  `vosk-browser`, a few MB, Apache 2.0, may ship in the app; only its model is downloaded. That keeps the
  download list to official sources and avoids a helper process.)*
- She triggers herself (her own voice saying something that sounds like a wake phrase), or triggers often by
  accident during ordinary speech, videos or games.
- The always-on listener visibly costs performance: it must stay at a few % of one CPU core and use no GPU
  while idle.
- Typing gets worse in any way.
- The microphone is open without the user being able to see that it is, or to switch it off in one click.

## Constraints

- Electron 45, renderer is `app://local/renderer/index.html`, `contextIsolation: true`, no node in the
  renderer; everything privileged goes through `preload.js` and `ipcMain` in `main.js`.
- Chromium's built-in `webkitSpeechRecognition` does not work in Electron (it needs Google's private key).
- Settings live in `%APPDATA%\desk-assistant` (Electron `userData`). Downloaded voice files go
  in the folder the user picks (default `userData\voice\`), outside the install folder, so they survive
  updates and are not touched by the installer.
- The program ships publicly as well as privately. Downloads must come from the projects' official sources at
  run time, never be re-hosted by us. Licences: whisper.cpp MIT, Whisper models MIT, Vosk and its small English
  model Apache 2.0.
- `globalShortcut` only reports a key press, not its release, so "hold to talk" is not possible with it.
- Text-to-speech uses the Web Speech API (`speechSynthesis`) in the renderer (`speak()` in `renderer.js`).

## Approaches considered

1. **All on the PC (chosen).** Vosk (tiny, grammar limited to the wake phrases) listens all the time; whisper.cpp
   with large-v3-turbo transcribes the request, on the GPU when there is an NVIDIA card. Private, unlimited,
   works offline. Costs a one-time download of roughly 0.6–1.3 GB and more work to bundle and manage the engine.
2. **Wake phrase on the PC, Groq transcribes.** Smaller and simpler, but needs internet and a key, has daily
   limits and sends the user's requests online.
3. **Both, with a switch.** Most flexible, roughly double the work and testing.

The user chose 1, and asked for the engine to be an optional, one-click download from inside the program.

## Decided by the user

- Local recognition only, as an optional one-click install in Settings > Voice.
- Triggers are her names "Makise" and "Christina", with or without "Hey"; a keyboard shortcut as a fallback; typing still works.
- When a request was spoken and **Voice replies** is off: the reply still appears in the chat window as text,
  and she still animates as if answering (mouth and talking state), but no sound. This is how a typed message
  already behaves when voice is off (`state = 'talking'` on each streamed chunk), so spoken and typed
  messages behave the same. When Voice replies is on she speaks the reply, as now.

## Design

### How it behaves

1. **Wake phrase:** the user says "Hey Makise, what's on my clipboard?" Vosk hears a wake phrase. She looks
   toward the user and shows a small listening indicator; the chat opens. Audio is recorded from shortly
   before the wake phrase (a rolling pre-roll buffer of about 1.5 s) until the user pauses (about 0.8 s of
   silence, with a hard cap of about 20 s). The clip goes to Whisper. If Whisper's text starts with something
   close to a wake phrase, that part is removed and the rest is sent as a chat message, exactly like typing it.
   If Whisper finds no wake phrase, it was a false alarm and it is dropped quietly.
2. **Wake phrase alone:** "Hey Makise" then a pause: she keeps listening for the request (about 5 s for speech
   to start) instead of sending an empty message. If nothing comes, she stops listening.
3. **Push-to-talk:** pressing **Ctrl+Alt+V** (global) starts the same recording without needing a wake phrase;
   it ends on a pause, or when Ctrl+Alt+V is pressed again. No false-alarm check is applied.
4. **While she is speaking** (text-to-speech playing) wake-phrase detection is paused, so she cannot trigger
   herself. Push-to-talk still works and stops her speaking.
5. **While she is busy** with a reply, a new spoken request is queued and sent on its own as soon as the
   current reply finishes (one at a time, in order); it shows in the chat straight away, marked as waiting.
   Wake-phrase listening stays on while she is thinking, and only pauses while she is actually speaking.
   *(my call)*
6. The spoken text appears in the chat as the user's message, so mistakes are visible.

### Install (Settings > Voice)

A new "Voice input" block on the existing Voice page, under the text-to-speech settings:

```
Voice input                                   [ Not installed ]
  [x] Voice input on
  Speech engine   (•) GPU – NVIDIA (fastest, ~1.3 GB)
                  ( ) CPU (~600 MB)
  [ Download & install ]   ▓▓▓▓▓▓░░░░ 61%  Whisper model…
  Microphone      [ Default – Headset Mic      ▾]
  Install location  C:\Users\…\AppData\Roaming\desk-assistant\voice   [ Change… ]
  [x] Listen for her name ("Makise" / "Christina")
  Push-to-talk    Ctrl+Alt+V
  [ Remove voice files ]
```

- The page's subtitle changes from "Have her read her replies aloud." to cover both directions.
- **Speech engine:** GPU is preselected when an NVIDIA GPU is found, otherwise only CPU is offered.
- **Install location:** a folder field with **Change…** (a Windows folder picker), default
  `%APPDATA%\desk-assistant\voice`. *(Decided by the user.)* The files go into a `Makise Voice` subfolder of
  whatever folder is picked, so Remove can never delete anything else. If voice is already installed,
  changing the location moves the files there (engine stopped first). The chosen path is saved in settings.
- **Download & install** fetches, with one combined progress bar and the current step named:
  - the whisper.cpp Windows build from its official GitHub releases (`ggml-org/whisper.cpp`): the CUDA 12.4
    x64 zip for GPU (about 700 MB) or the plain x64 zip for CPU (about 8 MB);
  - the `large-v3-turbo` quantised model (`ggml-large-v3-turbo-q5_0.bin`, about 550 MB) from the official
    `ggerganov/whisper.cpp` model repository on Hugging Face;
  - Vosk's small English model (`vosk-model-small-en-us-0.15`, about 40 MB) from alphacephei.com.
  Each file is checked (size, and a SHA-256 pinned in the code), unzipped into the chosen folder, and only
  then is the install marked complete. Downloads can be cancelled, and an interrupted install can be retried
  without starting over on files that already passed their check.
- **After installing** it runs a short self-test: start the engine and transcribe a bundled one-second sample.
  If the GPU build fails the self-test (see Risks), it says so, and offers the CPU build in one click.
- **Remove voice files** deletes the `Makise Voice` folder after a confirmation, and voice input turns off.
- Status reads Not installed / Installing… / Ready (GPU) / Ready (CPU) / Problem: <plain message>.

### Microphone and privacy

- A microphone indicator on her (next to the chat controls) shows whenever the mic is open: dim while
  listening for a wake phrase, bright while recording a request.
- Right-click menu: **Listen for wake phrases** checkbox (same setting as in Settings).
- Recordings live only in memory and are discarded after transcription.
- The listener releases the microphone when wake phrases are off, so Windows' "app is using your microphone"
  indicator goes away.

### Parts

- **Renderer, audio capture:** `getUserMedia` for the chosen microphone; an `AudioWorklet` downsampling to
  16 kHz mono; a rolling pre-roll buffer; a simple energy-based end-of-speech detector.
- **Wake-phrase listener:** Vosk running with a grammar of `["hey makise", "hey christina", "makise", "christina", "[unk]"]`. It may
  run in the renderer (the WASM build, `vosk-browser`) or in a small helper process; builder's choice, see below.
- **Whisper engine:** `whisper-server.exe` from the downloaded build, started by `main.js` on `127.0.0.1` with a
  random free port. Clips are posted to it as WAV. **Lifecycle (decided by the user):** it is loaded on demand
  and unloaded after 10 minutes without a request, so it holds no GPU memory while unused. To hide most of the
  load time, loading starts the moment a wake phrase is heard or Ctrl+Alt+V is pressed, in parallel with
  recording, so the first request after a quiet spell is only slower by however much of the 2–4 s load is
  left when the user stops talking. Each request resets the 10-minute timer. It is also stopped when voice
  input is turned off and when the app quits, and restarted if it dies.
- **Installer module (main process):** downloads, checks, unzips (Windows' built-in `tar` can unzip), the GPU
  detection (`nvidia-smi` or `Get-CimInstance Win32_VideoController`) and the self-test.
- **Settings:** new key `voiceDir` (the chosen folder; set only by the main process after the folder
  picker), and `voiceInput` (the master switch: when off, no microphone, no engine running and
  Ctrl+Alt+V does nothing; when on, Ctrl+Alt+V works and opens the microphone only for that request, and
  wake-phrase listening follows its own checkbox), `wakeWords` (on/off), `micDeviceId`, `voiceEngine`
  (`'gpu' | 'cpu'`), validated in `main.js` like the existing ones.
- **Send path:** speech and typing go through one function that takes text, so later features (tools, mood)
  only hook into one place.

### Errors

Plain-language messages, shown in Settings and, if it happens while talking, as an error line in the chat:
no microphone found or access denied; engine not installed; engine crashed (restarted once automatically);
nothing heard; download failed (with retry).

## Risks

- **RTX 5080 (Blackwell) and the CUDA 12.4 build.** The prebuilt GPU build predates the card. It may still run
  through the driver's just-in-time compilation, or it may fail. This must be tested on the user's PC before
  anything else is built (a spike). If it fails, options are the CPU build (about 2–4 s per sentence on the
  5900X), a smaller model on the CPU, or building whisper.cpp ourselves against a newer CUDA (a bigger job;
  come back to the user).
- **Vosk accuracy on "Makise" and "Christina".** "Makise" is not an English word; Vosk's small model may not
  know it. The grammar may need it spelled the way the model says it (for example "ma kee say"), and both
  phrases need testing for missed and false triggers. The Whisper false-alarm check is the second line of defence.
- **`vosk-browser` is old** (last release 2022). If it does not work in Electron 45, run Vosk in a helper
  process instead.
- **Download sizes and hosts** may change between releases; pin exact URLs and checksums, and make a failed
  check a clear, retryable error.

## Left to the builder

- Where Vosk runs (renderer WASM or helper process) and the exact audio pipeline.
- Thresholds (silence length, energy level, pre-roll, caps), tuned by testing.
- How close counts as "a wake phrase" in Whisper's text (for example "Hey Makise", "Hey, Makise.",
  "Hey Makisay", "Hey Christina", "Hey Kristina").
- The listening indicator's exact look, in keeping with the existing chat chrome and themes.
- Which animation she plays on hearing a wake phrase (at least: look toward the user).

## Testing

- Unit-level: wake-phrase stripping and false-alarm matching on a table of Whisper outputs; settings validation.
- Installer: run in a scratch `--user-data-dir`, including cancel, retry, failed checksum and remove.
- Real use on the dev copy (never the user's installed copy or settings): both wake phrases, push-to-talk,
  voice replies on and off, she does not trigger herself, an hour of idle listening for CPU use and false triggers.
- Packaged build: confirm no voice files are in `dist\win-unpacked` or the installer.
