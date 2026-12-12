# Proactive Reactions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (native, in one session, one independent review at the end). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** She greets, remarks on long work and the time of day, reacts to clicks and drags, and sometimes speaks unprompted, within strict limits and never while the user is busy.

**Architecture:** CommonJS modules in `reactions/` decide in the main process (pure rules with an injected clock and randomness); `main.js` feeds them and makes the AI request apart from the chat history. The page shows the line in the chat or in a bubble, speaks it, and plays the mood or a nudge.

**Tech Stack:** Electron 45 (`powerMonitor`), Windows PowerShell 5.1 for the busy check, plain ES modules in the page, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-11-proactive-reactions-design.md`

## Global Constraints

- Levels (max per day / gap / unprompted after): `off` none; `quiet` 3 / 2 h / never, only back and work; `normal` 8 / 45 min / 60-150 min; `chatty` 20 / 15 min / 25-60 min. Default `normal`.
- Back: away >= 15 min; long >= 3 h. Work: every 2 h without a 5 min break. Morning 5-11, midday 12-14, night 0-5 (end hour excluded), each once a day.
- Speak only with 3 s <= idle < 5 min; a pending line is dropped after 10 min; a busy result is tried again after 60 s.
- Unprompted and time-of-day lines wait until 10 min after the last chat.
- Click reaction every 20 s; click line chance 0.2 and every 2 min; 4 clicks in 6 s = `poked`; drag line every 10 min. Touch lines never count towards the day or the gap.
- AI: 15 s, no retries, 1 in 3 lines built-in, a 429 means built-in only for 1 h, a line is at most 200 characters. Silent fallback.
- Settings keys: `reactionLevel`, `reactionSource` (`gemini` default, `chat`, `builtin`), `reactionFacts` (`true`), `reactionLines` (`''`, at most 4000 characters).
- Nothing about windows or programs is logged, stored or sent. The user's own lines never go into a reaction request.
- Anything `frame()` uses is declared above it. New page events go in the `EVENTS` list in `preload.js`.
- Tests with `npm test`, never bare `node --test`. Dev copy only with a scratch `--user-data-dir`. Never commit `models/`. No merge, push or release without the user's yes.

## Review Focus

1. **Picked up while the bubble appears or goes away:** her window changes height mid-drag; she must stay under the cursor. (Task 5)
2. **The PC sleeps for hours:** timers stop, then resume. One greeting on return, no burst of missed lines, and the sleep is not counted as work. (Task 1)
3. **A program that crashed while using the microphone** stays marked as using it in Windows. She must not be silenced forever: it only counts if that program is running. (Task 3)
4. **The user starts chatting, or a fullscreen app opens, while the AI is writing:** the line is dropped, not shown late over their work. (Task 4)
5. **The AI answers with tags, quotes, several lines or an essay:** one clean line, or a built-in one; no tool or memory tag is ever acted on. (Task 2)

---

### Task 1: The rules

**Files:** Create `reactions/engine.js`, `reactions/store.js`, `test/reactions-engine.test.js`, `test/reactions-store.test.js`.

**Interfaces (produces):**
- `LEVELS`, `LEVEL_NAMES`
- `createEngine({ now, random, saved, level }) -> engine`
  - `setLevel(name)`
  - `tick({ idle, locked, blocked, lastChatAt }) -> null | { kind, long, awayMs, workMs }`; `kind` is `back|work|morning|midday|night|chat`. `idle` in seconds. The same pending event is offered again until settled.
  - `spoke(event)` counts it and marks once-a-day kinds; `postpone()` waits 60 s; `drop()`
  - `touch(kind, { opening }) -> { react, line }` with `kind` `click|drag`, `line` `null|'click'|'poked'|'drag'`
  - `snapshot()`: `{ day, count, lastLineAt, lastSeen, done }`
- `createStore(file) -> { load(), save(obj) }`: temp file and rename; a broken file becomes `.bad` and loads as `{}`.

- [ ] **Step 1: Failing tests**, with a fake clock starting Wednesday 10:00 local and `random: () => 0.5`:
  - idle 14 min then 3 s: `null`; 15 min: `back`, `long: false`; 3 h: `long: true`
  - `locked: true` for 20 min counts as away even with `idle: 0`
  - no ticks for 8 h: exactly one `back` with `awayMs` about 8 h, then nothing for 45 min; no `work` until 2 h later
  - a new engine with `saved.lastSeen` 20 min ago: `back`; 5 min ago: `null`; no `lastSeen`: `null`
  - 2 h active: `work`; a 5 min break at 1 h 50 restarts the count; a 4 min one does not; again at 4 h
  - back at 07:00 gives `morning` with `awayMs`, and no second morning line that day; in `quiet` it is `back`
  - midday at 12:00 and night at 00:30 once each; at 14:00 and 05:00 not midday or night
  - `chat` comes 105 min after the last line on `normal` (middle of 60-150), never on `quiet`
  - day limit 8: the ninth is refused, and allowed after midnight; a gap of 44 min is refused, 45 min allowed; restart keeps both
  - `blocked`, idle 1 s, or idle 6 min: `null`; the pending line returns at 3 s idle; dropped after 10 min
  - `postpone()`: `null` for 60 s, then offered again
  - last chat 9 min ago holds `chat` and `midday`, not `back` or `work`
  - `off`: always `null`, and `touch` gives `{ react: false, line: null }`
  - touch: second click within 20 s `react: false`; random 0.1 gives `'click'`, 0.5 gives `null`; a closing click never gives `'click'`; fourth click in 6 s gives `'poked'`; drag line once in 10 min; none change `count`
  - the clock set back 3 h does not block lines for longer than one gap
  - store: round trip; broken file gives `{}` and leaves `.bad`
- [ ] **Step 2:** `npm test`: the new files fail with "Cannot find module".
- [ ] **Step 3:** Implement. Order when several are due: back, work, time of day, chat. The random wait for `chat` is drawn once after each line.
- [ ] **Step 4:** `npm test` passes. Commit `feat(reactions): when she may speak up`.

### Task 2: Her lines

**Files:** Create `reactions/lines.js`, `reactions/prompt.js`, `test/reactions-lines.test.js`, `test/reactions-prompt.test.js`.

**Interfaces:**
- Consumes: `event` from Task 1; `moodInstruction`, `stripMoodTags`, `MOOD_NAMES`, `MOOD_ALIASES` (`mood/prompt.js`), `parseMemoryTags`, `parseToolTags`.
- Produces:
  - `BUILT_IN`: `{ back, long, work, morning, midday, night, chat, click, poked, drag }`, arrays of `{ text, mood }`
  - `parseOwnLines(text) -> { back: [...], ... }`; `poolFor(event) -> key` (`back` with `long` gives `long`)
  - `createPicker({ random, recent = [] }) -> { pick(pool, own) -> { text, mood, own }, recent }`
  - `reactionRequest({ event, persona, moods, facts, now, recent }) -> { system: { fixed, changing }, user }`
  - `cleanLine(raw) -> { text, mood } | null`
  - `ownLinesNote(lines) -> string`: `[You said on your own at 14:05: "..."] ` for up to the last 3, else `''`

- [ ] **Step 1: Failing tests**
  - the ten approved lines are in `BUILT_IN` word for word; at least 60 in all and at least 4 per pool; every mood is in `MOOD_NAMES`; none over 120 characters; no duplicates
  - no line repeats within the last 15 picks when the pool allows it; a pool smaller than that still always gives a line, never the same twice running
  - `parseOwnLines('back: Hey.\r\n\r\nJust a thought\nnote: keep this')`: back `Hey.`, chat `Just a thought` and `note: keep this`; own lines are cut at 200 characters
  - the request holds the persona, the local time, "3 hours" for such an absence, the recent lines and the facts; with `facts: ''` no memory text; it never contains tool or memory instructions
  - `cleanLine('[smug] "Back already?"')` gives `{ text: 'Back already?', mood: 'smug' }`; two lines are joined with a space; `[open site: https://x.com]` and `[remember: x]` are removed; tags only, empty, or over 200 characters give `null`; an untagged answer has mood `null`
- [ ] **Step 2:** `npm test` fails on the missing modules.
- [ ] **Step 3:** Implement. Style notes in the request: stern front, warm underneath, scientific comparisons, denies caring, dislikes being called Christina, never quotes the show, one line under 25 words, no question that needs an answer every time.
- [ ] **Step 4:** `npm test` passes. Commit `feat(reactions): built-in lines and the AI request`.

### Task 3: Is the user busy?

**Files:** Create `reactions/busy.js`, `test/reactions-busy.test.js`.

**Interfaces (produces):** `createBusyCheck({ execFile, exePath }) -> () => Promise<{ known, busy }>`; `parseBusy(stdout) -> { known, busy }`.

- [ ] **Step 1: Failing tests** with a fake `execFile`: output `state=5 full=0 mic=0` is known and free; `state=2`, `3` or `4`, `full=1`, `mic=1` are busy; `state=1` (locked) is busy; `state=6` and `7` are free; an error, a timeout or junk is `known: false, busy: true`; the arguments carry `-NoProfile -NonInteractive` and `windowsHide: true`, timeout 8 s.
- [ ] **Step 2:** `npm test` fails. **Step 3:** Implement. The script prints only that one line. `full`: the front window covers its monitor and is neither maximised nor the desktop (`Progman`, `WorkerW`) nor hers. `mic`: entries under `HKCU\...\CapabilityAccessManager\ConsentStore\microphone` with `LastUsedTimeStart` set and `LastUsedTimeStop` 0, except `exePath`, and only if a process with that path (or that package under `WindowsApps`) is running.
- [ ] **Step 4:** `npm test` passes. Run the real script three times: normal desktop (free), a fullscreen Electron test window of my own (busy), a maximised window (free). Record the time each takes. Commit `feat(reactions): stay quiet in fullscreen apps and calls`.

### Task 4: Putting it together in the main process

**Files:** Create `reactions/index.js`, `test/reactions-index.test.js`. Modify `main.js`, `preload.js`, `package.json` (`reactions/**/*` in `build.files`).

**Interfaces:**
- Consumes: Tasks 1-3.
- Produces:
  - `createReactions({ engine, picker, busyCheck, ask, getSettings, show, getInput, now, random, log, save }) -> { tick(), touch(kind, opening), sayNow(), setPageBlocked(b), chatted(), takeOwnLines(), clearOwnLines(), status() }`
  - `ask(request) -> Promise<string>` throws with `.status`; `show({ id, text, mood }) -> Promise<boolean>` resolves true when the page showed it (false after 3 s)
  - `sayNow() -> { from: 'ai'|'builtin', note }`
  - Page API: `reactionTouch(kind, opening)`, `reactionBlocked(b)`, `reactionShown(id, ok)`, `reactionSayNow()`, `reactionStatus()`, `setBubble(height)`; event `reactions:line`

- [ ] **Step 1: Failing tests** with fakes:
  - busy: no AI request, the event is postponed; `known: false`: silent, and `status().canCheck` is false
  - AI on: random 0.2 uses a built-in line, 0.5 asks the AI
  - the AI throws, answers junk, or takes over 15 s: a built-in line is shown; after `.status` 429 no request for 1 h
  - blocked, or `chatted()`, while the AI writes: nothing shown, nothing counted
  - `show` gives false: not counted; a second `tick` while one is running starts nothing
  - `takeOwnLines()` gives lines since the last message once; `sayNow()` works on `off` and while busy, is not counted, and its note says why the AI was not used
  - the request's recent lines leave out the user's own
- [ ] **Step 2:** `npm test` fails. **Step 3:** Implement, then wire `main.js`:
  - poll every 2 s with `powerMonitor.getSystemIdleTime()`; `lock-screen` / `unlock-screen` set `locked`; start 8 s after the page loads; stop on `will-quit`
  - `chatOpenAIStyle` and `chatClaude` take an optional `{ messages, timeout, retry }` so `ask` sends its own messages; errors carry `.status`; chat behaviour is unchanged
  - `chat:send` puts `ownLinesNote` in front of the hidden time stamp; a failed send keeps the lines for the next one; Clear conversation forgets them
  - `sanitizeSettings` checks the four new keys; the level submenu "Speaks up" joins the right-click menu
- [ ] **Step 4:** `npm test` passes. Commit `feat(reactions): she decides when to speak`.

### Task 5: Bubble, touch and movement

**Files:** Create `renderer/reactions/bubble.js`, `renderer/reactions/nudge.js`, `test/reactions-page.test.mjs`. Modify `renderer/index.html`, `renderer/style.css`, `renderer/renderer.js`, `main.js` (window size and dragging).

**Interfaces:**
- Consumes: the page API of Task 4.
- Produces: `bubbleSeconds(text)`; `createBubble({ el, setHeight, onOpen, isSpeaking }) -> { show(text), hide(), visible }`; `createNudge() -> { kick(kind), update(dt) -> { y, tilt } }`; `dragBounds(cursor, grip, size)` in `reactions/drag.js` (grip measured from her bottom-right corner).

- [ ] **Step 1: Failing tests:** `bubbleSeconds` is 5 for a short line, 10 for 200 characters; the bubble stays while hovered or speaking; a new line restarts the time; a nudge rises, then settles below 0.001 within 2 s at 20 and 120 fps; with `dragBounds`, the bottom-right corner is the same before and after the height changes.
- [ ] **Step 2:** `npm test` fails. **Step 3:** Implement:
  - the bubble sits above the stage in the theme's colours with "Kurisu" in `--font-name`; `#bubble` counts as part of her for click-through; `role="status"`; no focus; the show and hide motion respects reduced motion
  - the window grows upwards by the bubble's height, or as much as there is room; the bubble overlaps her for the rest; a page reload resets the height
  - while dragging, size changes do not snap her to the screen edges
  - a line goes to the chat when it is open, else to the bubble; clicking the bubble, or opening the chat, puts it in the chat once
  - blocked = busy, talking, recording, transcribing, or an open card; the page checks again when a line arrives
  - click and drag: mood (curious, annoyed when poked; surprised when picked up, annoyed when put down) only when she is neutral and not blocked; `nudge` moves the pivot for both kinds of model, off with Idle animations
- [ ] **Step 4:** `npm test` passes. Commit `feat(reactions): speech bubble, pokes and pick-ups`.

### Task 6: Settings and README

**Files:** Modify `renderer/settings.html`, `renderer/settings.js`, `renderer/settings.css` (only if needed), `README.md`.

- [ ] **Step 1:** Section "Reactions" (No.9, after Tools): the level with a one-line explanation of each; "Her own lines come from" with the free-tier note, and a hint when that service has no key; "Let her use what she remembers about you"; "Your own lines" with the prefixes explained; **Say something now** showing the returned note; a line when the fullscreen check does not work.
- [ ] **Step 2:** Fill and save the four keys in the existing Save; a change of level in the right-click menu shows here when nothing is unsaved.
- [ ] **Step 3:** README: what she does, the levels, when she stays quiet, what is sent to the AI.
- [ ] **Step 4:** `npm test` passes. Commit `feat(reactions): settings page and README`.

### Task 7: Check on her, then review

- [ ] **Step 1:** Dev copy with scratch data and `mock-chat.mjs` as the AI. Screenshots: the bubble in all three themes, at 75% and the largest size, at the top of the screen, short and longest line; the chat open; the Settings page in all themes.
- [ ] **Step 2:** Live checks: click to open, a fast fourth click, pick up and put down with the bubble showing, hover and click on the bubble, voice on, the Kurisu model, a real fullscreen window, greeting after a faked absence, a reply that refers to her line (look in `.last.json`), the AI stopped.
- [ ] **Step 3:** A packaged build in `dist\win-unpacked` starts and shows a line (`reactions/` is included).
- [ ] **Step 4:** One independent review of the whole branch. Fix what matters, `npm test`, commit.
- [ ] **Step 5:** Show the user the screenshots and the result. Ask before merging, pushing or releasing. Write the memory note.
