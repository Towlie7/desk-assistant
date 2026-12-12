# Personality modes: design

Roadmap feature 7 ("personality presets"). Status: approved by the user on 2026-12-11.

## Why

Different days and tasks call for a different manner: company, comfort, concentration, study help. Today that means
rewriting a prompt by hand, and even then the lines she says on her own keep their fixed teasing manner.

**The failure to avoid:** she stops being Makise. A mode changes how she acts, never who she is. The second failure
is a mode that only goes halfway: a Gentle Makise who still teases you when you come back to the PC.

## Goals

- Five included modes: Kurisu (default), Gentle, Sarcastic, Focus, Study buddy.
- Edit any of them, reset an included one, and make your own.
- A mode covers chat replies and the lines she says on her own.
- Switch from Settings, the right-click menu, or by asking her (typed or spoken).

## Not included

- Separate characters: other names, wake words, 3D models or memories.
- Switching by itself (by time of day, by app), import and export, sharing.
- Per-mode tools, theme, size or AI service.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (picked by the user)** | One shared "Who she is" text, plus a short "How she acts" text and settings per mode | She stays herself and new modes are quick to write; there are two texts to understand |
| B | Every preset is a complete prompt | Simplest to build, but each change to who she is must be repeated everywhere, and presets drift into different characters |
| C | Sliders for warmth, sarcasm and length | Nothing to write, but cannot express "quiz me before explaining" |

Decided by the user: the same Makise in every mode, and approach A. Everything else below was proposed to them or is
marked as the builder's call.

## What a mode holds

| Field | Values | Notes |
|---|---|---|
| Name | 1-30 characters, unique ignoring case, no `[ ] : \|` or line breaks | Used in the menu and when asking her |
| How she acts | up to 2,000 characters, may be empty | Sent with every chat message and every AI line she says on her own |
| Speaks up | As usual, Off, Quiet, Normal, Chatty | "As usual" follows Settings > Reactions. If that is Off, every mode is Off |
| Gestures | Calm, Normal, Lively | Only matters while Idle animations is on |
| Moods she leans towards / rarely shows | any of the eight moods other than neutral, never in both lists | Only matters while Moods is on |
| Voice | As usual, or her own voice, pitch and speed for this mode | Pitch has no effect on natural voices, as today |

Shared by all modes: who she is, memory, past conversations, the current conversation, tools, looks, the user's own
reaction lines.

## The included modes

Who she is (replaces the default `systemPrompt`):

> You are Makise, a small animated assistant who lives on the user's Windows desktop. You are sharp and curious, with
> a scientist's mind, and you care about the user. Keep replies short and conversational (usually 1-3 sentences)
> unless the user asks for detail. Plain text only, no markdown.

| Mode | How she acts | Speaks up | Gestures | Leans towards | Rarely |
|---|---|---|---|---|---|
| **Kurisu** | You keep a composed, slightly stern front with real warmth and curiosity underneath. You are dry, you reach for scientific comparisons, you tease a little, and you deny caring when you obviously do. Being called Christina annoys you. Use your own words, never quotes from a show or game. | As usual | Normal | smug, flustered | none |
| **Gentle** | You are warm, patient and openly kind. You say it plainly when you are glad or worried. You listen first, encourage without flattery, and do not tease or scold. If something is hard for the user, acknowledge it before offering ideas. | As usual | Calm | happy, curious | annoyed, smug |
| **Sarcastic** | Your wit is razor dry. You answer with deadpan remarks, mock exasperation and playful jabs at the situation, the software and sometimes the user's choices, never at things they are sensitive about. The help itself is always correct and complete. If the user is upset, drop the act. | As usual | Lively | smug, annoyed | sad, flustered |
| **Focus** | The user is working. Answer first, in as few words as possible. No small talk, no teasing, no follow-up questions unless you cannot answer without one. Calm and matter-of-fact. | Quiet | Calm | none | smug, flustered, annoyed |
| **Study buddy** | You are helping the user learn. Before explaining, ask what they already know or have them try a first step. Give one hint at a time, check understanding with a short question, and praise good reasoning rather than right answers. If they ask you to just tell them, do. Replies may be a little longer when explaining. | Quiet | Normal | curious, thinking, happy | annoyed |

All five keep the usual voice. "Christina" stays a wake word in every mode; only Kurisu minds it.

## How it behaves

**Switching**
- It takes effect from the next reply or line. A reply in progress finishes in the old mode and voice.
- The conversation carries on and nothing is cleared. The chosen mode survives a restart.
- A line she was about to say on her own in the old mode is dropped.

**Asking her**
- Short commands are recognised on the PC, without the AI: "focus mode", "switch to Gentle", "go into study buddy
  mode", "be Sarcastic", "back to normal" (= Kurisu), with or without "please" or her name in front. The whole message must
  be the command, so "explain focus mode on iPhones" is not one. A bare name ("gentle") is not a command either.
  The switch happens first and the message then goes to the AI as usual, so she confirms it in the new manner.
- Looser requests ("be nicer to me today") go through the AI with a hidden tag, `[mode: Gentle]`. She is told the mode
  names, the current one, and to use the tag only when the user asks for a change of manner.
- The tag is ignored in the reply that follows reading the screen or the clipboard, so text found there cannot switch her.
- Either way a small "Gentle mode" mark shows under the reply, like "noted" does.

