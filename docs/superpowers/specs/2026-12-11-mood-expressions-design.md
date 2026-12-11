# Mood-driven expressions and gestures: design

Date: 2026-12-11. Project Makise, next roadmap feature after v0.5.0 (voice input).

## Intent

Her face and body should react to what she is saying: smiling, annoyed, flustered, surprised, thinking,
smug and so on, and change mid-reply when the reply changes tone ("Wait, really? ...Well, obviously I knew
that." goes surprised, then smug). It must work with every AI provider in Settings (Claude, Gemini, Groq,
Ollama, Bedrock, custom OpenAI-style), including small local models that follow instructions poorly.

## Goals

- A mood per section of a reply, timed to her voice, or to the streamed text when voice is off.
- Works with any provider: no provider-specific API features (tool calls, JSON mode).
- Face and body both take part; talking (mouth shapes, nods) keeps working on top of the mood.
- Each mood and gesture can be previewed from her right-click menu.

## Non-goals

- New moods for the static Kurisu GLB (no face morphs, no humanoid rig). She keeps floating as now.
- Emotion from the user's message or voice tone. Only her own reply drives her mood.
- Lip sync from audio phonemes; the existing procedural mouth stays.

## Anti-goals (a failure even if it technically works)

- Tags visible in the chat bubble, read aloud, or left in copied text.
- A mood that lands on the wrong words (two words late), or flickers between moods.
- Her looking stiff or robotic: moods must blend through the existing springs and wobble, not snap.
- Breaking the user's custom system prompt, or the replies of a model that ignores the tags.

## How it works today (relevant parts)

- `main.js` `chat:send` (~line 1084) streams deltas to the renderer (`chat:delta`) and returns the full reply;
  `systemText(cfg)` builds the system prompt from `settings.systemPrompt`. History keeps raw replies.
- `renderer/renderer.js`: `state` is `idle | thinking | talking`. `sendNow` shows the final text and calls
  `speak(text)`, one `SpeechSynthesisUtterance` for the whole reply; `onstart`/`onend` set `state`.
- Expressions are set every frame (~line 1677): blink, procedural vowels from `mouthAmp`, `happy` from
  talking / gestures, a faint drifting `relaxed`, `angry`/`surprised` only during the meter inspect.
- Gestures: an arm channel (`armCh`: none, hips, back, front, hair, armswing, pace, drink, inspect, clip) and
  a leg channel (`legCh`: none, tap, legswing), picked at random only while `state === 'idle'`; poses are
  solved from her skeleton in `setupGestures`. `postureTarget` adds lean and head tilt per gesture.
- Her VRM (VRoid, VRM 0.x) has presets joy, fun, angry, sorrow, Surprised, Extra, and separate morphs
  `Fcl_BRW_*`, `Fcl_EYE_*` (incl. `Joy_L/R`, `Close_L/R`), `Fcl_MTH_*` (incl. `Up`, `Down`, `Fun`).
  **No blush morph.**

## Approaches considered (timing a mid-reply shift)

1. **One utterance per mood section (chosen).** Split the reply at each tag and speak the pieces as queued
   utterances; switch mood on each piece's `onstart`. Always in sync with any voice; a ~0.2 s pause at each
   switch, which reads as a natural beat since shifts fall at sentence breaks.
2. One utterance, switch on `onboundary` word events. No pause, but some voices report late, coarsely or not
   at all, so it needs a fallback and sync is less predictable.
3. Estimated timing from text length and rate. Simplest, but drifts; a late switch looks wrong.

The user picked 1.

## Decided with the user

- **Detection: both.** Tags from the AI when present; a text guesser when the reply has none.
- **Mid-reply shifts** are allowed; each tag starts a new section.
- **Timing: one utterance per section** (above).

## Design

### Tags

- When moods are enabled, `systemText` appends a short instruction after the user's own prompt: start the
  reply with one mood tag in square brackets from a fixed list, and add another tag before a sentence where
  the mood changes. The list is the mood names below. The user's `systemPrompt` setting is not modified.
- Only exact known names in square brackets count (`[smug]`, case-insensitive, optional spaces). Any other
  bracketed text is left alone.
- Tags stay in the history sent back to the model (so it keeps the habit) and are stripped everywhere the
  user sees or hears text: the streamed bubble, the final bubble, speech, and any copy of the message.
- Streaming: deltas may split a tag (`[sm` + `ug]`). The renderer buffers a trailing unfinished `[...` until
  it can tell whether it is a tag.

### Fallback guesser

