# Natural voice and lip-sync: design

Date: 2026-12-11. Project Makise, roadmap #5. Status: approved 2026-12-11; trial passed the same day.

## Intent

Her mouth should make the shapes of the sounds she is saying, in time with the voice. Today it is a sine wave with random vowels that only knows she is talking. The user chose to get there with a better local voice, as an optional download handled like voice input.

**The user decided:** a new local voice (approach C); the download is optional; it is installed from Settings, like voice input; the folder it goes in can be chosen.

Everything else here is the builder's proposal.

## Goals

- On the VRM model, vowels use aa/ih/ou/ee/oh at the right moment, lips close on m/b/p, and the mouth rests in pauses.
- A clearly more natural voice, running on this PC. Nothing she says leaves it.
- Without the download the app works as it does now, with a modest mouth improvement.

## Non-goals

- The Kurisu GLB. It has no mouth shapes, no face bones and no skin, so nothing can move. It still gets the new voice.
- Voice cloning or imitating an actor. Languages other than English.
- Changes to speech recognition.

## Must not happen

- Files downloaded, or a GPU engine loaded, without the user asking for it.
- Silence: if the new voice fails, she falls back to the Windows voice.
- She hears herself: the listener stays paused until the audio has really finished.

## Approaches

| | Trade-off |
|---|---|
| A. Windows voice through a helper | Exact mouth shapes, no download, still sounds like Zira. Measured: every viseme with time and length, 0.1 s to render about 5 s of speech. |
| B. Word timing only | Smallest. Shapes guessed from spelling. |
| **C. New local voice (chosen)** | Natural voice with sound timings. Largest build, and a download. |

Engines considered for C:

- **Kokoro, timestamped ONNX export (pick).** Apache 2.0. The HeadTTS project (MIT) already turns its timings into visemes, in JavaScript, without the GPL-licensed eSpeak.
- **Piper.** Also offers phoneme alignments, but the maintained version appears to be GPL and needs its own program. Not tried.

Nothing has been run on this PC yet. Speed, sound and timing quality are checked in the trial below.

## Design

### Trial first

A throwaway test in the scratch folder, before any product code. It must show:

1. The first sentence starts within about 1 second on the RTX 5080, with her still animating smoothly.
2. Whether CPU-only is fast enough to offer (faster than real time).
3. The mouth timings line up with the audio.
4. Which model size sounds good enough.

The user gets sample WAVs of several voices and picks her default. If 1 or 3 fails, stop and come back to the user; A is the fallback.

**Results (2026-12-11, RTX 5080 / Ryzen 9 5900X, onnxruntime-web 1.31.1 in a worker in Electron):** passed.

| | Load | Typical sentence |
|---|---|---|
| Graphics card, `model.onnx` | about 3.5 s, plus about 3.5 s extra on the first sentence ever (shader build; about 0.2 s extra on later starts) | 0.3-0.5 s for 3.5-7 s of speech (up to 25x faster than real time) |
| CPU, `model_quantized.onnx`, 8 threads | about 1.2 s | 1.2-2.4 s for 3.5-7 s (3x) |
| CPU, 4 threads | about 1.1 s | 1.7-3.3 s (2x) |

- `model_fp16.onnx` gives broken audio (NaN) on the graphics card. Use `model.onnx` there.
- A bare test page kept its frame rate during graphics-card synthesis (worst frame 15 ms, one 43 ms during the first-ever shader build). Not yet tested with her on screen.
- The engine must be loaded and warmed with a throwaway sentence before the first reply, when voice replies are on.
- Timings: checked on 60 clips by finding where the hiss of s/sh and the energy of vowels really fall. They fit best when the durations are scaled to the real audio length and moved about 50 ms earlier. Unscaled they are up to 97 ms out by the end of a clip.
- Stress marks carry time that belongs to the vowel after them.
- "Kurisu" comes out as "kyoo-rizz-oo" from the built-in rules. She needs a small list of own pronunciations (Makise `mɑkˈisA`, Kurisu `kˈʊɹisu`).
- CPU threads need the page to be cross-origin isolated (COOP/COEP headers from the `app://` handler). Vosk and the rest of the page must be checked with those on.

### Download

| File | Size |
|---|---|
| Graphics-card model, `onnx/model.onnx` | 326 MB |
| CPU model, `onnx/model_quantized.onnx` | 92 MB |
| 28 English voices, `voices/*.bin` | about 15 MB |

Source: `huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX-timestamped`, pinned to revision `dd4401a9add81ac692d20e240d22ec9dda82cc29`, each file checked by size and SHA-256.

The engine code, its WebAssembly file and the pronunciation dictionary ship inside the app. Only model and voices are downloaded, so no downloaded code ever runs.

`voice/installer.js` is whisper-specific in three places: the status check, the final step and the folder name in messages. Those become parameters, and both downloads share the rest. Existing voice-input installs must keep working untouched.

### Folder

Its own "Makise Speech" folder inside the folder the user picks, with its own setting (`speechDir`). It is separate from "Makise Voice" because Remove deletes the whole folder. Changing the location moves the files. Default: `<settings folder>\speech`.

### Settings > Voice

A new card between the voice picker and voice input:

```
Natural voice                         [Download & install]
Not installed. 341 MB. Runs on this PC.

Runs on         (o) Graphics card   ( ) CPU
Install location
[ D:\AI\Makise Speech                    ] [Change…]
Her speech files go in a "Makise Speech" folder there.
Changing it moves them.

Remove natural voice                              [Remove]
```

- Once installed, the Voice list gains a "Natural" group above the Windows voices. Installing selects the default natural voice; removing goes back to the previous Windows voice.
- Speed works for both kinds. Pitch is greyed out for natural voices, which cannot change it cleanly.
- Test voice works for both.

### Speaking

- The engine runs in a worker in her page, so synthesis does not block the animation. It loads on the first reply that needs it and unloads after a few idle minutes.
- Replies are split into sentences. The first plays as soon as it is ready while the next is made, joined without gaps.
- `mood/speaker.js` keeps its job: moods change when their section starts. The natural voice sits behind the same interface as `speechSynthesis`.
- Cancel, a new reply and turning voice off all stop audio and any synthesis under way.
- On a failure, the current sentence onward goes to the Windows voice, and Settings shows why.

### Mouth

- A timeline of `{ shape, start, length }` plays against the audio clock, not the frame clock, so it cannot drift.
- Each sound maps to a mix of the five vowel shapes. m/b/p close the mouth, f/v nearly close it, and other consonants use a small opening.
- Neighbouring shapes blend, starting slightly early as real mouths do. Loudness adjusts how far the mouth opens.
- Mood faces still yield to speech through `mouthAmp`. The Amadeus voice line follows the same mouth level.
- Windows voices use word-boundary events, where the voice sends them, with shapes guessed from spelling. Voices that send none keep today's movement.

## Testing

- Unit tests: sound-to-shape mapping, timeline lookup and blending, sentence splitting, cancel and fallback, the installer with both catalogs, the new settings.
- Dev copy with a scratch settings folder: install, cancel, move, remove; screenshots at known sounds (an m, an "oh", a pause); mood changes during speech; the Kurisu model speaking without errors.
- A packaged check that the worker and WebAssembly file load.

## Release

A private release only after the user has heard and seen it and says yes.

## Left to the builder

File layout, blend times, idle-unload time, and whether to use HeadTTS as a package or only its language and viseme parts. Its licence notices ship either way.
