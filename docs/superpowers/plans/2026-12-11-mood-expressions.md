# Mood Expressions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Her face and body react to what she says, mood by mood, switching mid-reply in sync with her voice, with any AI provider.

**Architecture:** The main process appends a mood-tag instruction to the system prompt. The renderer strips tags from the stream and the final reply, splits the reply into mood sections (or guesses one mood if untagged), and speaks each section as its own utterance; each section's start sets the mood. A mood director springs mood weights in and out; faces mix VRM presets with VRoid sub-morphs (registered as custom expressions) plus a drawn blush; bodies reuse the arm/leg gesture channels and posture springs, struck once then relaxed.

**Tech Stack:** Electron 45, three.js + @pixiv/three-vrm (renderer ES modules), `node --test` for pure modules, CDP screenshots of a dev copy for everything visual.

**Spec:** `docs/superpowers/specs/2026-12-11-mood-expressions-design.md`

## Global Constraints

- Work in `H:\claude\desk-assistant` on branch `feature/mood` (never commit to `main` directly).
- Never commit anything in `models/` or any key.
- Mood names, in this order, defined once per process: `neutral, happy, smug, annoyed, flustered, surprised, thinking, sad, curious`. Renderer: `renderer/mood/tags.js` `MOODS`; main: `mood/prompt.js` `MOOD_NAMES`; a test asserts they are equal.
- A tag is `[name]` with a known name, case-insensitive, optional spaces inside the brackets. Any other bracketed text is left as is.
- Tags stay in the history sent to the AI; they never appear in the bubble, speech, or copied text.
- New setting `moods`, default `true`. Off: no prompt instruction, tags still stripped, mood stays neutral, today's behaviour.
- Mood gestures (arm/leg) only when `settings.idleGestures !== false`; with it off, moods are face + head/posture only. The menu preview follows the same rule.
- A new message does not cut her off: remaining sections are dropped when the next reply starts speaking.
- The waiting state (`state === 'thinking'`) keeps today's look.
- The static Kurisu GLB gets nothing new; VRMs without VRoid `Fcl_*` morphs use presets only and no blush.
- Every mood face and gesture is checked on her with dev-copy screenshots (CDP 9333, `--user-data-dir=<scratch>\ud`) before its task is done. Never run without `--user-data-dir`; never touch the installed copy.
- Ships as v0.6.0 via the CLAUDE.md release flow; publishing waits for the user's go.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **A tag split across stream deltas** (`[sm` + `ug] Obviously`) → never flashes in the bubble; a lone `[` that is not a tag (`[1]`, `[citation needed]`) is shown once it is clearly not one. (Task 1)
2. **A model that ignores or mangles tags** (no tags, `**[smug]**`, `[Smug]:`, a tag at the very end, unknown `[angry]`) → text reads cleanly, mood falls back to the guess or neutral, nothing crashes. (Tasks 1, 2)
3. **Speech cancelled or erroring mid-queue** (new reply arrives, voice switched off, voice missing) → `onEnd` fires exactly once, the listener resumes, she returns to idle; no stale section switches her mood later. (Task 3)
4. **A reply that is all tag and no text, or empty sections** (`[happy][smug]`) → nothing spoken for them, no stuck mood. (Tasks 1, 3)
5. **Moods toggled off, or Idle animations toggled off, mid-reply** → she relaxes to neutral face / drops mood gestures within a second; no frozen pose. (Tasks 4, 8)

---

## File Structure

Main process (CommonJS):
- `mood/prompt.js` — `MOOD_NAMES`, `moodInstruction()`, `buildSystemText(base, cfg, moodsOn)`.
- `main.js` — `moods` setting + sanitising, use `buildSystemText`, "Play mood" menu, settings window wiring.

Renderer (ES modules, `renderer/mood/`):
- `tags.js` — `MOODS`, `parseReply()`, `stripTags()`, `createTagStripper()` (pure).
- `guess.js` — `guessMood()` (pure).
- `speaker.js` — `createSectionSpeaker()`: one utterance per section (pure, synth injected).
- `director.js` — `createMoodDirector()`: mood weights over time (pure).
- `faces.js` — `FACES` recipes, `faceValues()` (pure); `registerMoodExpressions(vrm)` (three-vrm).
- `blush.js` — `createBlush(vrm)` → `{ set(amount), dispose() }`.
- `body.js` — `MOOD_BODY` table, `moodPosture()` (pure).
- `renderer/renderer.js` — wiring: stream, send, speak, frame loop, gestures, `chin` pose, `ui:mood`.
- `renderer/settings.html`, `renderer/settings.js` — "Moods" toggle.