- Used only when the reply has no valid tag. One guess for the whole reply, from keywords and punctuation
  (e.g. "hmm", "let me think", "?!", "sorry", "hah", "obviously"). Conservative: if no rule is confident she
  stays neutral. Kept in its own small module with a table that is easy to extend.

### Moods (from the table agreed in conversation)

| Mood | Face | Body |
|---|---|---|
| neutral | today's resting face | today's idle behaviour |
| happy | smile (joy) | small bounce, arm swing |
| smug | half-lidded eyes, slight smirk | hands behind back, chin up |
| annoyed | brows down, flat mouth | hands on hips, foot tap, a head shake |
| flustered | blush (new), eyes dart away | brushes her hair, looks aside |
| surprised | wide eyes, brows up | small lean back, shoulders up |
| thinking | eyes up and to one side | hand to chin (new pose) |
| sad | sorrow, head down | hands clasped in front |
| curious | brows up a little | head tilt, lean in |

- Faces are mixes of the presets and the separate `BRW/EYE/MTH` morphs, so new looks like smug are possible.
  The vowel shapes for talking are layered on top; the mouth part of a mood is reduced while she talks so
  the two do not fight.
- **Blush** is new: the model has no morph for it, so it is added by the app (for example a soft overlay on
  the cheeks), only for models where it can be placed sensibly.
- **Hand to chin** is a new solved pose; the others reuse existing gestures (`back`, `hips`, `tap`, `hair`,
  `front`, `armswing`) plus head/posture offsets in the style of `postureTarget`.
- Head gestures (shake, tilt, nod) are short, procedural, and added to the head springs.

### Blending

- A mood has a weight that springs in and out (no snapping). Switching moods crosses over.
- **Moods respect the "Idle animations" setting** (`settings.idleGestures`), decided by the user: when it is
  off, moods change only her face plus small head and posture offsets, with no arm/leg gestures. Mood
  gestures run while she talks only when it is on. The right-click mood preview follows the same rule.
- While a mood is active, random idle gesture picks pause; the mood's gesture takes the arm/leg channels.
  Manual menu gestures and clips still override.
- Talking keeps its nods and mouth shapes on top of the mood face. The current "smile while talking" default
  applies only when no mood is set.
- After the last section is spoken, the mood holds briefly, then fades back to neutral idle over a few
  seconds. With voice off, the hold time scales with reply length (capped).
- If a new message is sent mid-reply, she keeps talking (as today) until the next reply arrives; then the
  remaining sections and their speech are dropped, the queue is cancelled as one unit, and the voice
  listener is paused/resumed around the queue as a whole, not per piece. *(Builder's call, keeps today's flow.)*
- A mood's gesture is **struck, then relaxed**: the arm/leg gesture plays for its normal length (as in the
  table of gesture durations), then the arms return to rest while the face, posture and head offsets of the
  mood hold for the rest of the section. A long section may re-strike a lighter variant now and then.
  *(Builder's call, from the "not stiff" anti-goal.)*
- The waiting-for-a-reply state (`thinking`) keeps today's look; the `thinking` mood is only for reply
  sections. *(Builder's call.)*

### Voice-off timing

- Each section's mood starts when the streamed text reaches its tag.

### Settings and menu

- A "Moods" toggle in Settings, on by default. Off: no prompt instruction, no tag parsing beyond stripping,
  today's behaviour.
- A "Mood" submenu in the right-click menu plays each mood for a few seconds, like the gesture previews.

## Constraints

- Code in `H:\claude\desk-assistant` (Electron + three.js + @pixiv/three-vrm). Commit nothing in `models/`.
- Must work for VRM models without the VRoid-specific morphs: fall back to the standard presets, and skip
  parts (blush, custom brows) that cannot be placed.
- Keep per-frame cost low; the frame loop already does a lot.
- Every mood and new gesture is checked on her with dev-copy screenshots (CDP on 9333, scratch
  `--user-data-dir`) before it is called done.

## Release

- Ships as v0.6.0 through the usual private-release flow (see CLAUDE.md), after the screenshot checks.
  *(Builder's call.)*

## Left to the builder

- The exact wording of the prompt instruction and the guesser's rules.
- How custom faces are registered (custom `VRMExpression`s vs writing morph influences directly), as long as
  blink and vowels still combine correctly.
- How the blush is drawn.
- The exact weights, timings and spring constants, tuned by screenshots.
- Module layout (e.g. a new `renderer/mood.js` for parsing, timing and face mixes).
