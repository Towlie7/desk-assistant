# Project Makise

A transparent, always-on-top 3D avatar that lives on your Windows desktop and chats with you,
powered by Claude, Google Gemini, Groq, Ollama (local) or any OpenAI-compatible service.

(It used to be called Desk Assistant. The repositories, the `desk-assistant` package name and the settings folder
in `%APPDATA%\desk-assistant` keep the old name, so updates and your settings carry straight over.)

## Setup (Windows)

1. Install Node.js LTS from https://nodejs.org (accept the defaults), then restart your terminal.
2. Put your model in her models folder (`.vrm` from VRoid is best; `.glb` / `.gltf` also work): start her once,
   right-click her and choose **Open models folder**, or just use the `models` folder in this project when
   running from source. If a `.gltf` arrives in a zip, extract it so the `.gltf`, `.bin` and textures stay
   together.
3. Open PowerShell in this folder and run:

       npm install
       npm start

4. Right-click the avatar, open **Settings**, pick an **AI service** and paste your API key
   (Ollama needs no key). Your key is stored encrypted on this PC.

If `npm install` leaves Electron half-installed, delete `node_modules` and the `package-lock.json`
file, then run `npm install` again (a folder on `C:` is more reliable than an external drive).

## Using it

- **Click** the avatar to open or close the chat. **Drag** it to move it.
- **Right-click** for the menu: settings, voice, always on top, idle animations, play a gesture,
  developer tools, clear conversation, quit.
- **Ctrl+Alt+Space** summons the chat from anywhere.
- **Several monitors:** drag her anywhere across your desktop. If you let go between two monitors she settles
  onto the one she is mostly on, and she can stand on the taskbar edge but never drifts off screen. For a quick
  hop, press **Ctrl+Alt+M** to send her to the next monitor (left to right), or right-click > **Move to monitor**
  to choose one. She remembers where she was when you restart, fits her size to each monitor, and finds her way
  back onto a screen if a monitor is unplugged.
- Her head and eyes follow your cursor around the desktop while it moves, and she looks around when it stops.
- **The mouse only reaches her.** Clicks on the empty, transparent space around her pass through to whatever
  is underneath. Hover over her (or the chat and settings panels) and the mouse works normally.
  Turn this off in Settings if you would rather the whole window catch clicks.
- **Size:** right-click > **Size** for quick presets (75% to 175%), or use the **Size** slider in Settings
  (press **Save settings** to apply it). The window grows with her, so she is simply bigger on screen.
  Very large sizes are capped to what fits on your screen.
- The **gear** button next to **Send** in the chat opens Settings, in case you can't right-click.

### AI services

| Service | Notes |
| --- | --- |
| Claude | Needs an API key from console.anthropic.com (pay as you go). Try `claude-haiku-5-5` for a cheaper option. |
| Google Gemini | Free tier available from Google AI Studio. Use the lowercase model code (for example `gemini-3.5-flash-lite`), not the display name. |
| Groq | Free tier available. Enter a model name from Groq's list. |
| Ollama | Runs on your own PC, no key needed. Enter the name of a model you have pulled. |
| Amazon Bedrock | Pay-as-you-go through your AWS account. Uses a Bedrock API key, a region and a model ID (see below). |
| Custom | Any service with an OpenAI-style `/chat/completions` endpoint. |

### Using Amazon Bedrock (AWS)

1. In the AWS console open **Amazon Bedrock**, then **API keys**, and create a key (a long-term key is the
   simplest; AWS shows it once, so copy it).
2. In Settings choose **Amazon Bedrock (AWS)**, paste the key, and enter your **AWS region**
   (for example `us-east-1`).
3. Enter a **model ID**. The default is `global.anthropic.claude-haiku-5-5` (fast and inexpensive); for a
   stronger model try `global.anthropic.claude-sonnet-5-5`. IDs starting with `global.` or `us.` /`eu.` are
   cross-region inference profiles, which many models need.
4. **Save settings** and say hello.

Usage is billed by AWS. Only Bedrock API keys are supported, not IAM access keys or SSO. If you get an access
error, check in the Bedrock console that the model is available to your account in the region you chose.