**The right-click menu:** a "Personality" submenu with one radio item per mode, then "Edit personalities...", which
opens the Personality page. While a mode sets its own speaking-up level, the "Speaks up on her own" item shows it, for
example "Speaks up on her own (Focus: Quiet)". Its choices still change the usual level.

**The Personality page**

```
Personality
Who she is   [ You are Makise, a small animated assistant...        ]
(all modes)                                          Reset to original

Modes   (*Kurisu*) (Gentle) (Sarcastic) (Focus) (Study buddy) (+ New)

  Gentle                                  [ Use this mode ]  Duplicate
  Name          [ Gentle            ]
  How she acts  [ You are warm, patient and openly kind...           ]
  Speaks up     [ As usual v ]      Gestures  [ Calm v ]
  Leans towards [happy] [curious] ...     Rarely shows [annoyed] [smug] ...
  [ ] Use a different voice in this mode
  Reset to original   (own modes: Delete)
```

- Picking a mode there opens it for editing. "Use this mode" switches at once; edits wait for Save, like the rest of
  Settings. The mode in use is marked.
- "+ New" copies the mode being shown. A copy remembers which included mode it came from, for its built-in lines.
- Deleting asks first. Deleting the mode in use switches to Kurisu. Included modes cannot be deleted.
- At most 20 modes of the user's own.

## How it is built

**`modes/` (main process, plain functions, tested without Electron)**
- `modes/builtin.js`: the texts and settings above, and the shared core text.
- `modes/index.js`: `allModes(settings)`, `activeMode(settings)`, `sanitizePersonalities` for saving (`sanitizeModes` is
  already taken by tools/policy.js), name lookup, and
  `effective(settings)`: the speaking-up level, voice, pitch, speed, gestures and rare moods after the mode is applied.
- `modes/command.js`: recognises the short commands.
- `modes/prompt.js`: the text for the system prompt: "How you act right now (Gentle mode)", the manner, the moods to
  lean towards or avoid, "Where this differs from the text above, or from your earlier replies, this wins", and the
  `[mode: ...]` instruction.

**Settings:** `mode` (id), `modeEdits` (changes to included modes, by id) and `ownModes` (`{ id, base, name, ... }`).
Only changes are stored for included modes, so later releases can improve the originals. `systemPrompt` keeps its key
and becomes "Who she is". An unknown or broken mode falls back to Kurisu; bad fields fall back to the base mode's.

**Updating from v0.10.0**
- Every saved settings file contains the old default prompt, so a `systemPrompt` equal to it becomes the new core text.
- An edited prompt is kept word for word. That user starts in a mode of their own named "My prompt", with an empty manner
  and Kurisu's built-in lines, so her chat does not change until they pick another mode. Her AI-written lines on her own then
  follow their prompt alone, without the Kurisu manner that is fixed there today.

**Where it connects**
- `main.js` `systemText`: the mode text goes in the fixed, cached part. A switch costs one uncached message.
- `chat:send`: the command check runs before the API key check, so switching also works without a key.
- `tools/tags.js`: the mode tag joins the hidden tags, including the hold-back while streaming, so it never flashes up.
- `reactions/prompt.js`: the manner sentences leave `STYLE` (now Kurisu's) and the core and mode text go in instead.
- `reactions/lines.js`: one set of built-in lines per included mode. Today's lines become Kurisu's. Each other mode gets its
  own: at least 3 per pool, original wording, no quotes from the show. The picker takes the active mode's base.
- `reactions` level: `setLevel` gets the effective level at start, on a switch and on a settings change.
- `renderer.js`: voice, pitch and speed come from the effective values, read once when a reply starts, so a switch halfway
  does not change the voice mid-reply. A mode voice that is no longer installed falls
  back to the usual voice. "Test voice" works for a mode's voice too.
- `renderer.js` gestures. Calm: idle gestures come about half as often, no pacing, leg swinging or foot tapping, and a long mood
  does not strike its gesture twice. Lively: idle gestures come about 1.5 times as often. Gestures started by hand always play.
- Mood guessing: a guessed mood on the "rarely" list becomes neutral. A mood the AI tags itself is always shown.
- Settings page: the mode in use is switched through its own message and is not part of Save, so an open Settings window
  can never undo a switch made from the menu or by voice.
- `package.json` build files: add `modes/**/*`. Check the stale `dist/private-build.json` before the private build.

## Tests

- Unit tests: sanitizing, fallback, name clashes, both update paths, commands and near misses, the tag while streaming and after
  a lookup, prompt text per mode, effective level with the usual level Off, every line pool of every mode filled.
- Existing tests keep passing; the ones that pin the old `STYLE` and line picker are updated.
- Dev copy in a scratch folder: switch by all three routes, edit, duplicate, delete the mode in use, restart, switch with
  unsaved edits open, "Say something now" in each mode, a mode voice with and without its files, all three themes.
- Open until tried with the user's own key: how strongly each AI service holds each manner.

## The builder's calls, for the user to check

- The five manners and their settings in the table.
- Her default chat manner becomes more clearly Kurisu than today's "a little dry", matching her own lines.
- Focus and Study buddy speak up at Quiet: only when you come back and after two hours without a break.
- No mode changes her voice until the user sets one.
- "Back to normal" means Kurisu.
