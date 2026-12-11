# Persistent memory: design

Date: 2026-12-11. Status: approved 2026-12-11.

## Why

Right now she forgets everything when the app closes. The conversation (`history` in `main.js`) lives only in memory, holds at most 40 messages, and is lost when the app quits or the chat is cleared. The user wants her to remember them between sessions: their name, their preferences, things they tell her to keep, and what was said before. All of it stays on their PC, they can see and delete it in Settings, and the cost of a normal request should barely change.

## Goals

- **Facts:** she picks up lasting things about the user herself (name, preferences, ongoing projects, anything they ask her to keep) and they are with her in every later session.
- **Saving is visible:** she acknowledges it in her own voice ("Noted.") and a small "noted" badge shows on that chat bubble.
- **Exact recall of past conversations, only when asked:** "what was that book I mentioned last week?" finds the exact title.
- **On the PC only:** nothing is stored anywhere but the settings folder.
- **User control:** Settings shows every fact and every past session, and the user can edit or delete any of them, or clear all.
- **Flat cost:** a normal message carries the facts list and nothing else extra.

## Non-goals

- She does not bring up past conversations on her own. They are used only when the user asks about them.
- No cloud sync, and no export or import. There's one memory for the whole app: switching models in Appearance does not switch memories *(my call)*.
- No embeddings or vector search. Keyword search is enough for text this small.

## Anti-goals (a failure even if it works)

- The cost of every request grows with how long she has been used.
- She keeps raising old chats nobody asked about.
- Memory is saved somewhere the user can't see or delete, or survives "Clear all".
- Tag text (`[remember: ...]`, `[recall: ...]`) shows up in the chat bubble or is read aloud.
- A memory file breaks the app: if one is corrupt or missing, she starts with no memory and keeps working.

## Approaches considered (for recall)

| | How she knows you're asking about the past | Trade-off |
|---|---|---|
| A. App watches your words | Phrases like "remember", "last time" or "yesterday" trigger a local search, and the matches go along with that message | No extra requests, but misses other phrasings and sometimes adds old chat she didn't need |
| **B. She asks (chosen)** | Her reply starts with a hidden `[recall: ...]` tag. The app searches the logs and asks her again with the matches | Catches any phrasing. Works on every service, because it uses the same tag trick as moods. Costs one extra request, only when she recalls |
| C. Built-in tool calling | The services' function-calling feature | Robust on Claude and OpenAI-style services, but support varies on Ollama and custom models, and each service needs its own code |

The user chose **B**.

## Decisions

### Storage

