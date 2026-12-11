# Tools: design

Date: 2026-12-11. Status: approved 2026-12-11.

## Why

Today she can only talk. The user wants her to do things on their PC: set timers and reminders, open sites, apps and files, use the clipboard, look at the screen when asked, know the time and check the weather. This turns her from a chat window into an assistant. It has to be safe: anything that opens something, sends something to the AI service or captures the screen is either clearly the user's request or confirmed by them first, and they decide per tool. When she does something she reacts with a fitting gesture.

## Goals

- First release: time and date, timers and reminders, opening websites / apps / files, reading and setting the clipboard, looking at the screen, weather.
- Works the same on every AI service (Claude, Gemini, Groq, Ollama, Bedrock, custom).
- Per-tool control in Settings: **Always / Ask / Never**.
- Every action is visible: an Allow/Deny card before it (when set to Ask), a small badge on her bubble after it, and a gesture.
- Reminders survive a restart.

## Non-goals

- Calendar. Noted on the roadmap for later (an iCal link is the cheap version; a Google/Outlook sign-in is a project of its own).
- Native tool calling (see Approaches).
- Running commands, scripts or programs by path. "Open app" only starts apps from the Start menu.
- Clicking, typing or otherwise controlling other apps.
- Answering an Ask card by voice ("yes"/"no"). A good follow-up; v1 needs a click *(my call)*.
- Images on the clipboard. Text only in v1 *(my call)*.

## Anti-goals (a failure even if it works)

- Something opens, gets copied or gets sent to the AI service that the user didn't ask for and didn't allow.
- Text she reads (clipboard, screen, weather) talks her into an action that then runs without a card.
- Tag text shows in her bubble or is read aloud.
- A broken reminders file, a missing app or a failed weather call breaks the chat.
- Every message gets noticeably more expensive.

## Approaches considered

| | How it works | Trade-off |
|---|---|---|
| **A. Tags everywhere (chosen)** | She writes hidden tags, like moods and memory: actions inside her reply, lookups at the start with a second request, like `[recall:]` | One code path, every service and model. Arguments are free text, so the app checks them and the card shows exactly what will happen |
| B. Native tool calling, tags as fallback | Built-in function calling on Claude/Gemini/Groq, tags elsewhere | Cleaner arguments on big services, but two systems, tool-call assembly from the stream in both request paths, tool blocks in history, per-model detection |
| C. Native only | | Leaves Ollama and custom services without tools. Ruled out |

The user chose **A**. Moving to B later only changes how a tool call is read; the tools themselves stay.

## Decisions

### The tags

**Actions** may appear anywhere in her reply. They run after the reply has finished, in order, at most 3 per reply (extras are dropped and logged).

| Tag | Tool (setting) | Meaning |
|---|---|---|
| `[timer: 10m \| tea]` | Timers and reminders | Duration as `90s`, `10m`, `1h30m`; label optional |
| `[remind: 2026-12-12 09:00 \| call mom]` | Timers and reminders | Local date and time; `[remind: 18:30 \| ...]` means today, or tomorrow if that time has passed |
| `[cancel: r3]` | Timers and reminders | Cancel a pending timer or reminder by id |
| `[open site: https://youtube.com]` | Open websites | http/https only |
| `[open app: Spotify]` | Open apps | Matched against Start menu entries |
| `[open file: C:\Users\me\Documents\notes.txt]` | Open files and folders | Existing file or folder only; Documents/Desktop/Downloads may be named as `Documents\notes.txt` |
| `[copy: text]` | Set the clipboard | Plain text, up to 4,000 characters |

**Lookups** count only at the very start of a reply, before any visible text, like `[recall:]`. She writes only the tag(s); the app gets the result and asks her again with it. Several lookups (and a recall) may come together; there is one extra request in total.

| Tag | Tool | What she gets back |
|---|---|---|
| `[look: screen]` | Look at the screen | A screenshot of the monitor the mouse is on, as an image |
| `[clipboard]` | Read the clipboard | Its text, cut to 4,000 characters |
| `[weather]` / `[weather: Tokyo]` | Weather | Now, today and the next 2 days, for the city in Settings or the one named |

**Time and date** is not a tool. Each user message gets a hidden time stamp when it's sent (for example `[Thu 14:32]`), so she always knows the time, and the cached system prompt stays the same all day. The stamp is not shown, and not saved in the conversation logs.

All tool tags are removed in the main process together with the memory tags (one combined stripper replacing `createMemoryStripper`), so the page only ever sees mood tags. A tag for a tool set to Never, or for an unknown tool, is removed and ignored.

### What she is told

A short tools section is added to the system prompt, listing only the tools not set to Never, the tag for each, and:
- use an action only when the user asks for it or clearly wants it; say in a few words what you're doing;
- never write tags as an example or when explaining;
- if the user declines, accept it and don't try again in that reply;
- the pending timers and reminders with their ids (`r3: 09:00 tomorrow, call mom`), so she can list or cancel them.

This stays small (about 250–350 tokens). It changes only when the tool settings or the pending list change, so caching keeps working between those.

### Confirmation

Settings > **Tools** (new page No.8) has one row per tool with Always / Ask / Never:

| Tool | Default |
|---|---|
| Timers and reminders | Always |
| Weather | Always |
| Open websites | Ask |
| Open apps | Ask |
| Open files and folders | Ask |
| Read the clipboard | Ask |
| Set the clipboard | Ask |
| Look at the screen | Ask |

**Ask** shows a card in the chat, under her bubble:

```
┌──────────────────────────────────────────┐
│ Open this website?                       │
│ https://www.youtube.com                  │
│                     [ Deny ]  [ Allow ]  │
└──────────────────────────────────────────┘
```

