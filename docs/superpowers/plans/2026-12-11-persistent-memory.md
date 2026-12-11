# Persistent Memory Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** She remembers facts about the user and past conversations between sessions, on the user's PC, visible and deletable in Settings, without growing the cost of each request.

**Architecture:** Four small, pure-ish CommonJS modules under `memory/` (tags, store, search, prompt), unit-tested with `node --test`. `main.js` wires them into `chat:send`: it adds the memory section to the system text, filters memory tags out of the stream, applies saved facts, runs one recall round when she asks, appends each exchange to a session file, and uses Claude prompt caching. Settings gets a Memory page over new `memory:*` IPC, and the chat bubble gets a "noted" badge.

**Tech Stack:** Electron (main is CommonJS), plain ES modules in the renderer, `node:test`, `@anthropic-ai/sdk`.

**Spec:** `docs/superpowers/specs/2026-12-11-persistent-memory-design.md`

## Global Constraints

- Storage folder: `path.join(app.getPath('userData'), 'memory')`, holding `facts.json` and `sessions\YYYY-MM-DD_HHMMSS.json`. Each file has `version: 1`.
- Writes are atomic (write `*.tmp`, then rename). Bad or missing JSON reads as empty, is logged, and is never thrown.
- Session text is stored with mood and memory tags removed. `history` keeps mood tags and loses memory tags.
- Facts cap: about 1,500 tokens, measured as 6,000 characters of fact text. Over the cap, the most recently `updated` facts are sent.
- Recall: top 5 hits, each about 600 characters (the matching message plus the one before and after), at most one recall per user message.
- Settings defaults: `memoryAuto: true` ("Remember things on her own"), `memoryKeepSessions: true` ("Keep past conversations").
- New session after 2 hours with no messages, and on clear and on quit.
- Facts are sorted by id in the prompt. The date is the day only (`YYYY-MM-DD`), so the system text stays byte-identical within a day (for caching).
- One memory for all avatars.
- Tests and manual checks only ever use a scratch `--user-data-dir`.
- Never commit anything in `models/`.

## Review Focus

1. **A tag split across stream pieces** (`"[remem"` + `"ber: x]"`) must never flash in the bubble. Task 1 tests this.
2. **A reply that starts with a mood tag and then a recall tag** (`[thinking] [recall: book]`) must show nothing before the second answer. Task 1 tests the hold, and Task 5 is checked live.
3. **Corrupt `facts.json` or session file** (half-written by a crash, or hand-edited): the app starts and chats with no memory and does not overwrite the bad file until the next save. Task 2 tests this.
4. **The chat cleared while a reply or recall is in flight:** nothing is saved into the new session and no fact is lost. Task 5 checks it with the existing `chatEpoch` guard.
5. **Square brackets in normal answers** (code, JSON, `[1]`, a `[remember` written in prose about the feature) must be left alone unless they form a whole, valid memory tag. Task 1 tests this.

---

### Task 1: Memory tag parsing and stream filtering

**Files:**
- Create: `memory/tags.js`
- Test: `test/memory-tags.test.js`

**Interfaces:**
- Produces:
  - `parseMemoryTags(text: string) -> { text: string, ops: Op[], recall: {query: string, from?: string, to?: string} | null }`
    - `Op = {type:'add', text} | {type:'replace', id, text} | {type:'forget', id}`
    - `text` is the input with memory tags removed (mood tags untouched).
    - A recall counts only if it comes before any visible text. Mood tags before it are allowed.
  - `createMemoryStripper() -> { push(delta: string): string, end(): string }`
    - Returns the text that is safe to forward now, with memory tags removed and mood tags kept.
    - Holds back everything until the first visible (non-tag, non-space) character, so an opening recall is never forwarded.
    - Also holds back a trailing `[` fragment that could still grow into a memory tag.
    - `end()` flushes what it holds.
  - `MEMORY_TAGS = ['remember', 'forget', 'recall']`

Tag grammar (case-insensitive, with optional spaces inside the brackets):
- `[remember: TEXT]` → add
- `[remember f12: TEXT]` → replace f12
- `[forget f12]` → forget f12
- `[recall: KEYWORDS]` or `[recall: KEYWORDS | YYYY-MM-DD..YYYY-MM-DD]` → recall

