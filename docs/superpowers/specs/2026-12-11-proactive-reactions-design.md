# Proactive reactions: design

Roadmap feature 6. Status: approved by the user on 2026-12-11.

## Why

She should feel present, not just waiting for input. The failure to avoid is being annoying: a feature that talks
too often, at the wrong moment, or shows errors nobody asked for would be worse than none.

## What she does

| Trigger | When | Line from |
|---|---|---|
| You're back | 15 min or more without input (or locked, or asleep), then input again. Also when the app starts, if she last saw you 15 min or more ago. 3 h or more away uses the "long away" lines | AI or built-in |
| Long work | Every 2 h of activity without a 5 min break | AI or built-in |
| Time of day | Morning (5-11), midday (12-14) and late night (0-5): each at most once a day, while you are active. Coming back in the morning is one line, not two | AI or built-in |
| Unprompted | While you are active, at a random moment (see levels) | AI or built-in |
| Click | Opens the chat as today, plus a small face and movement reaction (at most every 20 s). A line on about 1 click in 5 (at most every 2 min), or when clicked 4 times within 6 s | Built-in only |
| Drag | Surprised when picked up, then settles when put down. A line at most every 10 min | Built-in only |

## How often (user's choice: Normal by default)

| Level | Most per day | Shortest gap | Unprompted after | Triggers |
|---|---|---|---|---|
| Off | 0 | - | - | None, clicks and drags included |
| Quiet | 3 | 2 h | - | You're back, long work |
| Normal | 8 | 45 min | 60-150 min since her last line | All |
| Chatty | 20 | 15 min | 25-60 min since her last line | All |

Click and drag lines do not count towards the day or the gap. The count and the last times are kept in
`reactions.json` in the settings folder, so restarting does not reset them.

## When she stays silent

Checked before every line except click and drag reactions:

- A fullscreen app, game, video or presentation is in front.
- Another program is using the microphone (you are probably in a call).
- You are talking to her, she is thinking, speaking or listening, or an Allow / Deny card is open.
- You chatted with her in the last 10 minutes (unprompted and time-of-day lines only).
- You are away: no input for 5 minutes.
- You are in the middle of typing or moving the mouse: she waits for a 3 s pause. If the moment has not come within
  10 minutes the line is dropped, never saved up.
- The app cannot tell whether a fullscreen app is running. Settings says so, so the silence is not a mystery.

**How fullscreen is checked:** one short, hidden PowerShell call right before she would speak, so nothing runs in the
background. It asks Windows for its notification state (`SHQueryUserNotificationState`), checks whether the window in
front covers its whole monitor without being just maximised, and reads Windows' own record of which programs are using
the microphone (hers is ignored). It reports only yes or no: no window titles or program names are kept or sent.

Known limit: a fullscreen video on a second monitor while you work on the first may not be noticed.

## Her lines

- **Source** (user's choice): Gemini by default, or the same AI as chat, or built-in only. It uses the key and model
  already saved for that service, whatever the chat itself uses.
- **Mix** (user's choice): about 1 in 3 of these lines is built-in even when an AI is on.
- **Fallback:** no key, an error, no answer in 15 s, or an unusable answer means a built-in line, and no error shown.
  After a "limit reached" answer she uses only built-in lines for an hour.
- **Built-in lines:** the ten the user approved, plus about 50 more in the same style, each with a mood. The last 15
  are not repeated. They are original lines in her manner, not quotes: the show's lines are copyrighted and the
  repository is public.
- **Your own lines:** a box in Settings, one line each, kept in the settings file on this PC only. A line may start
  with `back:`, `work:`, `morning:`, `midday:`, `night:`, `click:` or `drag:`; without one it is an unprompted line.
  They join the built-in lines and are never sent to an AI by this feature.

**What the AI is sent:** her personality, the mood tags, short style notes, what just happened ("the user is back after
3 hours"), the local time, her last few own lines (to avoid repeats; the user's own lines are left out) and, unless
switched off, the remembered facts. Never window titles, programs, the clipboard or the screen. It is asked for one
line under 25 words. Tool and memory tags in the answer are removed and never acted on.

**Answering her:** her latest own lines (up to 3 since your last message) go along, hidden, with your next message, so
"what do you mean?" works. They are not saved in past conversations.

## How she shows it

- **Chat open:** the line appears in the chat.
- **Chat closed:** a speech bubble above her head (user's choice, style A), in the current theme, with her name.
  - Shown for 5-10 s depending on length, longer while the mouse is on it or she is still speaking it.
  - Clicking it opens the chat with the line already there. It never takes the keyboard focus.
  - Her window grows upwards for it and shrinks back, as it does for the chat, without moving her. With no room above
    her on the screen, the bubble overlaps the top of her instead.
  - A new line replaces the old one. Opening the chat closes it.
- **Voice replies on:** she says it too, and does not hear herself.
- **Face and body:** the line's mood, as in chat. Moods off: no face. Idle animations off: no gestures.
- **The static Kurisu model:** bubble and voice, plus a small hop or tilt of the whole body.

## Settings

A new **Reactions** section (No.9): the level, where her lines come from, "Let her use what she remembers about you"
(on by default), your own lines, and a **Say something now** button that ignores the limits so it can be tried out.
The level is also in her right-click menu.

With a Google project without billing, Gemini's free tier applies; its limit is shared with Gemini chats, and Google
may use what is sent to improve its products. Settings says this next to the choice.

## Approaches

1. **The main process decides, her page performs (chosen).** Only the main process can see away time, locking and
   fullscreen. The rules are plain functions of time and events, so they can be tested without waiting hours.
2. **Her page decides.** Fewer parts, but it cannot see fullscreen or away time, and Windows may slow a covered page.
3. **A separate watcher that always runs.** Fastest to notice changes, but about 80 MB all day for a few lines.

## Parts

- `reactions/` (main process; also added to `build.files`): `engine.js` (the rules and limits, no Electron in it),
  `lines.js` (built-in lines, the user's own, no repeats), `prompt.js` (the AI request and cleaning its answer),
  `busy.js` (the Windows check), `store.js` (`reactions.json`).
- `main.js`: feeds the engine (idle time, lock, sleep, chat activity), makes the AI request apart from the chat history.
- `renderer/reactions/`: the bubble, and click and drag reactions. `renderer.js` only wires them in.

## Not in this feature

Hiding her during fullscreen, normal chat replies in the bubble, and Windows notifications stay in feature 8. No
reacting to which programs are open. No learning of habits.

## Testing

- Unit tests with a fake clock: every trigger, limit, level, quiet rule, restart, day change and sleep; the line
  picker; the AI fallbacks; the user's own lines; the busy check's answers.
- In the dev copy with scratch data and the stand-in AI: bubble in all three themes, at the smallest and largest size
  and at the top of the screen; chat open and closed; voice on; both models; a real fullscreen window.
- One independent review at the end.

## Calls made by Claude, for the user to check

- The exact times above (15 min away, 2 h of work, the time-of-day windows, the click and drag cooldowns).
- Staying silent while another program uses the microphone.
- Remembered facts are included by default, with a switch.
- Off also turns off click and drag reactions.
- Staying silent when the fullscreen check fails.