Tests: `test/mood-*.test.mjs` (renderer modules), `test/mood-prompt.test.js` (main module).
Dev tool: `test/tools/mock-chat.mjs` — tiny OpenAI-style SSE server replying with scripted tagged text, for end-to-end checks with the "Custom" provider.

---

### Task 1: Tag parsing and stream stripping

**Files:**
- Create: `renderer/mood/tags.js`, `mood/prompt.js`
- Test: `test/mood-tags.test.mjs`, `test/mood-prompt.test.js`

**Interfaces:**
- Produces (`renderer/mood/tags.js`):
  - `MOODS: string[]` (Global Constraints order).
  - `parseReply(text: string) → { sections: { mood: string|null, text: string }[], tagged: boolean }` — split at each tag; text before the first tag has `mood: null`; sections with only whitespace are dropped; `text` trimmed and tag-free; `tagged` true if any valid tag was found.
  - `stripTags(text: string) → string` — all valid tags removed, plus one following space.
  - `createTagStripper() → { push(delta: string) → { text: string, moods: { mood: string, at: number }[] }, end() → { text: string } }` — `text` is the visible text to append now; `at` is the visible-character offset (from the start of the reply) where that mood begins. Holds back a trailing `[...` only while it could still become a valid tag (≤ 14 chars, prefix of `[ name ]` for some name); otherwise releases it.
- Produces (`mood/prompt.js`, CommonJS): `MOOD_NAMES`, `moodInstruction() → string`, `buildSystemText(base: string, cfg: {model, label}, moodsOn: boolean) → string` — today's `systemText` output, plus `"\n\n" + moodInstruction()` when `moodsOn`.

- [ ] **Step 1: Write the failing tests**

```js
// test/mood-tags.test.mjs
test('splits at tags', () => assert.deepEqual(parseReply('[surprised] Wait, really? [smug] Well, obviously I knew that.'),
  { tagged: true, sections: [{ mood: 'surprised', text: 'Wait, really?' }, { mood: 'smug', text: 'Well, obviously I knew that.' }] }));
test('untagged text', () => assert.deepEqual(parseReply('Hello.'), { tagged: false, sections: [{ mood: null, text: 'Hello.' }] }));
test('case and spaces', () => assert.equal(parseReply('[ Smug ]Hi').sections[0].mood, 'smug'));
test('unknown brackets kept', () => assert.equal(stripTags('See [1] and [angry] here'), 'See [1] and [angry] here'));
test('empty sections dropped', () => assert.deepEqual(parseReply('[happy][smug] Hm.').sections, [{ mood: 'smug', text: 'Hm.' }]));
test('trailing tag ignored', () => assert.deepEqual(parseReply('Fine. [annoyed]').sections, [{ mood: null, text: 'Fine.' }]));
test('stream: split tag never shows', () => {
  const s = createTagStripper();
  assert.deepEqual(s.push('[sm'), { text: '', moods: [] });
  assert.deepEqual(s.push('ug] Obvi'), { text: 'Obvi', moods: [{ mood: 'smug', at: 0 }] });
  assert.deepEqual(s.push('ously. [surp'), { text: 'ously. ', moods: [] });
  assert.deepEqual(s.push('rised]Wait'), { text: 'Wait', moods: [{ mood: 'surprised', at: 11 }] });
});
test('stream: non-tag bracket released', () => {
  const s = createTagStripper();
  assert.equal(s.push('see [1').text, 'see ');
  assert.equal(s.push('] ok').text, '[1] ok');
  assert.equal(createTagStripper().push('[happ').text, '');
});
test('stream: end flushes held text', () => { const s = createTagStripper(); s.push('x [hap'); assert.equal(s.end().text, '[hap'); });
// test/mood-prompt.test.js (CommonJS)
test('names match renderer', async () => assert.deepEqual(MOOD_NAMES, (await import('../renderer/mood/tags.js')).MOODS));
test('off = today', () => assert.equal(buildSystemText('P', { model: 'm', label: 'L' }, false),
  'P\n\n(For reference only: you are running on the model "m" via L. Mention this only if asked.)'));
test('on appends instruction naming every mood', () => {
  const s = buildSystemText('P', { model: 'm', label: 'L' }, true);
  for (const n of MOOD_NAMES) assert.ok(s.includes('[' + n + ']'));
});
```