`TEXT` and `KEYWORDS` run to the first `]`. Ids match `f\d+`.

- [ ] **Step 1: Write the failing tests**
  - `add/replace/forget parsed`: `parseMemoryTags('[happy] Noted. [remember: Name is Sam]')` → `text === '[happy] Noted. '` and `ops` deep-equal `[{type:'add',text:'Name is Sam'}]`. The same for `[remember f3: Lives in Berlin]` → replace f3, and `[forget f3]` → forget f3.
  - `recall with dates`: `'[thinking] [recall: book | 2026-12-01..2026-12-08]'` → `recall` deep-equal `{query:'book',from:'2026-12-01',to:'2026-12-08'}`.
  - `late recall ignored`: `'Hmm. [recall: book]'` → `recall === null`, `text === 'Hmm. '`.
  - `brackets left alone`: `'arr[1] and [citation needed] and [remember this]'` comes back unchanged with no ops. (The last one has no colon, so it is not a tag.)
  - `stripper split tag`: pushing `'Noted. [remem'`, `'ber: x] Done'`, then `end()`, joins to `'Noted.  Done'`. No pushed output ever contains `'['`.
  - `stripper holds opening`: pushing `'[thinking] '` then `'[recall: bo'` returns `''` both times. After `end()` the total output does not contain `'recall'`.
  - `stripper passes mood tags`: pushing `'[smug] Obviously.'` then `end()` gives `'[smug] Obviously.'`.

- [ ] **Step 2: Run them and confirm they fail.** `node --test test/memory-tags.test.js` → FAIL (`Cannot find module '../memory/tags.js'`).
- [ ] **Step 3: Implement `memory/tags.js`** to the interfaces above. Follow the held-fragment approach of `createTagStripper` in `renderer/mood/tags.js` (a fragment is held only while it could still become a memory tag).
- [ ] **Step 4: Run them and confirm they pass.** `node --test test/memory-tags.test.js` → PASS.
- [ ] **Step 5: Commit.** `git add memory/tags.js test/memory-tags.test.js` then `git commit -m "feat(memory): parse and strip memory tags"`.

### Task 2: Memory store (facts and sessions on disk)

**Files:**
- Create: `memory/store.js`
- Test: `test/memory-store.test.js` (uses `fs.mkdtempSync(os.tmpdir())`)

**Interfaces:**
- Consumes: `Op` from Task 1.
- Produces:
  - `createMemoryStore(dir: string, { now = () => new Date(), idleMs = 7200000 } = {})` returns:
    - `facts() -> Fact[]` where `Fact = {id, text, created, updated}` (ISO strings), sorted by id number.
    - `applyOps(ops: Op[]) -> Fact[]`: the facts that were added or changed. A replace or forget with an unknown id is skipped. A replace with an unknown id adds the text as a new fact.
    - `saveFact({id?, text}) -> Fact`: adds when `id` is missing, edits when it's present.
    - `deleteFact(id) -> void`
    - `appendExchange(userText, botText) -> void`: starts a new session file if there is none or the last message is older than `idleMs`.
    - `endSession() -> void`: the next `appendExchange` starts a new file.
    - `listSessions() -> {file, started, ended, count, first}[]`, newest first. `first` is the first user message, cut to 80 characters.
    - `readSession(file) -> {started, ended, messages:[{role,text,at}]} | null`
    - `deleteSession(file) -> void`, with `file` validated against `/^\d{4}-\d{2}-\d{2}_\d{6}\.json$/`. Anything else is refused.
    - `allSessions() -> {file, started, messages}[]` (used for search).
    - `clearAll() -> void`
  - New ids are `'f' + (max existing number + 1)`.

