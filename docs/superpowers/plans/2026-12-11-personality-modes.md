# Personality Modes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The same Makise in switchable modes (Kurisu, Gentle, Sarcastic, Focus, Study buddy, and the user's own) that set her manner in chat and in the lines she says on her own.

**Architecture:** CommonJS modules in a new `modes/` folder hold the included modes, the saving rules, the short commands and the prompt text. `main.js` asks them for the active mode and feeds the result to the chat prompt, `reactions/` and the pages. The pages get ready-made values (`settings.active`) and never work out a mode themselves.

**Tech Stack:** Electron 45, plain CommonJS in the main process, plain ES modules in the page, `node:test`. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-11-personality-modes-design.md` (the mode texts and settings are copied from its tables word for word)

## Global Constraints

- Mode ids: `kurisu` (default), `gentle`, `sarcastic`, `focus`, `study`; own modes match `/^own-[a-z0-9]{1,20}$/`, at most 20.
- Name: 1-30 characters after trimming, unique ignoring case, none of `[ ] : |` or line breaks. Manner: at most 2,000 characters, may be empty.
- `speaksUp`: `usual|off|quiet|normal|chatty`. If the usual level is `off`, every mode is off. `gestures`: `calm|normal|lively`.
- `leans` and `rare`: mood names without `neutral`, never in both (a mood in both stays in `leans`).
- `voice`: `null` (as usual) or `{ name, pitch, rate }`, pitch and rate 0.5-2.
- Settings keys: `mode`, `modeEdits`, `ownModes`; `systemPrompt` keeps its key and is now "Who she is" (at most 4,000 characters).
- Memory, tools, looks, wake words, the conversation and the user's own reaction lines are the same in every mode.
- A switch never clears the chat and never changes the manner or voice of a reply already being written.
- Built-in lines are original, never quotes from the show: the repository is public.
- New page events go in `EVENTS` in `preload.js`. Anything `frame()` uses is declared above it.
- Tests with `npm test`. Dev copy only with a scratch `--user-data-dir`. Never commit `models/`. No merge, push or release without the user's yes.

## Review Focus

1. **The main process restarts or is updated with a damaged or hand-edited settings file** (`mode` names a deleted mode, `ownModes` is not a list): she starts as Kurisu and nothing crashes. (Task 1)
2. **A message that only mentions a mode** ("what does focus mode do?", "be gentle with the cat"): nothing switches. (Task 2)
3. **A switch from the menu while a reply is being written or Settings has unsaved edits:** the reply keeps its voice, and the edits and the switch both survive. (Tasks 4 and 6)
4. **A mode named with `&`, quotes or HTML** ("R&D", "<b>Boss</b>"): shown exactly as typed in the menu, the badge and Settings. (Tasks 4 and 6)
5. **A mode's natural voice was removed:** she speaks in the usual voice, with the usual pitch and speed, never goes silent. (Task 5)

---

### Task 1: The modes and how they are saved

**Files:** Create `modes/builtin.js`, `modes/index.js`, `test/modes.test.js`. Modify `package.json` (build `files`: add `"modes/**/*"` after `"mood/**/*"`).

**Interfaces (produces):**
- A mode: `{ id, base, name, manner, speaksUp, gestures, leans, rare, voice }`; `base` is an included id (its own id for included modes).
- `modes/builtin.js`: `BUILT_IN_MODES` (array, in the order above), `CORE_PROMPT`, `OLD_DEFAULT_PROMPT` (the v0.10.0 default, moved here from `main.js`)
- `modes/index.js`:
  - `allModes(settings) -> mode[]`: included ones with their edits, then own ones; always valid, whatever is in `settings`
  - `activeMode(settings) -> mode`: falls back to `kurisu`
  - `splitModes(list) -> { modeEdits, ownModes } | { error }`: what the Settings page sends to what is saved. Included modes keep only fields that differ from the original
  - `effective(settings) -> { id, name, base, level, voice, gestures, rare }`
  - `migrateModes(saved) -> patch`: settings to overwrite when a file from before this version is loaded

- [ ] **Step 1: Write the failing tests** in `test/modes.test.js`:

```js
test('five included modes, all valid', () => {
  assert.deepEqual(allModes({}).map((m) => m.id), ['kurisu', 'gentle', 'sarcastic', 'focus', 'study']);
  assert.deepEqual(allModes({}).map((m) => m.name), ['Kurisu', 'Gentle', 'Sarcastic', 'Focus', 'Study buddy']);
  assert.deepEqual(splitModes(allModes({})), { modeEdits: {}, ownModes: [] });
});
test('damaged settings still give Kurisu', () => {
  for (const bad of [{}, { mode: 'own-gone' }, { mode: 7, modeEdits: 'x', ownModes: {} }, { ownModes: [null, { id: '../x' }, { id: 'own-a', name: '[x]' }] }]) {
    assert.equal(activeMode(bad).id, 'kurisu');
    assert.equal(allModes(bad).length, 5);
  }
});
test('only what differs is saved', () => {
  const list = allModes({});
  list[1] = { ...list[1], manner: 'Softer.' };
  const saved = splitModes(list);
  assert.deepEqual(saved, { modeEdits: { gentle: { manner: 'Softer.' } }, ownModes: [] });
  assert.equal(allModes(saved)[1].manner, 'Softer.');
  assert.equal(allModes(saved)[1].gestures, 'calm');
});
test('names must be usable and unique', () => {
  const own = (o) => splitModes([...allModes({}), { ...allModes({})[1], id: 'own-a', name: 'Mine', ...o }]);
  assert.equal(own({}).ownModes[0].base, 'gentle');
  for (const name of ['', '   ', 'a]b', 'x'.repeat(31), 'GENTLE']) assert.ok(own({ name }).error, name);
  assert.equal(own({ name: 'R&D <b>' }).ownModes[0].name, 'R&D <b>');
});
test('bad fields fall back to the base mode', () => {
  const saved = { ownModes: [{ id: 'own-a', base: 'focus', name: 'A', manner: 5, speaksUp: 'loud', gestures: null, leans: ['happy', 'x'], rare: ['happy', 'sad', 'neutral'], voice: { name: 'V', pitch: 9, rate: 'x' } }] };
  const m = allModes(saved)[5];
  assert.deepEqual([m.speaksUp, m.gestures, m.leans, m.rare], ['quiet', 'calm', ['happy'], ['sad']]);
  assert.deepEqual(m.voice, { name: 'V', pitch: 2, rate: 1.05 });
});
test('effective level: usual, the mode, and Off always wins', () => {
  const level = (mode, reactionLevel) => effective({ mode, reactionLevel }).level;
  assert.deepEqual([level('gentle', 'chatty'), level('focus', 'chatty'), level('focus', 'off')], ['chatty', 'quiet', 'off']);
});
test('updating: an untouched prompt becomes the new core', () => {
  assert.deepEqual(migrateModes({ systemPrompt: OLD_DEFAULT_PROMPT }), { systemPrompt: CORE_PROMPT, mode: 'kurisu' });
  assert.deepEqual(migrateModes({}), {});
  assert.deepEqual(migrateModes({ systemPrompt: 'P', mode: 'gentle' }), {});
});
test('updating: an edited prompt is kept, in a mode of its own', () => {
  const p = migrateModes({ systemPrompt: 'You are a pirate.' });
  assert.equal(p.systemPrompt, undefined);
  const m = activeMode({ systemPrompt: 'You are a pirate.', ...p });
  assert.deepEqual([m.id, m.name, m.manner, m.base, m.speaksUp], ['own-before', 'My prompt', '', 'kurisu', 'usual']);
  assert.deepEqual([m.leans, m.rare], [[], []]);
});
```

  Also: at most 20 own modes (the 21st gives `error`), and deleting the mode in use from the list makes `activeMode` return `kurisu`.
- [ ] **Step 2:** Run `npm test`. Expected: FAIL, `Cannot find module '../modes/index.js'`.
- [ ] **Step 3:** Write `modes/builtin.js` from the spec's tables, then `modes/index.js`. `effective().voice` is the mode's `voice` (`null` = as usual).
- [ ] **Step 4:** Run `npm test`. Expected: all pass (401 existing plus the new ones).
- [ ] **Step 5:** Commit: `feat(modes): the included modes and how they are saved`

---

### Task 2: Asking for a mode

**Files:** Create `modes/command.js`, `modes/prompt.js`, `test/modes-command.test.js`, `test/modes-prompt.test.js`. Modify `tools/tags.js`, `test/tools-tags.test.js`.

**Interfaces:**
- Consumes: mode objects from Task 1.
- Produces:
  - `matchModeCommand(text, modes) -> id | null`
  - `findMode(name, modes) -> id | null`: ignores case, spaces around, `-` against space, and a trailing " mode"
  - `mannerText(mode, { moods }) -> string`; `''` when the manner is empty and no moods are set (or `moods` is false)
  - `modeInstruction(modes, active) -> string`
  - `parseToolTags(text)` also returns `mode: string | null`, the last `[mode: NAME]` in the reply; the stripper hides it and holds an unfinished one

- [ ] **Step 1: Write the failing tests:**

```js
const id = (t) => matchModeCommand(t, [...allModes({}), { ...allModes({})[0], id: 'own-a', name: 'R&D' }]);
test('short commands', () => {
  for (const t of ['focus mode', 'Focus mode.', 'Makise, focus mode please', 'hey makise switch to focus', 'go into focus mode', 'change to Focus', 'be focus'])
    assert.equal(id(t), 'focus', t);
  for (const t of ['study buddy mode', 'Study-buddy mode!', 'please switch to study buddy']) assert.equal(id(t), 'study', t);
  for (const t of ['back to normal', 'go back to normal', 'normal mode', 'switch back to Kurisu']) assert.equal(id(t), 'kurisu', t);
  assert.equal(id('switch to R&D'), 'own-a');
});
test('mentions are not commands', () => {
  for (const t of ['what does focus mode do?', 'explain focus mode on iPhones', 'be gentle with the cat', 'gentle', 'Christina', 'focus', 'is it back to normal', ''])
    assert.equal(id(t), null, t);
});
test('a mode of the user named Normal wins over "back to normal"', () => {
  const modes = [...allModes({}), { ...allModes({})[0], id: 'own-n', name: 'Normal' }];
  assert.equal(matchModeCommand('normal mode', modes), 'own-n');
});
```

  In `test/modes-prompt.test.js`: `mannerText` for Gentle contains its manner, "Gentle mode", "happy, curious" and "annoyed, smug"; with `moods: false` it names no mood; an empty manner with no moods gives `''`; `modeInstruction` names every mode, the current one and `[mode: `.
  In `test/tools-tags.test.js`: `parseToolTags('[happy] Sure. [mode: Gentle]')` gives `mode: 'Gentle'`, text `'[happy] Sure. '` and no actions; the tag fed one character at a time never releases any of it; `[model: x]` is left as text.
- [ ] **Step 2:** Run `npm test`. Expected: FAIL on the missing modules and the missing `mode` field.
- [ ] **Step 3:** Implement. `mannerText` starts `How you act right now (NAME mode): ` and ends `Where this differs from the text above, or from your earlier replies, this wins.` Mood sentences: `You lean towards these moods: ...` and `You rarely show these: ...`. `modeInstruction` says: the user can switch how you act; the modes by name; the current one; write `[mode: NAME]` only when the user asks you to change your manner and one of them fits; it counts from your next reply; never mention the tag.
- [ ] **Step 4:** Run `npm test`. Expected: all pass.
- [ ] **Step 5:** Commit: `feat(modes): short commands, prompt text and the hidden tag`

---

### Task 3: The lines she says on her own

**Files:** Create `reactions/lines-gentle.js`, `reactions/lines-sarcastic.js`, `reactions/lines-focus.js`, `reactions/lines-study.js`. Modify `reactions/lines.js`, `reactions/prompt.js`, `reactions/index.js` and their three tests.

**Interfaces:**
- Consumes: `mannerText` (Task 2), `effective` fields `base`, `rare` (Task 1).
- Produces:
  - `LINE_SETS: { kurisu: BUILT_IN, gentle, sarcastic, focus, study }` from `reactions/lines.js`; `BUILT_IN` stays exported
  - `picker.pick(pool, own, { workMs, set = 'kurisu' })`; an unknown set means `kurisu`
  - `reactionRequest({ ..., manner = '' })`, placed after `persona` and before `STYLE`
  - `createReactions({ ..., getMode = () => ({ manner: '', set: 'kurisu' }) })`

- [ ] **Step 1: Write the failing tests:**
  - every set has exactly the ten pools of `BUILT_IN`, at least 3 lines per pool; every line at most 120 characters with a mood from `MOOD_NAMES`; all texts unique across all sets
  - no line uses a mood its own mode lists as rare; no set but `kurisu` contains "Christina"
  - `pick('drag', none, { set: 'gentle' })` only returns gentle lines; `set: 'nope'` returns Kurisu's; own lines join every set
  - "two hours" lines in every set have `upTo: 3 * 3600000`
  - `reactionRequest({ manner: 'MANNER' })` contains it after the persona; without it the request contains neither "Christina" nor "stern"
  - in `reactions-index.test.js`: with `getMode: () => ({ manner: 'M', set: 'focus' })` the AI request contains `M`, and the built-in, click and drag lines come from the focus set
- [ ] **Step 2:** Run `npm test`. Expected: FAIL on `LINE_SETS`.
- [ ] **Step 3:** Remove the three "Your manner" sentences from `STYLE`, keeping "Use your own words, never quotes from a show or game." there for every mode. Write the line sets. The voice of each, to match:
  - Gentle: `Welcome back. I'm glad to see you.` / `You've been at it for a long while. Let's rest your eyes a little.`
  - Sarcastic: `Oh good, you're back. The cursor and I were running out of things to discuss.` / `Being dragged across a desktop. Exactly how I pictured my career.`
  - Focus: `Welcome back.` / `Two hours. Take five minutes.`
  - Study buddy: `Back again? Tell me one thing you remember from before the break.` / `Good stopping point. Breaks help it stick.`
- [ ] **Step 4:** Run `npm test`. Expected: all pass, including "the ten lines the user approved".
- [ ] **Step 5:** Commit: `feat(modes): every mode has its own lines and manner when she speaks up`

---

### Task 4: Switching, in the main process

**Files:** Modify `main.js` (`DEFAULTS`, `loadSettings`, `publicSettings`, `sanitizeSettings`, `settings:save`, `systemText`, `chat:send`, `reactions()`, `openSettingsWindow` callers, `menu:show`), `preload.js`, `renderer/renderer.js` (badge only), `renderer/style.css`. Create `modes/menu.js`, `test/modes-menu.test.js`.

**Interfaces:**
- Consumes: everything above.
- Produces:
  - `publicSettings()` gains `active` (= `effective(settings)`), `modes` (= `allModes(settings)`), `modeOriginals` (= `BUILT_IN_MODES`), `corePrompt`
  - `useMode(id) -> boolean` in `main.js`: checks the id, saves, sets the reaction level, calls `pushSettings()`
  - IPC `mode:use` (invoke, id) as `window.api.useMode(id)`; resolves to `publicSettings()`
  - `settings:save` accepts `modes: mode[]`
  - the `chat:send` result gains `active` (the mode the reply was written in) and `switched: string | null` (the new mode's name)
  - `modeMenu(modes, activeId, onPick) -> menu items` and `levelLabel(settings) -> string` in `modes/menu.js`

- [ ] **Step 1: Write the failing tests** in `test/modes-menu.test.js`: one radio item per mode, only the active one checked, `R&D` labelled `R&&D` (Windows eats a single `&`), `onPick` gets the id; `levelLabel` gives `Speaks up on her own` normally, `Speaks up on her own (Focus: Quiet)` in Focus, and the plain label when the usual level is `off`.
- [ ] **Step 2:** Run `npm test`. Expected: FAIL on the missing module.
- [ ] **Step 3: Implement the menu module and the settings side.**
  - `DEFAULTS`: `systemPrompt: CORE_PROMPT`, `mode: 'kurisu'`, `modeEdits: {}`, `ownModes: []`. `loadSettings` applies `migrateModes(saved)` over `saved`.
  - `settings:save` runs `splitModes` first and returns its `error` before anything is changed. If the mode in use is gone, `settings.mode` becomes `kurisu`.
  - `reactions().setLevel` is called only when `effective(settings).level` or the active mode changed, because each call drops her waiting line. Use it in `useMode`, in `settings:save` and in the level menu. `createEngine` starts with the effective level.
  - `reactions()` passes `getMode: () => ({ manner: mannerText(mode, { moods }), set: mode.base })`.
- [ ] **Step 4: Implement the chat side.**
  - At the top of `chat:send`, before the key check: `matchModeCommand`, then `useMode`. Then take `const active = effective(settings)` and the system text for this reply; the second request (after a lookup) uses the same mode.
  - `systemText`: the base is `systemPrompt` plus `mannerText`; `modeInstruction` joins the `fixed` list.
  - After the reply: a `[mode: ...]` found by `findMode` calls `useMode`, unless `forced` is true (she has just read the screen or clipboard) or the chat was cleared meanwhile. An unknown name is ignored.
  - Errors also carry `switched`, so a switch without an API key still shows.
- [ ] **Step 5: Menu and badge.** "Personality" submenu after "Voice replies" (`modeMenu`, a separator, "Edit personalities..." which opens Settings with `{ focus: 'persona' }`). In `renderer.js` a `modebadge` span reading `NAME mode` (no second "mode" if the name ends with it), set with `textContent`, next to the `noted` badge; on an error it goes on a line of its own. It looks like `.noted` in all three themes.
- [ ] **Step 6:** Run `npm test`. Expected: all pass. Then start the dev copy in a scratch folder and check over CDP: `focus mode` without a key switches and shows the badge beside the key error; the menu switches; a restart keeps the mode; a v0.10.0 `settings.json` (once with the old default prompt, once edited) loads as designed.
- [ ] **Step 7:** Commit: `feat(modes): switch by asking her or from the right-click menu`

---

### Task 5: Voice, moods and gestures

**Files:** Create `renderer/speech/voice-choice.js`, `renderer/mood/liveliness.js`, `test/voice-choice.test.mjs`, `test/mood-liveliness.test.mjs`. Modify `renderer/mood/guess.js`, `test/mood-guess.test.mjs`, `renderer/renderer.js`.

**Interfaces:**
- Consumes: `settings.active` and `res.active` (Task 4).
- Produces:
  - `chooseVoice(usual, mode, isInstalled) -> { name, pitch, rate }`; `usual` and `mode` have that same shape, `mode` may be `null`
  - `guessMood(text, rare = [])`
  - `tuneGestures(options, gestures) -> options`: takes and returns the `[name, weight]` lists of `pickArm` and `pickLeg`
  - `speak(text, sections, active = settings.active)`

- [ ] **Step 1: Write the failing tests:**

```js
const usual = { name: 'Zira', pitch: 1.1, rate: 1.05 }, mode = { name: 'kokoro:bf_emma', pitch: 1, rate: 0.9 };
test('the mode voice, or the whole usual voice when it is gone', () => {
  assert.deepEqual(chooseVoice(usual, null, () => true), usual);
  assert.deepEqual(chooseVoice(usual, mode, () => true), mode);
  assert.deepEqual(chooseVoice(usual, mode, () => false), usual);
});
const chance = (o) => 1 - o.find(([k]) => k === 'none')[1] / o.reduce((s, [, w]) => s + w, 0);
const arms = [['none', 0.25], ['hips', 0.25], ['pace', 0.5]];
test('calm halves the chance and drops the restless ones', () => {
  const calm = tuneGestures(arms, 'calm');
  assert.ok(!calm.some(([k]) => ['pace', 'tap', 'legswing'].includes(k)));
  assert.ok(Math.abs(chance(calm) - 0.375) < 1e-9);
  assert.equal(chance(tuneGestures([['none', 0.35], ['tap', 0.35], ['legswing', 0.3]], 'calm')), 0);
});
test('normal is unchanged, lively is 1.5 times with a ceiling of 0.95', () => {
  assert.deepEqual(tuneGestures(arms, 'normal'), arms);
  assert.ok(Math.abs(chance(tuneGestures(arms, 'lively')) - 0.95) < 1e-9);
  assert.ok(Math.abs(chance(tuneGestures([['none', 0.6], ['hips', 0.4]], 'lively')) - 0.6) < 1e-9);
});
test('a rare mood is never guessed', () => {
  assert.equal(guessMood('Obviously.'), 'smug');
  assert.equal(guessMood('Obviously.', ['smug']), 'neutral');
});
```

- [ ] **Step 2:** Run `npm test`. Expected: FAIL on the missing modules.
- [ ] **Step 3: Implement and connect in `renderer.js`.**
  - `speak` works out the voice once with `chooseVoice` and keeps it for the whole reply, also for the fallback from natural to Windows (`toWindows`). `naturalVoice`, `getVoice`, `windowsUtterance` and `warmSpeech` read that choice instead of `settings.voice*`. `isInstalled('')` is true (Automatic).
  - `sendNow` passes `res.active` to `speak` and its `rare` to `guessMood`; lines on her own use `settings.active`. "Test voice" passes its values as the choice, replacing the swap of `settings.voice*`.
  - `pickArm` and `pickLeg` go through `tuneGestures(options, settings.active.gestures)`.
  - In `strikeMoodGesture`, calm leaves out the leg gesture and the repeat (`moodStrikeAt` stays `Infinity`). Gestures from the menu are not touched.
- [ ] **Step 4:** Run `npm test`. Expected: all pass. In the dev copy: the normal voice and "Test voice" still work, and her gestures in Focus show no pacing or tapping over two minutes.
- [ ] **Step 5:** Commit: `feat(modes): voice, guessed moods and gestures follow the mode`

---

### Task 6: The Personality page

**Files:** Create `renderer/modes-editor.js`, `test/modes-editor.test.mjs`. Modify `renderer/settings.html` (the `persona` page), `renderer/settings.js`, `renderer/settings.css`, `README.md`.

**Interfaces:**
- Consumes: `settings.modes`, `modeOriginals`, `corePrompt`, `active`; `window.api.useMode(id)`; `saveSettings({ modes })` (Task 4).
- Produces, in `modes-editor.js` (no page code, so it can be tested):
  - `createEditor(modes, originals, newId = () => 'own-' + Date.now().toString(36)) -> editor`
  - `editor.list`, `editor.current`, `select(id)`, `change(patch)`, `duplicate() -> mode`, `remove()`, `reset()`, `isOwn()`, `isSaved(id)`, `markSaved(modes)`

- [ ] **Step 1: Write the failing tests:** `duplicate()` of Gentle gives base `gentle`, name `Gentle copy`, then `Gentle copy 2`, at most 30 characters, and selects it; duplicating an own mode keeps its base; `remove()` works only on own modes and selects the mode before it; `reset()` brings back every field of an included mode; a mood added to `leans` leaves `rare`, and the other way round; `isSaved` is false for a new mode until `markSaved`.
- [ ] **Step 2:** Run `npm test`. Expected: FAIL on the missing module.
- [ ] **Step 3: Build the page** as sketched in the spec, with the existing `card`, `field`, `grid2`, `ghost` and `switchrow` styles. "How she acts" shows its character count. "Reset to original" also sits under "Who she is".
  - "Use this mode" calls `useMode` at once. It is off for a mode not saved yet, with the hint "Save first to use it."
  - Deleting asks with `confirm`, like removing the voice files does.
  - The voice switch shows the voice list, pitch and speed for the mode, and its own "Test voice". Share the code that fills the Voice page's list. Picking a natural voice disables pitch there too.
  - Names are put in with `textContent` or `value`, never `innerHTML`.
- [ ] **Step 4: Connect it.** Save sends `modes: editor.list` and never the mode in use. On `settings:changed` with unsaved edits only the "in use" mark is refreshed. `settings:focus` with `persona` opens this page. A refused name keeps the edits and shows the error from `splitModes`.
- [ ] **Step 5:** Run `npm test`. Expected: all pass. In the dev copy, with screenshots in all three themes: edit, duplicate, delete the mode in use, a duplicate name refused, a mode named `R&D <b>`, and a switch from the menu with unsaved edits open and then Save (both survive). The page must not cover her.
- [ ] **Step 6:** README: a "Personality modes" section (the five modes, making your own, asking her, what stays shared), the `modes/` folder in the file list, and the lines about the personality text corrected.
- [ ] **Step 7:** Commit: `feat(modes): edit and make modes in Settings`

---

### Task 7: The whole thing

**Files:** Only fixes; memory note `makise-personality-modes.md`.

- [ ] **Step 1:** Run `npm test`. Expected: 0 failures.
- [ ] **Step 2:** Dev copy in a scratch folder, with a local stand-in for the AI service (custom provider) that logs each request: for every mode the request holds the core, that manner and no other mode's manner; `[mode: Gentle]` in a reply switches from the next request, and is ignored after a `[clipboard]` lookup; "Say something now" follows the mode.
- [ ] **Step 3:** Switch from the menu while she is speaking: the reply ends in the old voice, the next one uses the new.
- [ ] **Step 4:** Packaged check: `npx electron-builder --win dir --publish never`, start it with a scratch `--user-data-dir`, switch a mode. This proves `modes/` is in the build. `dist/private-build.json` is an old copy without `modes/`; `npm run release:private` must rewrite it, so check that it lists `modes/**/*` before any private build is published.
- [ ] **Step 5:** Update the memory note, then show the user screenshots and the new lines, and say what is still open: how well each real AI service holds each manner.
- [ ] **Step 6:** Ask before merging, pushing or releasing. After a release, update `H:\claude\makise-roadmap.md` (row 7 and its section).