- [ ] **Step 2: Run `npm test` — expect FAIL (modules missing).**
- [ ] **Step 3: Implement `renderer/mood/tags.js` and `mood/prompt.js`.** The instruction says, in plain words: begin every reply with one tag from the list; put another tag right before a sentence whose mood changes; tags are hidden from the user, so never refer to them or use them for anything else.
- [ ] **Step 4: Run `npm test` — expect PASS.**
- [ ] **Step 5: Commit** `feat(mood): tag parsing and prompt instruction`.

### Task 2: Fallback guesser

**Files:** Create `renderer/mood/guess.js`; Test `test/mood-guess.test.mjs`

**Interfaces:** Produces `guessMood(text: string) → string` (a `MOODS` name; `'neutral'` when no rule is confident). Rules are a table `[{ mood, patterns: RegExp[], weight }]`; highest total score wins if ≥ 1, ties → neutral.

- [ ] **Step 1: Failing tests** — `'Hmm, let me think about that.' → 'thinking'`, `'Wait, what?!' → 'surprised'`, `'Obviously. I did tell you.' → 'smug'`, `"I'm sorry, that's rough." → 'sad'`, `'Haha, that is great!' → 'happy'`, `'Ugh. Fine.' → 'annoyed'`, `"I-it's not like I care!" → 'flustered'`, `'Interesting, how does that work?' → 'curious'`, `'The file is in your Documents folder.' → 'neutral'`.
- [ ] **Step 2: Run `npm test` — FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run `npm test` — PASS.**
- [ ] **Step 5: Commit** `feat(mood): fallback mood guesser`.

### Task 3: Section speaker

**Files:** Create `renderer/mood/speaker.js`; Test `test/mood-speaker.test.mjs`

**Interfaces:** Produces `createSectionSpeaker({ synth, makeUtterance }) → { speak(sections, { onSection(i, mood), onStart(), onEnd() }) → { cancel() } }`.
- `synth` is `speechSynthesis`-like (`speak(u)`, `cancel()`); `makeUtterance(text)` returns an object with `onstart/onend/onerror` the speaker sets.
- `speak` cancels any previous run (its `onEnd` fires once, with no further `onSection`), calls `synth.cancel()`, then queues one utterance per non-empty section. `onStart` once, at the first utterance's `onstart`; `onSection(i, mood)` at each utterance's `onstart`; `onEnd` exactly once after the last `onend`, on any `onerror`, or on `cancel()`.

- [ ] **Step 1: Failing tests** with a fake synth that records utterances and lets the test fire their events: order of `onSection` calls; `onEnd` once after the last; `onerror` on the 2nd → `onEnd` once and the 3rd's late `onstart` triggers nothing; a second `speak()` mid-run → old run's `onEnd` once and old utterances' events ignored; empty `sections` → `onStart` and `onEnd` not called, returns a no-op handle.
- [ ] **Step 2: Run `npm test` — FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run `npm test` — PASS.**
- [ ] **Step 5: Commit** `feat(mood): speak a reply one mood section at a time`.

### Task 4: Mood director

**Files:** Create `renderer/mood/director.js`; Test `test/mood-director.test.mjs`

**Interfaces:** Produces `createMoodDirector({ rateIn = 5, rateOut = 1.5 } = {}) → { set(mood, t), release(t, holdSeconds), clear(), update(t, dt) → { [mood]: weight }, current: string, changedAt: number }`.
- `set` makes `mood` the target (weight → 1, others → 0, exponential approach at `rateIn` / `rateOut` per second); `'neutral'` or `clear()` targets all 0. `release(t, s)` keeps the current mood until `t + s`, then targets neutral. A `set` after `release` cancels the pending release. Weights never negative; their sum ≤ 1.
- Also export `holdAfterReading(length: number) → number` = `Math.min(10, 4 + 0.05 * length)` (voice off), and `HOLD_AFTER_SPEECH = 2.5`.