- [ ] **Step 1: Write the failing tests**
  - `facts round-trip`: `applyOps([{type:'add',text:'A'},{type:'add',text:'B'}])` → ids `f1,f2`. A new store on the same dir gives `facts().map(f=>f.text)` deep-equal `['A','B']`.
  - `replace and forget`: replace f1 to `'A2'` → `facts()[0].text === 'A2'` and its `updated` changes. Forget f2 → length 1. Forget `f99` → no throw, no change.
  - `corrupt facts survive`: write `'{oops'` into `facts.json`. A new store's `facts()` deep-equals `[]` and the file still contains `'{oops'`.
  - `sessions split on idle`: with a fake `now` stepped 1h then 3h, three `appendExchange` calls → `listSessions().length === 2`, and the newest has `count === 2` (one exchange = 2 messages).
  - `endSession starts new file`: append, `endSession()`, append → 2 sessions.
  - `deleteSession rejects paths`: `deleteSession('..\\facts.json')` throws, and `facts.json` still exists.
  - `clearAll empties`: after `clearAll()`, `facts()` and `listSessions()` are both empty.
- [ ] **Step 2: Run them and confirm they fail.** `node --test test/memory-store.test.js` → FAIL.
- [ ] **Step 3: Implement `memory/store.js`.** Use sync `fs`: the files are small and it keeps the order simple. Write atomically (tmp then `renameSync`). Name session files from `started` in local time.
- [ ] **Step 4: Run them and confirm they pass.**
- [ ] **Step 5: Commit.** `git commit -m "feat(memory): facts and session store"`.

### Task 3: Search past sessions

**Files:**
- Create: `memory/search.js`
- Test: `test/memory-search.test.js`

**Interfaces:**
- Consumes: `allSessions()` shape from Task 2.
- Produces:
  - `searchSessions(sessions, {query, from?, to?}, limit = 5) -> {date: string, text: string}[]`
    - `date` is `YYYY-MM-DD`.
    - `text` is the previous, matching and next messages, formatted as `"You: ... / Her: ..."` and cut to 600 characters around the match.
    - Scoring: lowercase words of 3+ letters, with a simple stem (drop a trailing `s`, `es`, `ed` or `ing`). The score is the number of distinct query stems in the message, then newer first.
    - `from` and `to` are inclusive dates on the message's `at`.

- [ ] **Step 1: Write the failing tests**
  - `finds exact title`: a session with a user message `'I am reading Project Hail Mary'` and the query `'book reading'` → the first hit's text includes `'Project Hail Mary'`.
  - `date filter`: the same message dated 2026-11-01, with `from:'2026-12-01'` → `[]`.
  - `limit and size`: 20 matching messages → `length === 5`, and every `text.length <= 600`.
  - `no match`: query `'zebra'` → `[]`.
- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement `memory/search.js`.**
- [ ] **Step 4: Run them and confirm they pass.**
- [ ] **Step 5: Commit.** `git commit -m "feat(memory): keyword search over past sessions"`.

### Task 4: Memory prompt section

**Files:**
- Create: `memory/prompt.js`
- Modify: `mood/prompt.js:14-18`: `buildSystemText(base, cfg, moodsOn, memoryText = '')` appends `'\n\n' + memoryText` when it is non-empty. With no fourth argument, the output is the same as today.
- Test: `test/memory-prompt.test.js`; extend `test/mood-prompt.test.js` with one case.

**Interfaces:**
- Consumes: `Fact` from Task 2, `MEMORY_TAGS` from Task 1.
- Produces:
  - `memorySection({facts, today, auto}) -> string`: the instruction, today's date, and the facts as lines `"- (f3) Lives in Berlin"` within the 6,000-character budget.
  - `factsWithinBudget(facts, maxChars = 6000) -> {sent: Fact[], skipped: number}`: the most recently updated facts first; `sent` is returned sorted by id.
  - `recallSection(hits) -> string`: `'From your past conversations:\n'` plus one `"[date] text"` line per hit, or `'Nothing found in past conversations. Say you do not remember; do not guess.'` when there are no hits.
- The instruction text must:
  - name all three tags with the exact grammar from Task 1;
  - when `auto` is true, say to save lasting facts about the user without being asked and to acknowledge briefly in character ("Noted."), and to skip small talk and one-off details;
  - when `auto` is false, say to save only when the user asks;
  - say to use replace when a fact changes;
  - say that for anything from an earlier conversation that is not in this chat, she replies with only a recall tag, and never brings up past conversations unless asked.

- [ ] **Step 1: Write the failing tests**
  - `lists facts by id`: facts `f2,f1` → the section contains `'- (f1) '` before `'- (f2) '`.
  - `budget keeps newest`: 3 facts of 3,000 characters → `sent.length === 2`, `skipped === 1`, and the oldest-updated one is the one skipped.
  - `auto wording`: `auto:true` includes `'without being asked'`; `auto:false` does not.
  - `names every tag`: for each of `MEMORY_TAGS`, the section includes `'[' + tag`.
  - `stable`: two calls with the same input give equal strings.
  - `recall empty`: `recallSection([])` includes `'do not remember'`.
  - In `mood-prompt.test.js`: `buildSystemText('P', cfg, true, 'MEM')` ends with `'\n\nMEM'`.
- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement it,** with the wording tuned for a short, dry character voice.
- [ ] **Step 4: Run `npm test` and confirm everything passes.**
- [ ] **Step 5: Commit.** `git commit -m "feat(memory): memory section of the system prompt"`.

### Task 5: Wire memory into chat (`main.js`)

**Files:**
- Modify: `main.js`:
  - add the requires (near line 10);
  - add `memoryAuto: true, memoryKeepSessions: true` to `DEFAULTS` (line 66);
  - add both to `sanitizeSettings` as booleans;
  - change `clearHistory` (961) to call `memory.endSession()`;
  - change `systemText` (971);
  - change `chatClaude` (975);
  - change `chatOpenAIStyle` (1033);
  - change `chat:send` (1085);
  - call `memory.endSession()` in `will-quit` (588).

**Interfaces:**
- Consumes: Tasks 1–4.
- Produces:
  - `chat:send` resolves `{text, noted: Fact[]}`, where `text` has memory tags removed and mood tags kept. (The spec's `chat:noted` event is replaced by this field. It's the same information, and there's no extra channel.)
  - A module-level `memory` holds `createMemoryStore(path.join(app.getPath('userData'),'memory'))`, created after `app.setPath('userData', …)`.

Flow in `chat:send`:
1. `systemText(cfg, recallText?)` = `buildSystemText(settings.systemPrompt, cfg, moods, memorySection({facts: memory.facts(), today, auto: settings.memoryAuto}) + (recallText ? '\n\n' + recallText : ''))`.
2. The first request: `onDelta` goes through a fresh `createMemoryStripper()`, and only non-empty output is sent as `chat:delta`. Call `end()` after the stream finishes.
3. `parseMemoryTags(reply)`. If `recall` is set, run `searchSessions(memory.allSessions(), recall)`, then make a second request with `systemText(cfg, recallSection(hits))` and a fresh stripper. Parse that reply too; its `recall` is ignored. That reply is the one used.
4. Apply `applyOps` from both replies, but only if `epoch === chatEpoch`.
5. If `epoch === chatEpoch`, push to `history` the reply with memory tags removed.
6. If `settings.memoryKeepSessions`, call `memory.appendExchange(text, stripMoodTags(reply))`. Add a `stripTags` equivalent for mood names in `mood/prompt.js` (`stripMoodTags(text)`, built from `MOOD_NAMES` plus the alias list copied from the renderer, with a test that they stay equal).

Claude caching in `chatClaude(key, cfg, onDelta, system)`:
- `system: [{type:'text', text: system, cache_control:{type:'ephemeral'}}]`.
- Messages are a copy of `history` whose last message has `content: [{type:'text', text, cache_control:{type:'ephemeral'}}]`.
- `history` itself stays as plain strings.

- [ ] **Step 1: Write the failing test**
  - `test/mood-prompt.test.js` `stripMoodTags`: `'[smug] Yes. [Happy] ok [1]'` → `'Yes. ok [1]'` (spaces normalized like the renderer).
  - `test/mood-prompt.test.js` aliases equal: `MOOD_ALIASES` matches the renderer's.
- [ ] **Step 2: Run it and confirm it fails.** Then implement `stripMoodTags`, and have `renderer/mood/tags.js` keep its own copy (the test keeps them equal, the same way `MOODS` is handled today).
- [ ] **Step 3: Wire the flow above into `main.js`.**
- [ ] **Step 4: Run `npm test` and confirm everything passes.**
- [ ] **Step 5: Live check on the dev copy.** Run `node_modules\electron\dist\electron.exe . --user-data-dir=<scratch>\ud --remote-debugging-port=9333 --inspect=9339` with a real key pasted into the scratch Settings by the user. Over CDP, `window.api.send(...)`:
  - `'My name is Sam and I like metric units'` → the result has `noted.length >= 1`, and `<scratch>\ud\memory\facts.json` lists them.
  - Clear the chat, then `'What is my name?'` → the answer says Sam.
  - `'I am reading Project Hail Mary'`, clear, then `'What was that book I mentioned?'` → the answer names it, and no `chat:delta` piece contained `'recall'`. Log the deltas in the page with `window.api.on('chat:delta', …)`.
  - Clear during a pending reply → no new fact and no session entry for it.
- [ ] **Step 6: Commit.** `git commit -m "feat(memory): remember facts, recall past chats, cache prompts"`.

### Task 6: Memory page in Settings and the noted badge

**Files:**
- Modify: `main.js` (IPC next to `settings:*`, around line 597), `preload.js` (add to the `api` object and to `EVENTS` if needed), `renderer/settings.html` (new tab `data-page="memory"`, "No.7 Memory", plus `<section class="page" data-page="memory" data-title="Memory" data-sub="What she remembers about you. Stored only on this PC.">`), `renderer/settings.js`, `renderer/settings.css`, `renderer/renderer.js` (`sendNow` ~1986), `renderer/style.css`.

**Interfaces:**
- Consumes: the store from Task 2, `factsWithinBudget` from Task 4, and `res.noted` from Task 5.
- Produces these IPC channels, all `ipcMain.handle`:

| Channel | Returns |
|---|---|
| `memory:list` | `{facts, skipped, sessions}` |
| `memory:saveFact({id?, text})` | `Fact` (text trimmed, max 300 characters, empty text refused) |
| `memory:deleteFact(id)` | |
| `memory:session(file)` | the session, or `null` |
| `memory:deleteSession(file)` | |
| `memory:clear` | shows `dialog.showMessageBox` with Cancel/Clear on the settings window, and returns `true` only if confirmed |
| `memory:open` | `shell.openPath` on the memory folder |

  - `preload` names: `memoryList`, `memorySaveFact`, `memoryDeleteFact`, `memorySession`, `memoryDeleteSession`, `memoryClear`, `memoryOpen`.

The page holds:
- the two toggles, saved through `saveSettings` like the other toggles;
- the fact list, with text editable inline (save on blur or Enter), a delete button and an "Add fact" input;
- "N facts are not being sent (over the limit)" when `skipped > 0`;
- the session list (date, time, message count, first line) that opens a read-only view and has a delete button;
- "Clear all memory" and "Open memory folder".

The page refreshes when it is shown.

The badge: in `sendNow`, when `res.noted && res.noted.length`, add a `span.noted` with the text "noted" and `title` set to the saved texts joined by newlines, inside the bot bubble. Style it small and theme-coloured, using the existing theme variables in `themes.css`.

- [ ] **Step 1: Add the IPC and the preload entries.** Verify over CDP: `await window.api.memoryList()` in the scratch copy returns `{facts:[…], skipped:0, sessions:[…]}`.
- [ ] **Step 2: Build the Settings page.** Screenshot it with CDP `Page.captureScreenshot` in each theme (`amadeus`, `divergence`, `labcoat`), and check that it never covers her (see the settings window note).
- [ ] **Step 3: Test the page by hand over CDP:**
  - Edit a fact, then confirm `facts.json` changed.
  - Delete a session, then confirm the file is gone.
  - Click "Clear all" and cancel, and confirm nothing changed.
- [ ] **Step 4: Add the badge.** Screenshot after `'Remember that my cat is called Tesla'`, and confirm the badge shows and no tag text is visible.
- [ ] **Step 5: Run `npm test` and confirm it passes, then commit.** `git commit -m "feat(memory): Memory settings page and noted badge"`.

### Task 7: Packaged check and notes

- [ ] **Step 1: Do a packaged check.** Run `npx electron-builder --win dir --publish never`, then run `dist\win-unpacked\Project Makise.exe --user-data-dir=<scratch>\ud2`. Confirm that `memory\` is created there, that a fact survives a restart, and that a corrupt `facts.json` (write `{oops`) still lets her chat.
- [ ] **Step 2: Update the memory note** `makise-persistent-memory.md` with what shipped, how it was tested and the user's verdict. The release (version bump, `release:private`) happens only when the user asks.