- The card shows the exact target: the full address, the full path, the app's name as found in the Start menu, the first lines of text to copy.
- Clipboard and screen cards add: "Its contents will be sent to <service name>."
- While a card waits she looks curious. Allow → the action runs with its gesture. Deny → she looks annoyed, and the action is skipped.
- No answer within 60 seconds counts as Deny, and the card says so.
- If the chat is closed when a card appears, it opens.
- Several actions in one reply get one card each, in order.
- For a lookup, the card comes before the second request. A denied lookup tells her "The user declined to share the screen" (and so on), and she answers without it.

**Forced Ask:** after a lookup of the clipboard or the screen, any action in her second reply always gets a card, even for a tool set to Always. Text she just read can't trigger an action on its own.

**Never:** the tool is left out of her instructions, and its tags are ignored.

### Safety checks (whatever the setting)

- **Websites:** http and https only. Opened with `shell.openExternal`.
- **Apps:** only names that match a Start menu shortcut (all users and the current user, `.lnk` and `.url`) are allowed; the best match by name is shown on the card. No command lines, no arguments, no paths.
- **Files:** the path must exist. Executables and scripts (`.exe .bat .cmd .com .ps1 .vbs .js .msi .scr .lnk` and the like) are refused: apps go through "open app". Opened with `shell.openPath`.
- **Clipboard:** plain text only, length-capped both ways.
- **Screen:** only on a `[look: screen]` from her reply to the user's own message. Her own windows are kept out of the picture *(builder's call how: hide them briefly, or exclude them from capture)*. The image is sized to at most 1568 px on the long edge, as JPEG, sent in the second request only, and never stored in the history or on disk.
- Actions only ever run from a reply to a message the user sent. (This keeps holding when proactive reactions, roadmap #6, arrive: those replies run no actions.)

### Timers and reminders

- Stored in `%APPDATA%\desk-assistant\reminders.json` (`{ version: 1, items: [{ id, kind, due, label, created }] }`, written via temp file + rename). Ids are short and never reused (`r1`, `r2`...).
- Scheduled in the main process. Long waits are rescheduled in steps, so sleep and clock changes don't break them.
- When one is due: she says it (a built-in line such as "Time's up: tea." or "Reminder: call mom.", no AI request), with a surprised look and a gesture, in the chat and spoken if voice is on. A Windows notification also shows, and clicking it brings her up. Due reminders are removed.
- Missed while the app was closed: they fire right after startup, marked late ("You missed this at 09:00: call mom.").
- Settings > Tools lists the pending ones, with a delete button for each.
- A broken file is kept as `reminders.json.bad`, and she starts with none.

### Weather

- Open-Meteo: free, no key. City from Settings > Tools (a text field, checked with Open-Meteo's place search when saved). Celsius/Fahrenheit picked by locale, with a setting to change it *(my call)*.
- Results cached for 15 minutes.
- No city set and none named → she's told so, and asks the user to set one.

### Feedback: badges and gestures

After an action runs, a small badge goes on her bubble, like the "noted" badge (for example `timer 10 min · tea`, `opened youtube.com`, `copied`). A failure shows as a red badge with the reason ("no app called Spotfy"), and she isn't asked again.

Gestures use what she already has *(my calls; tune by screenshot)*:

| Moment | Mood | Gesture |
|---|---|---|
| Timer or reminder set | smug | hands on hips |
| Something opened | happy | brush hair back |
| Clipboard copied or read | neutral | hands in front |
| Looking at the screen (while waiting) | thinking | hand to chin |
| Weather looked up | curious | hands behind back |
| Timer or reminder goes off | surprised | tap foot |
| Waiting on a card | curious | (none) |
| Denied | annoyed | (none, face only) |

With Idle animations off, or on a static model, only her face changes, as with moods. A purpose-made "point" or "glance at watch" clip would be a nice later addition.

### Errors

- A model that can't take images: the screenshot request fails, and she says (as an error line) "This model can't see images. Pick one that can in Settings."
- Weather offline: she's told it couldn't be fetched, and says so.
- Nothing about a tool failing ever stops the reply itself.

## Where it lives *(builder's call on the details)*

A new `tools/` folder, next to `memory/` and `mood/`, each part small and unit-tested with `node --test` like the memory modules:
- `tools/tags.js`: parse action and lookup tags; one combined hidden-tag stripper with memory.
- `tools/prompt.js`: the tools section of the system prompt.
- `tools/policy.js`: Always/Ask/Never plus forced Ask.
- `tools/reminders.js`: the store and the scheduler.
- `tools/open.js`: URL, path and Start-menu checks.
- `tools/weather.js`, `tools/screen.js`, `tools/clipboard.js`.

In `main.js`, `chat:send` grows the lookup step (beside recall) and runs the actions after the reply. The card is an IPC round trip to the page (`tools:confirm` → Allow/Deny).

Both request paths need image content for the second request: Anthropic image blocks in `chatClaude`, and `image_url` data URLs in `chatOpenAIStyle`.

## Testing

- Unit tests for tags, stripper (including tags split across stream chunks), policy, reminder parsing/scheduling (fake clock) and the open checks.
- The scripted stand-in AI (`test/tools/mock-chat.mjs`) drives each tool end to end on the dev copy with a scratch `--user-data-dir`, and screenshots check the cards, badges and gestures.
- One live check each on Claude and Gemini, including a screenshot lookup.

## Left to the builder

- How her windows are kept out of a screenshot.
- Exact Start-menu matching (fuzzy threshold) and the file type blocklist.
- Card styling in each theme.
- The exact built-in lines when a timer or reminder goes off.