- [ ] **Step 1: Failing tests** — after `set('smug',0)` and 1 s of 1/60 updates, `smug > 0.95`; then `set('happy',1)` + 1 s → `happy > 0.95`, `smug < 0.3`; `release(2, 2.5)` → still > 0.9 at t=4.4, < 0.1 by t=8; `set` at t=3 cancels the release; sum ≤ 1 at every step; `holdAfterReading(40) === 6`, `holdAfterReading(1000) === 10`.
- [ ] **Step 2–4: Run, implement, run.**
- [ ] **Step 5: Commit** `feat(mood): mood director`.

### Task 5: Setting, prompt, menu, Settings toggle (main process)

**Files:** Modify `main.js` (DEFAULTS ~line 79, sanitise loop ~line 203, `systemText` ~line 969, menu ~line 1189-1198), `renderer/settings.html`, `renderer/settings.js` (~lines 339, 400)

**Interfaces:**
- Consumes: `buildSystemText` (Task 1).
- Produces: `settings.moods: boolean` (default `true`, sanitised like `idleGestures`); IPC event `ui:mood` with a mood name, sent from a new "Play mood" submenu (one item per `MOOD_NAMES` entry except neutral, labels capitalised) placed after "Play gesture", plus a "Moods" checkbox next to "Idle animations"; Settings window checkbox `#s-moods` labelled "Moods" with the hint "Her face and body follow the mood of what she says."

- [ ] **Step 1: Replace `systemText(cfg)` with `buildSystemText(settings.systemPrompt, cfg, settings.moods !== false)`; add the setting, sanitising, menu items and Settings toggle following the `idleGestures` pattern.**
- [ ] **Step 2: Run `npm test` — PASS (no regressions).**
- [ ] **Step 3: Dev-copy check:** start the dev copy (CLAUDE.md command); via 9339 confirm the menu template contains "Play mood" with 8 items; open Settings via CDP, screenshot the toggle in place, toggle it, confirm `window.api.getSettings()` (or the existing getter) reflects it.
- [ ] **Step 4: Commit** `feat(mood): moods setting, prompt instruction and menu`.

### Task 6: Reply wiring (stream, sections, speech, voice-off timing)

**Files:** Modify `renderer/renderer.js` (`chat:delta` ~1818, `speak` ~1800, `sendNow` ~1842); Create `test/tools/mock-chat.mjs`

**Interfaces:**
- Consumes: Tasks 1–4. Produces in renderer scope: `const mood = createMoodDirector()` and `function setMood(name, t)` used by Tasks 7–8 and the `ui:mood` handler.
- `mock-chat.mjs`: `node test/tools/mock-chat.mjs <port> <reply-file>` serves `POST /v1/chat/completions` as SSE, streaming the reply file's text in 3-character chunks every 30 ms.

- [ ] **Step 1: Stream:** a `createTagStripper()` per reply; `chat:delta` appends only `.text`; with voice off, each `moods` entry calls `setMood` as it arrives. On reply end, `streamEl.textContent = parseReply(res.text)` sections joined with `' '` (so bubble text is tag-free).
- [ ] **Step 2: Sections:** if `settings.moods === false`, one section, mood neutral. Else `parseReply`; every section with `mood: null` (the whole reply when untagged, or text before the first tag) gets `guessMood(itsText)`. Voice on: `speak()` becomes `speaker.speak(sections, { onStart: listener.pause + state talking, onSection: setMood, onEnd: listener.resume + idle unless busy + mood.release(t, HOLD_AFTER_SPEECH) })`. Voice off: after the final text, `mood.release(t, holdAfterReading(text.length))`. Error replies: `mood.clear()`.
- [ ] **Step 3: Write `test/tools/mock-chat.mjs`.**
- [ ] **Step 4: End-to-end check:** run the mock on 8787 with `[surprised] Wait, really? [smug] Well, obviously I knew that.`; dev copy with Custom provider at `http://localhost:8787/v1`, model `mock`; send a message via CDP; sample `mood.current` and the bubble text every 100 ms: bubble never contains `[`; with voice on, `current` goes `surprised` → `smug` at the second utterance's start; with voice off, at the streamed tag. Then a reply with no tags (`Hmm, let me think.`) → `thinking`. Then send a second message mid-speech → old sections never fire after the new reply speaks.
- [ ] **Step 5: Run `npm test` — PASS. Commit** `feat(mood): reply sections drive her mood, in sync with her voice`.