The memory lives in `%APPDATA%\desk-assistant\memory\`, as plain JSON. There is no database.

- `facts.json`: `{ version: 1, facts: [{ id, text, created, updated }] }`. `id` is short and stable (for example `f12`).
- `sessions\YYYY-MM-DD_HHMMSS.json`: `{ version: 1, started, ended, messages: [{ role, text, at }] }`. Text is stored with mood and memory tags removed, so it reads as the user saw it.
- A session file is written after every finished exchange (write to a temp file, then rename), so a crash loses at most the exchange in progress. A session ends, and the next message starts a new file, when the user clears the chat, when the app quits, or after 2 hours with no messages *(builder's call on the exact gap)*.
- Every read is guarded: bad JSON is skipped, logged and left on disk, never thrown.

### Saving facts (automatic)

The system prompt gets a memory section (see "What each request carries"). It lists the current facts with their ids and tells her how to use these tags, anywhere in her reply:

- `[remember: Lives in Berlin]` adds a fact.
- `[remember f12: Lives in Berlin (moved from Munich)]` replaces fact f12. She uses this when something new contradicts an old fact, so stale facts don't pile up.
- `[forget f12]` removes a fact, when the user asks her to forget it.

The instruction tells her to save lasting facts about the user and anything they ask her to remember, to skip small talk and one-off details, and to acknowledge a save briefly and in character.

The main process removes these tags from the reply as it streams (see "Tag handling"), applies the changes to `facts.json`, and sends `chat:noted` to the page, which shows the badge on that bubble.

**Auto-remember setting (default on):** when it's off, the instruction tells her to save only when the user explicitly asks.

### Recall (only when asked)

- The instruction tells her: if answering needs something from an earlier conversation that isn't in the current chat, reply with only `[recall: <keywords>]` and nothing else. She may add a date range, for example `[recall: book | 2026-12-01..2026-12-08]`. She is given today's date so she can turn "last week" into dates.
- The main process sees the recall tag at the start of the reply, before any text reaches the page. It stops that reply, searches the session files, and makes a second request: the same messages, plus one extra system section, "From your past conversations:", holding the matches with their dates. The second reply streams to the page as usual. The page shows her "thinking" mood while she looks.
- **Search:** keyword match (case-insensitive, with simple word stems) over the stored messages, filtered by date range if one is given. It returns the top 5 hits. Each hit is the matching message plus the message before and after it, about 600 characters, with its date.
- **No matches:** the second request says "Nothing found in past conversations", so she says she doesn't remember rather than making something up.
- **Holding the start:** until the first visible words arrive, the main process holds back the start of every reply: an optional mood tag, then possibly a recall tag. Only then does it know whether this is a recall, so a reply that starts `[thinking] [recall: ...]` never shows anything. A recall tag that appears later in a reply is removed and ignored.
- **Loop guard:** at most one recall per user message. A recall tag in the second reply is removed and ignored.
- Recalled text is used for that one reply. It is not added to `history`.

### What each request carries

| Part | Every request? | Size cap |
|---|---|---|
| Persona + model note + mood instruction (as today) | yes | as today |
| Memory instruction + today's date | yes | ~250 tokens |
| Facts list | yes | ~1,500 tokens, about 60 facts. If there are more, the most recently updated ones are sent, and Settings says how many are not being sent |
| Current conversation (`history`, last 40 messages) | yes | as today |
| Recalled snippets | only on a recall's second request | 5 hits, ~600 characters each |

**Claude prompt caching:** `chatClaude` sends `system` as blocks with `cache_control: { type: 'ephemeral' }` on the last system block, and a second cache breakpoint on the last message, so the growing conversation is cached too. Caching applies only above the model's minimum prompt size. Below that it silently does nothing, which is fine. OpenAI-style services are unchanged; some of them cache identical prefixes automatically. The system text must stay byte-for-byte the same between messages: facts are sorted by id, and the date is the day only (no time).

### Tag handling

- A new main-process module, `memory/tags.js`, removes `[remember...]`, `[forget...]` and `[recall...]` from the stream before `chat:delta` is sent. It holds back a trailing `[` fragment the same way `renderer/mood/tags.js` does, so tags split across stream pieces never flash on screen. Mood tags pass through untouched, so the renderer works as today.
- The reply kept in `history` has memory tags removed but mood tags kept (as today). The copy written to the session file has both removed.
- Speech already reads the visible text, so removed tags are never spoken.

### Settings: new "Memory" section

- **Facts:** a list showing each fact's text and date, each editable in place and with a delete button. "Add fact" lets the user type one. A count of facts not being sent, if any.
- **Past conversations:** a list of sessions with date, time, message count and first line. Clicking one opens it read-only. Each has a delete button.
- **Toggles:** "Remember things on her own" (auto-remember) and "Keep past conversations" (off = no new session files; the existing ones stay until deleted).
- **"Clear all memory"** with a confirm dialog. It deletes `facts.json` and all session files, and clears the current chat too (it still holds what was forgotten).
- **"Open memory folder"** reveals it in Explorer.
- New IPC follows the existing `settings:*` pattern: `memory:list`, `memory:saveFact`, `memory:deleteFact`, `memory:session`, `memory:deleteSession`, `memory:clear`, `memory:open`.

## Constraints

- All writes go through the main process. The page and settings window go through IPC only.
- It works the same on every service (Claude, Gemini, Groq, Ollama, Bedrock, custom).
- Testing uses a scratch `--user-data-dir`, never the user's real settings folder (it would hold their real memories).
- The tag lists stay in one place each, with a test keeping them in step, like `mood/prompt.js` and `renderer/mood/tags.js`.

## Left to the builder

- Module layout: suggested `memory/store.js` (files), `memory/search.js`, `memory/tags.js` and `memory/prompt.js`, each unit-tested like the mood modules.
- The exact wording of the memory instruction, tuned against a real model.
- The session idle gap, the stemming rules, and the badge's look (it should fit the current theme).
- How the settings UI lays out inside the existing sectioned window.