Free tiers change often and may use your conversations to improve their models, so check each
provider's terms before sharing anything private.

### Voice

Off by default. Turn on **Speak replies aloud** in Settings or the right-click menu, then pick a
voice, pitch and speed (use **Test voice** to try them). The Windows voices work right away; add more under
Settings > Time & language > Speech.

**Natural voice (optional).** A much more human voice that runs entirely on your PC; nothing she says is sent
anywhere. In **Settings > Voice**, under **Natural voice**:

1. Pick what runs it: **Graphics card** (about 340 MB, the fastest) or **CPU** (about 107 MB, works on any PC).
2. Optionally choose an **install location** with **Change…**. The files go in a `Makise Speech` folder there
   (default: `%APPDATA%\desk-assistant\speech`). Changing it later moves them.
3. Press **Download & install**, then pick one of the 28 voices in the voice list and press **Save**.

It speaks English. The first reply after starting her, or after 10 quiet minutes, takes a few seconds longer while
the voice loads, and she may freeze for half a second as it does. If the voice ever fails, she carries on with a
Windows voice. **Remove** deletes the files again.

**Her mouth** forms the vowels she is actually saying and closes on m, b and p. With the natural voice the timing
is exact. With a Windows voice each word starts on time and the shapes are guessed from its spelling. Plain
`.glb` models without mouth shapes just speak.

The voice is [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) (Apache 2.0), downloaded from Hugging Face.

### Talking to her (voice input)

Optional, and off until you install it. Everything runs on your PC: nothing you say is sent anywhere.

1. Open **Settings > Voice** and, under **Voice input**, pick a **speech engine**:
   - **NVIDIA GPU** (about 1.4 GB): answers in well under a second. Offered when an NVIDIA card is found.
   - **CPU** (about 240 MB): a second or two per request, for PCs without an NVIDIA card.
2. Optionally choose an **install location** with **Change…**. The files go in a `Makise Voice` folder there
   (default: `%APPDATA%\desk-assistant\voice`). Changing it later moves them.
3. Press **Download & install**. It downloads, checks and tests everything, then says **Ready**.
4. Turn on **Voice input on**, check **Listen for her name**, pick your **Microphone**, and press **Save**.

Then say her name and your request in one breath: "Makise, what time is it?" or "Hey Christina, tell me a
joke". Saying just "Makise" and pausing works too: she waits a few seconds for the request. Press
**Ctrl+Alt+V** to talk without saying her name (press again to finish early). What you said appears in the
chat like a typed message, and typing still works as before. A small microphone next to **Send** shows when
she is listening; right-click her for **Listen for her name** to switch it off quickly.

If **Voice replies** is off she answers in the chat (and still moves as she talks); if it is on she answers aloud.
She doesn't listen for her name while she is speaking, so she can't trigger herself.

The speech engine loads when you start talking and unloads after 10 minutes without a request, so it holds
no graphics memory while you aren't using it (the first request after that takes about a second longer).
If she can't hear you, check Windows **Settings > Privacy & security > Microphone** allows desktop apps.
**Remove voice files** in Settings deletes everything again.