### Task 7: Faces

**Files:** Create `renderer/mood/faces.js`, `test/mood-faces.test.mjs`; Modify `renderer/renderer.js` (expression block ~1677-1701, model load ~708)

**Interfaces:**
- Produces: `FACES: { [mood]: { [expressionName]: number } }` with expression names either VRM presets (`happy, angry, sad, relaxed, surprised`) or sub-morph names `Fcl_BRW_*`, `Fcl_EYE_*`, `Fcl_MTH_*` (without the `M_F00_000_00_` prefix); `MOUTH_KEYS` = names starting `Fcl_MTH_` plus `happy`; `faceValues(weights, { mouthAmp, has: Set<string> }) → { [name]: number }` — weighted sum per name, clamped 0..1, mouth keys scaled by `1 - 0.6 * mouthAmp`, names missing from `has` replaced by the recipe's `fallback` presets (each recipe may carry `fallback: { preset: value }`).
- `registerMoodExpressions(vrm) → Set<string>` — for every `Fcl_(BRW|EYE|MTH)_*` morph on the face mesh, register a custom `VRMExpression` named by the suffix (via `VRMExpressionMorphTargetBind`), and return all available names (presets + registered).
- Starting recipes (tune by screenshot): happy `{happy:.7}`; smug `{relaxed:.45, Fcl_EYE_Close:.25, Fcl_BRW_Angry:.15, Fcl_MTH_Fun:.3}`; annoyed `{Fcl_BRW_Angry:.7, Fcl_EYE_Angry:.35, Fcl_MTH_Angry:.4}`; flustered `{Fcl_BRW_Sorrow:.4, Fcl_EYE_Surprised:.2, Fcl_MTH_Fun:.2}` + blush 1; surprised `{surprised:.75}`; thinking `{Fcl_BRW_Sorrow:.2, Fcl_EYE_Close:.15, Fcl_MTH_Neutral:.4}`; sad `{sad:.6}`; curious `{Fcl_BRW_Surprised:.35, Fcl_EYE_Surprised:.15}`.

- [ ] **Step 1: Failing tests** for `faceValues`: weights `{smug:1}` with mouthAmp 0 equals the smug recipe; mouthAmp 1 scales only `Fcl_MTH_*`/`happy` by 0.4; two half-weights sum; values clamp to 1; missing names use `fallback`.
- [ ] **Step 2–4: Run, implement, run.**
- [ ] **Step 5: Frame loop:** `mood.update(t, dt)`; existing `happy`/`relaxed`/meter values are computed as today then scaled by `(1 - moodTotal)`, and `faceValues(...)` values added on top. Talking smile (`0.25 * mouthAmp`) only when no mood. Blink unchanged. `window.api.on('ui:mood', (m) => { setMood(m, t); mood.release(t, 6); })`.
- [ ] **Step 6: Screenshot check, one per mood** (dev copy, `ui:mood` via 9339, wait 1.5 s, `Page.captureScreenshot`, upper-body framing), plus each mood while `mouthAmp` is forced to 1. Tune recipes until each reads at a glance as its mood and no two look alike; no eye/mouth clipping. Save the final screenshots in the scratchpad and show them to the user.
- [ ] **Step 7: Commit** `feat(mood): mood faces`.

### Task 8: Blush

**Files:** Create `renderer/mood/blush.js`; Modify `renderer/renderer.js`

**Interfaces:** `createBlush(vrm) → { set(amount: number), dispose() } | null` — `null` when no VRoid face mesh (`/Face/` mesh with `Fcl_` morphs) is found. Drawn as two soft pink radial-gradient quads parented to the head bone, positioned at the cheeks (located from face mesh bounds), depth-tested, not casting shadows, opacity = `0.55 * amount`. Driven by `FACES.flustered.blush` × flustered weight (add `blush: 1` to that recipe, ignored by `faceValues`).

- [ ] **Step 1: Implement and wire.**
- [ ] **Step 2: Screenshot check:** flustered close-up from front and with her head turned (during a head turn and while pacing): blush sits on the cheeks, never floats in front of hair or shows through the back of the head. Kurisu GLB: no error, no blush.
- [ ] **Step 3: Commit** `feat(mood): blush when flustered`.