The downloaded parts come straight from their projects: the [whisper.cpp](https://github.com/ggml-org/whisper.cpp)
speech engine and the Whisper models (MIT), and the [Vosk](https://alphacephei.com/vosk/) small English model
(Apache 2.0), which listens for her name. The Vosk listener code (`vosk-browser`, Apache 2.0) ships with her.

### Idle animations

When she is idle she picks things to do: hands on hips, hands behind her back, hands clasped in front
(with a finger fidget), brushing her hair back, playful arm swinging, pacing back and forth with her hands
behind her back, pulling out a can and taking a drink (every few minutes), foot tapping and leg swinging,
plus breathing, weight shifting, blinking and eye movement. Her movement is deliberately imperfect so she
doesn't look mechanical: irregular breathing, springy arms that lead with the shoulder and trail with the
wrist, weight shifts at random moments, eyes that jump slightly and move before her head, glances around
when your cursor is still (often with a blink as her gaze jumps), and mouth shapes that vary while she talks.
Her whole body joins in a gesture: her shoulders lift as an arm goes up, she cocks a hip with her hands on her
hips, stands taller with her hands behind her back, glances down at clasped hands, and tips her head into the
hand that brushes her hair. Her relaxed standing pose is worked out from her own skeleton and coat, so her arms
hang close to her sides whatever model you use. Use right-click > **Play gesture** to
preview any of them, or switch them off with **Idle animations**.

### Personalities

She is always the same Makise, but you can switch how she acts. Five personalities are included:

| Personality | How she acts |
|---|---|
| Kurisu | The default: dry, a little stern, teases, and denies caring |
| Gentle | Warm and patient, says it plainly when she is glad or worried |
| Sarcastic | Deadpan and mock exasperated, but the help is real |
| Focus | Short answers, no small talk, rarely speaks up |
| Study buddy | Has you try first, gives hints, checks that you got it |

Switch with right-click > **Personality**, in Settings > **Personality**, or by asking: "focus mode", "switch to
Gentle", "back to normal" (= Kurisu), typed or spoken. Looser requests ("be nicer to me today") work too, through
the AI. A switch counts from her next reply and keeps the conversation going.

In Settings > **Personality** you can change each one, reset it, or press **+ New** to make your own from a copy of the
one shown. Each has its own text, how often she speaks up, how lively her gestures are, which moods she leans towards
or rarely shows, and, if you want, its own voice. If speaking up is Off under Reactions, it is off in every personality.
**Who she is**, at the top, is the part they all share. Her memory, tools and looks are shared as well.

### Moods

Her face and body follow the mood of what she says: happy, smug, annoyed, flustered (with a blush),
surprised, thinking (hand to chin), sad and curious. The mood can change partway through a reply
("Wait, really? ...Well, obviously I knew that." goes from surprised to smug), timed to her voice: each
mood's part of the reply is spoken on its own, so the change lands on the right words. With voice replies
off, it changes as the words appear.

It works with every AI service. The app asks the AI to start each reply with a hidden tag such as `[smug]`,
and to put another one in front of a sentence where the mood changes. The tags are added after her
personality text from Settings, never shown or spoken, and only these names count: `[neutral]` `[happy]`
`[smug]` `[annoyed]` `[flustered]` `[surprised]` `[thinking]` `[sad]` `[curious]`. If a model leaves the
tags out, the app guesses the mood from the words, and stays neutral when it is not sure.

When her mood changes she strikes a matching gesture (hands on hips and a head shake when annoyed, hands
behind her back and chin up when smug, brushing her hair when flustered...), then relaxes her arms while
her face and posture keep the mood. With **Idle animations** off, only her face, head and posture change.
Switch the whole thing off with **Moods** (right-click menu or Settings > Behaviour); preview each one with
right-click > **Play mood**.

### Reactions (speaking up on her own)

She sometimes acts without being asked: she greets you when you come back after 15 minutes or more, nudges you
after two hours without a break, remarks on the morning, midday and the small hours, and now and then shares a
thought. Click her or pick her up and she reacts to that too. With the chat closed, what she says appears in a
speech bubble above her head: click it to open the chat and answer.

Settings > **Reactions** (or right-click > **Speaks up on her own**) sets how often:

| Level | Lines a day, at most | Time between them, at least | About |
|---|---|---|---|
| Off | none | | nothing, clicks and drags included |
| Quiet | 3 | 2 hours | your return, long work |
| Normal | 8 | 45 minutes | everything |
| Chatty | 20 | 15 minutes | everything |

She stays silent while a fullscreen app, game, video or presentation is in front, while another program uses the
microphone (a call), while you are talking with her, and while you are away. Otherwise she waits for a short pause
in your typing. She may miss a fullscreen video on a second monitor while you work on the first.

Her lines come from Google Gemini (with the key and model under AI service), from the AI you chat with, or only from
the built-in ones; about one in three is built-in in any case, and a built-in line steps in when the AI does not
answer. Such a request holds her personality, what happened ("the user came back after 3 hours"), the time, her last
few lines and, unless you switch it off, the facts she remembers about you. It never holds anything about your
windows, programs, clipboard or screen. You can add lines of your own, which stay on your PC.

## Animation clips

Besides her built-in gestures she can play animation clips: `.vrma` files (VRM Animation), the format VRoid
Studio, VRoid Hub, Blender (with the VRM add-on) and many motion-capture apps export. Put them in the
`animations` folder inside her models folder (right-click > **Play animation** > **Open animations folder**), then
right-click > **Play animation** to play one once, or **Loop** to repeat it until **Stop animation**. Clips in
`animations\idle` also play now and then on their own when **Idle animations** is on.

**Mixamo clips work too.** [Mixamo](https://www.mixamo.com) (free with an Adobe account) has thousands of
motion-capture clips: idles, waves, thinking poses, dances. Pick any character there (or upload none), choose an
animation, and download it as **FBX** (either "With Skin" or "Without Skin"; tick **In Place** for walks and runs
so she stays put). Drop the `.fbx` file into the same `animations` folder: she converts it onto her own skeleton
when it loads. Mixamo's license lets you use its animations in your own projects; you cannot resell the files
themselves.

Where to find more `.vrma` clips: VRoid's free official pack (greeting, peace sign, spin, model pose and more) and
community packs on BOOTH (search for "vrma"); check each one's terms.

A clip blends in from whatever she is doing and blends back out at the end, so it never snaps. Only her body
follows the clip: she keeps her own blinking, lip sync, expressions and gaze. A clip that moves only some bones
(say, one arm) leaves the rest of her to her own idle animation. Clips made for any VRM character work on her.
Check each clip's license before sharing it, as with models.

To try it without downloading anything, `node scripts/make-sample-clip.js` writes a short sample, `wave.vrma`, to
the project's `models/animations` folder (copy it to her models folder in your user data for an installed copy).

## The can she drinks from

From time to time she pulls a can out, drinks, and puts it away (right-click > **Play gesture** > **Drink a can**
to see it now). Put a can model in `models/props` (a `.glb`, or a `.gltf` with its `.bin` and textures folder).
With nothing there she drinks from a plain, unbranded can.

A good one: "Dr Pepper Can" by crow (@crow.bite) on Sketchfab, CC BY 4.0 (download it as glTF; it needs a free
Sketchfab login). CC BY means you must credit the creator if you share anything that shows it. Brand names are
trademarks of their owners, so keep it to personal use on your own desktop.

## The Divergence Meter

Now and then she takes a Divergence Meter out of her coat pocket, holds it in both hands and turns it over,
puzzled, then puts it away (right-click > **Play gesture** > **Look over the Divergence Meter** to see it now). She turns it every which way: each end, down into
the tubes, underneath, over to the back, and up to her eye to look along it.
It needs a model named like `divergence_meter.glb` in `models/props`; without one she skips this gesture.
How she holds it, and how often, is in `METER_TUNE` and `INSPECT_EVERY` in `renderer/tuning.js`.

The one used here is "DivergenceMeter - Steins;Gate" by giuseppegamer1 on Sketchfab, CC BY-NC 4.0 (credit the
author, no commercial use). It is not in this repository or the public builds.

## Tweaking the look and feel

Open `renderer/tuning.js`, change a number, save, and restart the app:

| Setting | What it does |
| --- | --- |
| `HAIR_TUNE` | Where the hair-brushing hand goes (distance from the head, height, start and end). |
| `COAT_PAD` | Gap between her hands and the jacket. Raise it if hands clip into the coat. |
| `HIPS_HAND_PAD` | How close the hands-on-hips pose sits to the jacket. |
| `SWING_BEAT` | Speed of the playful arm swing. |
| `HAIR_PUSH`, `HAIR_PUSH_RANGE` | How strongly and from how far her hands push her hair. 0 turns it off. |
| `PACE_RANGE` | How far she walks to each side while pacing (trimmed to fit the window). |
| `PACE_HIP_SWING`, `PACE_STEP_RATE` | Her step length and step speed while pacing. Her walking speed follows from these, so her feet do not slide. |
| `LIVELINESS` | How loose and alive her idle movement is. 1 is the default; raise it for livelier, lower it for calmer. |
| `DRINK_EVERY` | The least time, in seconds, between her drinks. |
| `CAN_LOOK` | How the can is lit: reflection strength, how metallic it is, and how bright its colours are. Use it if the can looks dark or washed out. |
| `GRIP_CURL` | How tightly her fingers wrap around the can (1 = round it; raise for tighter, lower for looser). |
| `DRINK_TUNE` | Can size, where her lips are (the can's top is brought there), how far she turns and tilts her head, and how the can sits in her hand. Use it if the can looks misplaced. |
| `HAND_PHYSICS` | Invisible hand colliders for the hair physics. Set to `false` if the hair jitters. |
| `MAX_FPS` | Most frames per second she is drawn at (60). Keeps fast monitors from redrawing her 120-165 times a second; raise it if you want, lower it to save more power. |

Other settings (personalities, framing, turning the model around) are in the Settings panel.

## Project layout

    main.js            Electron main process: window, settings, AI requests, menu
    preload.js         The only bridge between the page and the main process
    renderer/
      index.html       Page and settings panel
      style.css        Styling
      renderer.js      3D avatar, animation, gestures, chat UI
      clips.js         Plays .vrma and Mixamo .fbx animation clips, blended with her own animation
      tuning.js        Numbers you are likely to tweak
      mood/            Moods: reading the mood tags, guessing a mood, speaking a reply mood by mood,
                       blending moods, her mood faces, the blush and the mood gestures
      reactions/       The speech bubble, and the hop or tilt when she is clicked or picked up
    modes/             Her personalities: the included ones, how they are saved, the short commands, the prompt text
    mood/prompt.js     The mood-tag instruction added to the system prompt
    reactions/         Speaking up on her own: the rules and limits, her lines, the AI request, the busy check
    updater.js         Checks GitHub for new versions and installs them
    scripts/release.js Builds the installer and uploads it to a draft GitHub release (npm run release,
                       or npm run release:private for the build with your models, to the private repository)
    scripts/make-sample-clip.js  Writes a sample wave clip to models/animations
    models/            Her model, when running from source (installed copies use a folder in your user data)
    build/             App icon, installer artwork and extra installer pages (installer.nsh)

## Build an .exe

    npm run dist

This makes an installer in the `dist` folder (`Project Makise Setup x.y.z.exe`). It walks you through: a welcome
page, who to install for and where, then a finish page with **Start Project Makise now** and **Create a desktop
shortcut** (both ticked; untick either). Uninstalling removes the shortcut too. Updates install silently and leave
your shortcuts as they are. The icon and installer art are in `build/`. Installed copies can update
themselves (see below). For a single portable `.exe` that cannot update itself, run `npm run dist:portable`.
If the build complains about symbolic links, turn on Windows Developer Mode and run it again. Windows
SmartScreen may warn about an unsigned app: click **More info**, then **Run anyway**.

**Her model is not packed into the build.** Builds never contain your model or the can, so it is safe to share
or upload them. Installed copies read her model from a folder in your user data (right-click her > **Open
models folder**), which updates and uninstalling leave alone.

## Updates and releases

She can check a GitHub repository for new versions, in the background (a few seconds after starting, then every
six hours) or when you ask: right-click her > **Check for updates...**, or **Settings > Check for updates now**.

- **Installed copy:** she asks, downloads the update in the background, and installs it when you press
  **Restart now** (or the next time you quit). Your settings, key and models are kept.
- **Portable build, or running from source (`npm start`):** these cannot replace themselves, so she tells you a
  new version exists and opens its download page.
- **"Skip this version"** stops her mentioning one version; a manual check still offers it.

### Setting it up (once)

1. Create a **public** repository on GitHub for the code (for a private one, see "Private builds" below). Do not
   put your model or any key in it: the `.gitignore` here already leaves out `models/` and common key files.
2. In `package.json`, under `build.publish`, replace `YOUR_GITHUB_NAME` (and the repository name, if different).
3. That's all: she checks the repository named in `build.publish` by default. Settings > **GitHub repository for
   updates** can point her at a different `owner/name`; leaving it blank goes back to the default.

### Publishing a new version

1. Raise `version` in `package.json` (for example `0.3.0` to `0.3.1`). Updates are only offered when the version
   on GitHub is higher than the one running.
2. Sign in to the GitHub CLI once (`gh auth login --hostname github.com --git-protocol https --web`). The release
   script borrows that login, so you never need to make or paste a token. (Setting `$env:GH_TOKEN` also works.)
3. Commit your changes, then in PowerShell:

       npm run release

   This creates a **draft** release for the version, builds the installer and uploads it with the files the updater
   needs (`latest.yml` and the `.blockmap`), then checks all three arrived. It stops with a message if that version
   is already published (raise the version first) or if duplicate drafts exist. Running it again for the same
   unpublished version replaces the draft's files.
4. Open the draft on GitHub, add release notes if you like, and press **Publish release**. Drafts are invisible
   to the updater until you publish them.

### Private builds (your model and animations included)

Most model licenses (and Mixamo's terms) forbid sharing the files, so they never go in the public build. For your
own PCs there is a private build that carries the whole `models` folder (model, props, animations) and is
published to a **private** repository named like the public one plus `-private` (for example
`yourname/desk-assistant-private`):

1. Create that repository on GitHub as **private**, with a README so it has a first commit.
2. `npm run release:private` builds the installer with `models` inside and uploads a draft there. It refuses to run
   if the repository is not private. Publish the draft on GitHub as usual.
3. Make a token she can update with: GitHub > Settings > Developer settings > **Fine-grained tokens** > Generate
   new token. Repository access: **Only select repositories** > the private one. Permissions: **Contents: Read-only**
   (nothing else). Give it a long expiry.
4. Install the private build once (download it from the private release page while signed in to GitHub). In
   Settings, paste the token into **Update token** and press **Check for updates now**. The private build already
   points at the private repository. The token is stored encrypted, like your API keys.

Models in your user models folder still win over the ones built in, so you can change her without a new build.

Updates are checked against files you publish yourself, but the program is not code-signed, so Windows treats it as
from an unknown publisher. Keep your GitHub account secure (two-factor sign-in), since whoever can publish to the
repository can send updates to every copy.

## Troubleshooting

- **Update problems:** the Settings status line says what went wrong (no release published yet, repository set
  to private or misspelled, or GitHub limiting requests). Releases must be published, not drafts.
- **Developer tools** (right-click menu) shows errors and the `[gestures]`, `[hair]` and `[chat]` log lines.
  The terminal that ran `npm start` shows the same.
- **No reply and "..." forever:** the request is blocked or overloaded. Check your connection, VPN and
  firewall, and try another model.
- **Error 503 / 429:** the service is busy or you hit the free limit. Wait a bit or pick another model.
- **She can't be clicked** (the click-through detection misbehaving): press **Ctrl+Alt+Space** to open the chat,
  click the **gear** button, and turn off **Mouse passes through the empty space around her**.
- **Model faces away from you:** set **Turn model (degrees)** to 180 in Settings.

## Credits

- Natural voice: [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) by hexgrad (Apache 2.0), run by
  [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) by Microsoft (MIT)
- Pronunciation: the English module of [HeadTTS](https://github.com/met4citizen/HeadTTS) by Mika Suominen (MIT),
  with data from the [CMU Pronouncing Dictionary](http://www.speech.cs.cmu.edu/cgi-bin/cmudict) by Carnegie Mellon
  University (BSD)
- Optional prop: "DivergenceMeter - Steins;Gate" by giuseppegamer1, CC BY-NC 4.0, https://sketchfab.com/3d-models/divergencemeter-steinsgate-344a1e2d0ff44ca99357a7333ed75ba7
- Optional prop: "Dr Pepper Can" by crow (@crow.bite), CC BY 4.0, https://sketchfab.com/3d-models/dr-pepper-can-a9365fed61d3495e8c5bd3f541dda0d2