### Task 9: Body (gestures, hand-to-chin, head moves, gating)

**Files:** Create `renderer/mood/body.js`, `test/mood-body.test.mjs`; Modify `renderer/renderer.js` (`setupGestures` ~327-705, `armTarget` ~1402, `runGestures` ~1339, `postureTarget` ~1206, head springs, `playGesture` ~1354)

**Interfaces:**
- Produces `MOOD_BODY: { [mood]: { arm?: string, leg?: string, posture?: {lean, headX, headY, headZ}, head?: 'shake'|'tilt'|'nod', gaze?: 'away'|'up', shrug?: number } }`:
  happy `{arm:'armswing'}`; smug `{arm:'back', posture:{headX:.05}}`; annoyed `{arm:'hips', leg:'tap', head:'shake'}`; flustered `{arm:'hair', gaze:'away', posture:{headY:.12, headX:-.04}}`; surprised `{posture:{lean:.05, headX:.04}, shrug:.5}`; thinking `{arm:'chin', gaze:'up', posture:{headZ:.05}}`; sad `{arm:'front', posture:{headX:-.1, lean:-.03}}`; curious `{head:'tilt', posture:{lean:-.04, headZ:.08}}`; neutral `{}`.
- `moodPosture(weights) → {lean, headX, headY, headZ}` — weighted sum of `posture`. `headMove(kind, k) → {x, y, z}` radians for a move `k` seconds after it started: shake (two side turns, 0.9 s), tilt (ease in/hold), nod (one dip, 0.5 s); zero after it ends.
- New arm pose `'chin'` (solved in `setupGestures` like the others: one hand under the chin, the other arm across her waist supporting that elbow), length 10 s like `front`.

- [ ] **Step 1: Failing tests** for `moodPosture` (weighted, additive) and `headMove` (zero at k<0 and after the end; shake crosses zero twice).
- [ ] **Step 2–4: Run, implement, run.**
- [ ] **Step 5: Wire:** `postureTarget` adds `moodPosture`; gaze target nudged by `gaze`; `head` moves added to the head springs; `shrug` added to the shoulder shrug. On each `setMood` to a new mood (and every 10–14 s while it continues, at 0.6× intensity), if `settings.idleGestures !== false` and no manual gesture or clip is playing, put the mood's `arm`/`leg` on `armCh`/`legCh` with `mood: true` for that gesture's usual length; `runGestures` no longer clears `mood: true` channels while talking and skips random picks while `mood.current !== 'neutral'`. Idle animations off → clear `mood: true` channels within one frame. `playGesture('chin')` and the menu's "Play gesture" gain "Hand to chin".
- [ ] **Step 6: Screenshot check, every mood × idle animations on/off, full framing**: the gesture strikes and relaxes back after its length; hand-to-chin touches the chin without clipping into face, hair or coat (keepout still applies); head shake/tilt read clearly; nothing moves below the neck with idle animations off. Plus a mood switch mid-gesture (annoyed → smug) blends without a snap. Show the user a screenshot strip.
- [ ] **Step 7: Commit** `feat(mood): mood gestures, hand to chin, head moves`.

### Task 10: Full check, docs, release

**Files:** Modify `README.md` (a "Moods" section: what it does, the setting, that it works with any provider, the tag list for custom prompts), `package.json` version.

- [ ] **Step 1: Run `npm test` — all PASS.**
- [ ] **Step 2: End-to-end on the dev copy with the mock server** for each Review Focus case; then one real provider reply (the user's configured provider is not used: run in scratch with the mock only, unless the user offers a key).
- [ ] **Step 3: Packaged check:** `npx electron-builder --win dir --publish never --config dist/private-build.json`, run `dist\win-unpacked\Project Makise.exe --user-data-dir=<scratch>\ud2`, screenshot one mood.
- [ ] **Step 4: Request a whole-branch code review; fix findings.**
- [ ] **Step 5: Merge `feature/mood` to `main`, `npm version 0.6.0 --no-git-tag-version`, commit, push** (after the user's go).
- [ ] **Step 6: `npm run release:private`, publish with notes, verify assets and `latest.yml` sha512** (CLAUDE.md Releasing steps 2-4, after the user's go).
- [ ] **Step 7: Update the memory note** `makise-mood-expressions.md` with what shipped, where, how it was tested, the version, and the user's reaction.
