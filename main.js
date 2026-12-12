// Project Makise: main process (window, settings, AI requests, system menu).
const { app, BrowserWindow, ipcMain, Menu, protocol, net, screen, globalShortcut, safeStorage, dialog, shell, clipboard, desktopCapturer, Notification, powerMonitor } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const sdk = require('@anthropic-ai/sdk');
const Anthropic = sdk.default || sdk.Anthropic || sdk;
const { createUpdater, parseRepo } = require('./updater');
const { VOICE_DEFAULTS, sanitizeVoiceSettings } = require('./voice/settings');
const { MOOD_NAMES, buildSystemText, stripMoodTags } = require('./mood/prompt');
const { BUILT_IN_MODES, CORE_PROMPT } = require('./modes/builtin');
const { allModes, activeMode, splitModes, effective, migrateModes } = require('./modes');
const { matchModeCommand, findMode } = require('./modes/command');
const { mannerText, modeInstruction } = require('./modes/prompt');
const { modeMenu, levelLabel } = require('./modes/menu');
const { createMemoryStore } = require('./memory/store');
const { parseMemoryTags, allowedOps } = require('./memory/tags');
const { parseToolTags, createHiddenTagStripper } = require('./tools/tags');
const { sanitizeModes } = require('./tools/policy');
const { toolsSection, pendingSection, timeStamp, lookupSection } = require('./tools/prompt');
const { createReminders, dueLine } = require('./tools/reminders');
const { listStartMenuApps, parseStartApps } = require('./tools/open');
const { createWeather, unitFor } = require('./tools/weather');
const { captureScreen } = require('./tools/screen');
const { createRunner } = require('./tools/runner');
const { searchSessions } = require('./memory/search');
const { memoryInstructions, factsSection, recallSection, factsWithinBudget } = require('./memory/prompt');
const { LEVEL_NAMES, createEngine } = require('./reactions/engine');
const { createPicker } = require('./reactions/lines');
const { ownLinesNote } = require('./reactions/prompt');
const { createBusyCheck } = require('./reactions/busy');
const { createStore } = require('./reactions/store');
const { createReactions } = require('./reactions');
const { gripOf, dragBounds, steadyCorner } = require('./reactions/drag');
const { claudeRequest, trimmedHistory, usageLine } = require('./chat/claude');
const { createVoiceInstaller, silentWav, hasNvidiaGpu, SPEECH_KIND } = require('./voice/installer');
const speechCatalog = require('./voice/speech-catalog');
const { voiceLabel, voiceAfterInstall, voiceAfterRemove } = require('./voice/speech-voices');
const { createWhisperEngine } = require('./voice/engine');
const voiceCatalog = require('./voice/catalog');

// Where releases are published. Used as the update repository unless she is given another one in Settings.
// An installed build names it in resources/app-update.yml (written by electron-builder from build.publish, so the
// private build names the private repository); running from source, it comes from build.publish in package.json.
const DEFAULT_UPDATE_REPO = (() => {
  try {
    const yml = fs.readFileSync(path.join(process.resourcesPath, 'app-update.yml'), 'utf8');
    const owner = (yml.match(/^owner:\s*['"]?([^'"\r\n]+)/m) || [])[1];
    const name = (yml.match(/^repo:\s*['"]?([^'"\r\n]+)/m) || [])[1];
    const repo = owner && name ? parseRepo(`${owner.trim()}/${name.trim()}`) : null;
    if (repo) return repo.slug;
  } catch { /* not an installed build */ }
  try {
    const gh = (require('./package.json').build.publish || []).find(p => p.provider === 'github');
    const repo = gh && gh.owner !== 'YOUR_GITHUB_NAME' ? parseRepo(`${gh.owner}/${gh.repo}`) : null;
    return repo ? repo.slug : '';
  } catch { return ''; }
})();

// The program is called Project Makise, but its settings, keys and models stay in the "desk-assistant" folder
// they have always used, whatever the display name (a --user-data-dir given on the command line still wins).
app.setName('Project Makise');
if (!app.commandLine.hasSwitch('user-data-dir')) {
  app.setPath('userData', path.join(app.getPath('appData'), 'desk-assistant'));
}

// Only one copy of the app at a time.
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();

// Custom scheme so the renderer can load ES modules, models and textures safely.
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }
]);

// ------------------------------------------------------------------ constants

// Window layout at 100% size: the avatar area is 320 x 420; opening the chat adds 280 above it.
const BASE = { stageW: 320, stageH: 420, chatH: 280, minChatH: 200, expandedMinW: 380 };
const SERVED_DIRS = ['renderer', 'models', 'node_modules']; // the only folders app:// may read from
const THEMES = ['amadeus', 'divergence', 'labcoat'];
const REACTION_SOURCES = ['gemini', 'chat', 'builtin'];

const PROVIDER_DEFAULTS = {
  claude: { label: 'Claude (Anthropic)', model: 'claude-sonnet-5-5', baseUrl: '', keyEnc: '' },
  gemini: { label: 'Google Gemini', model: 'gemini-3.8-flash', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/', keyEnc: '' },
  groq: { label: 'Groq', model: '', baseUrl: 'https://api.groq.com/openai/v1', keyEnc: '' },
  ollama: { label: 'Ollama (on this PC)', model: '', baseUrl: 'http://localhost:11434/v1', keyEnc: '' },
  aws: { label: 'Amazon Bedrock (AWS)', model: 'global.anthropic.claude-haiku-5-5', region: 'us-east-1', baseUrl: '', keyEnc: '' },
  custom: { label: 'Custom (OpenAI-compatible)', model: '', baseUrl: '', keyEnc: '' }
};

const DEFAULTS = {
  provider: 'claude',
  systemPrompt: CORE_PROMPT,   // who she is, in every mode
  mode: 'kurisu',       // how she acts right now: the id of one of her modes (modes/index.js)
  modeEdits: {},        // the user's changes to the included modes, by id
  ownModes: [],         // the user's own modes
  modelScale: 1,        // size of the whole avatar (the window grows with it)
  clickThrough: true,   // the mouse only reaches her, not the empty space around her
  voiceEnabled: false,
  voiceName: '',
  voicePitch: 1.1,
  voiceRate: 1.05,
  alwaysOnTop: true,
  idleGestures: true,
  moods: true,          // her face and body follow the mood of what she says (mood tags, see mood/prompt.js)
  memoryAuto: true,     // she saves facts about the user on her own (memory/prompt.js)
  memoryKeepSessions: true, // past conversations are kept on disk, for [recall: ...]
  autoUpdate: true,     // check GitHub for new versions in the background
  updateRepo: DEFAULT_UPDATE_REPO,   // where new versions are published, as owner/name
  updateTokenEnc: '',   // a read-only GitHub token for a private update repository, encrypted like the API keys
  skippedVersion: '',   // a version she was told to stop mentioning
  framing: 'full',      // 'full' or 'upper'
  modelRotation: 0,     // degrees, fixes a model that faces the wrong way
  theme: 'amadeus',     // the look of her chat and settings: 'amadeus', 'divergence' or 'labcoat'
  avatar: '',           // file name of the chosen model in the models folder; '' = the first .vrm (as before)
  toolModes: sanitizeModes(),   // per tool: 'always', 'ask' or 'never' (tools/policy.js)
  reactionLevel: 'normal',    // how often she acts on her own: 'off', 'quiet', 'normal' or 'chatty' (reactions/engine.js)
  reactionSource: 'gemini',   // who writes those lines: 'gemini', 'chat' (the AI she talks through) or 'builtin'
  reactionFacts: true,        // those requests may include what she remembers about the user
  reactionLines: '',          // the user's own lines, one per line; they never leave this PC
  weatherCity: '',      // shown name of her home city for [weather], '' = none
  weatherPlace: null,   // { name, country, lat, lon }, from Open-Meteo's place search when the city is saved
  weatherUnit: 'auto',  // 'auto' (from the locale), 'c' or 'f'
  ...VOICE_DEFAULTS     // talking to her: see voice/settings.js
};

// ------------------------------------------------------------------ state

let settings = { ...DEFAULTS };
let win = null;
let winSize = null;     // current window size, so dragging never changes it
let expanded = false;   // is the chat open?
let bubbleHeight = 0;   // room above her for a speech bubble (only while the chat is closed)
let settingsWin = null; // the settings window, open beside her
let settingsSide = 'left';
let history = [];
let chatEpoch = 0;      // bumps whenever the conversation is cleared
let cursorTimer = null;
let updater = null;
let modelHumanoid = null; // is the loaded model a VRM (so clips and gestures fit it)? Reported by the page once it loads

// ------------------------------------------------------------------ settings

const settingsPath = () => path.join(app.getPath('userData'), 'settings.json');

function loadSettings() {
  let saved = {};
  try { saved = JSON.parse(fs.readFileSync(settingsPath(), 'utf8')); } catch { /* first run */ }
  saved = { ...saved, ...migrateModes(saved || {}) };
  settings = { ...DEFAULTS, ...saved };
  settings.providers = {};
  for (const [id, def] of Object.entries(PROVIDER_DEFAULTS)) {
    settings.providers[id] = { ...def, ...((saved.providers || {})[id] || {}) };
  }
  // Carry over settings saved by the earlier Claude-only version.
  if (saved.apiKeyEnc && !settings.providers.claude.keyEnc) settings.providers.claude.keyEnc = saved.apiKeyEnc;
  if (saved.model && !(saved.providers || {}).claude) settings.providers.claude.model = saved.model;
  delete settings.apiKeyEnc;
  delete settings.model;
  if (!settings.providers[settings.provider]) settings.provider = 'claude';
  if (!THEMES.includes(settings.theme)) settings.theme = DEFAULTS.theme;
  settings.toolModes = sanitizeModes(settings.toolModes);
  // Older copies saved an empty repository; a blank one means "use the default".
  if (!settings.updateRepo) settings.updateRepo = DEFAULT_UPDATE_REPO;
  // Moving from the public build to the private one: follow the private repository from now on.
  if (DEFAULT_UPDATE_REPO && settings.updateRepo + '-private' === DEFAULT_UPDATE_REPO) settings.updateRepo = DEFAULT_UPDATE_REPO;
}

function saveSettings() {
  fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
  fs.writeFileSync(settingsPath(), JSON.stringify(settings, null, 2));
}

// Keys are stored encrypted with the OS (Windows DPAPI) and only ever decrypted here, in the main process.
async function getApiKey(id) {
  const enc = settings.providers[id] && settings.providers[id].keyEnc;
  if (enc) {
    try {
      const r = await safeStorage.decryptStringAsync(Buffer.from(enc, 'base64'));
      if (r && r.result) {
        if (r.shouldReEncrypt) {
          try {
            settings.providers[id].keyEnc = (await safeStorage.encryptStringAsync(r.result)).toString('base64');
            saveSettings();
          } catch { /* keep the old copy */ }
        }
        return r.result;
      }
    } catch { /* fall through */ }
  }
  return id === 'claude' ? (process.env.ANTHROPIC_API_KEY || '') : '';
}

// The token for a private update repository, or '' when there is none.
async function getUpdateToken() {
  if (!settings.updateTokenEnc) return '';
  try {
    const r = await safeStorage.decryptStringAsync(Buffer.from(settings.updateTokenEnc, 'base64'));
    return (r && r.result) || '';
  } catch { return ''; }
}

// What the renderer is allowed to see: never the keys themselves.
function publicSettings() {
  const providers = {};
  for (const [id, p] of Object.entries(settings.providers)) {
    providers[id] = {
      label: p.label,
      model: p.model,
      baseUrl: p.baseUrl,
      region: p.region,
      hasKey: !!p.keyEnc || (id === 'claude' && !!process.env.ANTHROPIC_API_KEY)
    };
  }
  const { providers: _omit, updateTokenEnc, ...rest } = settings;
  return {
    ...rest,
    providers,
    active: effective(settings),          // the mode in use, ready to use
    modes: allModes(settings),
    modeOriginals: BUILT_IN_MODES,
    corePrompt: CORE_PROMPT,
    hasUpdateToken: !!updateTokenEnc,
    effectiveScale: scaleFactor(),
    maxScale: maxScaleFor(currentDisplay()),
    appVersion: app.getVersion(),
    updateMode: updater ? updater.mode() : 'notify',
    updateStatus: updater ? updater.status() : null
  };
}

// AWS region names look like us-east-1 or eu-central-1. Strictly checked, because the API key is sent
// to an address built from it.
const validRegion = (r) => typeof r === 'string' && /^[a-z]{2}(-[a-z]+)+-\d{1,2}$/.test(r);

function pushSettings() {
  const s = publicSettings();
  for (const w of [win, settingsWin]) if (w && !w.isDestroyed()) w.webContents.send('settings:changed', s);
}

// Her level for speaking up depends on her mode. Setting it drops a line that is waiting for its moment, so
// only when something really changed; `change` makes the change.
function withLevel(change) {
  const before = effective(settings);
  change();
  const after = effective(settings);
  if (after.level !== before.level || after.id !== before.id) reactions().setLevel(after.level);
}
// Switches her mode, from the menu, Settings or the chat. False when there is no such mode.
function useMode(id) {
  if (!allModes(settings).some((m) => m.id === id)) return false;
  if (id === settings.mode) return true;
  withLevel(() => { settings.mode = id; });
  saveSettings();
  pushSettings();
  return true;
}
ipcMain.handle('mode:use', (_e, id) => { useMode(id); return publicSettings(); });

// Accept only the settings we know about, with sane types and ranges.
function sanitizeSettings(p) {
  const out = {};
  if (typeof p.provider === 'string' && settings.providers[p.provider]) out.provider = p.provider;
  if (typeof p.systemPrompt === 'string') out.systemPrompt = p.systemPrompt.slice(0, 4000);
  for (const k of ['voiceEnabled', 'alwaysOnTop', 'idleGestures', 'moods', 'clickThrough', 'autoUpdate', 'memoryAuto', 'memoryKeepSessions', 'reactionFacts']) {
    if (typeof p[k] === 'boolean') out[k] = p[k];
  }
  if (typeof p.voiceName === 'string') out.voiceName = p.voiceName;
  if (THEMES.includes(p.theme)) out.theme = p.theme;
  for (const [k, lo, hi] of [['voicePitch', 0.5, 2], ['voiceRate', 0.5, 2], ['modelRotation', -360, 360], ['modelScale', 0.5, 2]]) {
    const n = Number(p[k]);
    if (p[k] !== undefined && Number.isFinite(n)) out[k] = Math.min(hi, Math.max(lo, n));
  }
  if (p.framing === 'full' || p.framing === 'upper') out.framing = p.framing;
  if (p.toolModes && typeof p.toolModes === 'object') out.toolModes = sanitizeModes({ ...settings.toolModes, ...p.toolModes });
  if (LEVEL_NAMES.includes(p.reactionLevel)) out.reactionLevel = p.reactionLevel;
  if (REACTION_SOURCES.includes(p.reactionSource)) out.reactionSource = p.reactionSource;
  if (typeof p.reactionLines === 'string') out.reactionLines = p.reactionLines.slice(0, 4000);
  if (['auto', 'c', 'f'].includes(p.weatherUnit)) out.weatherUnit = p.weatherUnit;
  if (p.avatar === '' || (typeof p.avatar === 'string' && listAvatars().some((a) => a.file === p.avatar))) out.avatar = p.avatar;
  Object.assign(out, sanitizeVoiceSettings(p));
  return out;
}

// ------------------------------------------------------------------ window

// The biggest size that still fits the screen with at least a small chat open under (or over) her.
function maxScaleFor(display) {
  return Math.max(0.5, (display.workArea.height - BASE.minChatH - 16) / BASE.stageH);
}
function currentDisplay() {
  return win && !win.isDestroyed() ? screen.getDisplayMatching(win.getBounds()) : screen.getPrimaryDisplay();
}
function scaleFactor(display = currentDisplay()) {
  return Math.min(Number(settings.modelScale) || 1, maxScaleFor(display));
}
function sizeFor(isExpanded, display = currentDisplay()) {
  const k = scaleFactor(display);
  const stageW = Math.round(BASE.stageW * k);
  const stageH = Math.round(BASE.stageH * k);
  if (!isExpanded) return { width: stageW, height: stageH };
  const room = display.workArea.height - 16;               // never taller than the screen
  return { width: Math.max(stageW, BASE.expandedMinW), height: Math.min(stageH + BASE.chatH, room) };
}

// Windows can resize a window by itself while it crosses between screens with different scaling,
// so set the bounds again if the size did not come out as asked.
function setWindowBounds(b) {
  win.setBounds(b);
  const got = win.getBounds();
  if (got.width !== b.width || got.height !== b.height) win.setBounds(b);
  placeSettingsWindow();
}

// Resize the window for the current size setting and chat state, keeping its bottom-right corner in place
// and the whole window on the screen it is on.
let corner = null;         // her window's bottom-right corner, as last asked for
function applyWindowSize() {
  if (!win || win.isDestroyed()) return;
  const size = sizeFor(expanded);
  const b = win.getBounds();
  if (dragOffset) {          // in your hand: keep her under the cursor, whatever the edges say
    if (!expanded) size.height += bubbleHeight;
    winSize = size;
    dragTo();
    return;
  }
  const at = steadyCorner(b, corner);
  const wa = screen.getDisplayMatching(b).workArea;
  // As much of the bubble's room as there is above her; the page lets it overlap her for the rest.
  if (!expanded) size.height += Math.max(0, Math.min(bubbleHeight, at.y - size.height - wa.y));
  let x = at.x - size.width;
  let y = at.y - size.height;
  x = Math.min(Math.max(x, wa.x), Math.max(wa.x, wa.x + wa.width - size.width));
  y = Math.min(Math.max(y, wa.y), Math.max(wa.y, wa.y + wa.height - size.height));
  setWindowBounds({ x, y, width: size.width, height: size.height });
  corner = { x: x + size.width, y: y + size.height };
  winSize = size;
}

// ------------------------------------------------------------------ monitors

const MARGIN = { x: 24, y: 12 };   // gap to the screen edge when she is placed on a monitor

// Left to right, so "Monitor 1, 2, 3" follows how they sit on your desk.
function sortedDisplays() {
  return screen.getAllDisplays().slice().sort((a, b) => a.bounds.x - b.bounds.x || a.bounds.y - b.bounds.y);
}

function displayLabel(d, i) {
  const main = screen.getPrimaryDisplay();
  let where = 'main';
  if (d.id !== main.id) {
    where = d.bounds.x + d.bounds.width <= main.bounds.x ? 'left of main'
      : d.bounds.x >= main.bounds.x + main.bounds.width ? 'right of main'
      : d.bounds.y < main.bounds.y ? 'above main' : 'below main';
  }
  return `Monitor ${i + 1} (${d.size.width}x${d.size.height}, ${where})`;
}

// Where she stood last time, as the bottom-right corner of her window.
function rememberPosition() {
  if (!win || win.isDestroyed()) return;
  settings.windowAnchor = { ...steadyCorner(win.getBounds(), corner) };
  saveSettings();
}

// Stand on the bottom-right of a chosen monitor.
function moveToDisplay(d) {
  if (!win || win.isDestroyed()) return;
  const size = sizeFor(expanded, d);
  const wa = d.workArea;
  setWindowBounds({
    x: Math.max(wa.x, wa.x + wa.width - size.width - MARGIN.x),
    y: Math.max(wa.y, wa.y + wa.height - size.height - MARGIN.y),
    width: size.width,
    height: size.height
  });
  winSize = size;
  if (bubbleHeight) applyWindowSize();
  rememberPosition();
  pushSettings();
}

function nextDisplay() {
  if (!win || win.isDestroyed()) return;
  const all = sortedDisplays();
  if (all.length < 2) return;
  const here = screen.getDisplayMatching(win.getBounds());
  const i = all.findIndex((d) => d.id === here.id);
  moveToDisplay(all[(i + 1) % all.length]);
}

// After a move or a change in your monitors: fit the size to the screen she is on, keep her fully on it, remember where she is.
function settleWindow() {
  applyWindowSize();
  rememberPosition();
  pushSettings();
}

// The saved spot if it is still on a connected monitor (at least half of her), otherwise the main monitor's corner.
function startPosition(size) {
  const a = settings.windowAnchor;
  if (a && Number.isFinite(a.x) && Number.isFinite(a.y)) {
    const rect = { x: a.x - size.width, y: a.y - size.height, width: size.width, height: size.height };
    const wa = screen.getDisplayMatching(rect).workArea;
    const ix = Math.max(0, Math.min(rect.x + rect.width, wa.x + wa.width) - Math.max(rect.x, wa.x));
    const iy = Math.max(0, Math.min(rect.y + rect.height, wa.y + wa.height) - Math.max(rect.y, wa.y));
    if (ix * iy >= 0.5 * rect.width * rect.height) return { x: rect.x, y: rect.y };
  }
  const wa = screen.getPrimaryDisplay().workArea;
  return { x: wa.x + wa.width - size.width - MARGIN.x, y: wa.y + wa.height - size.height - MARGIN.y };
}

// Dragging uses the cursor's position on the whole desktop, so it behaves the same across monitors
// with different scaling and layouts.
let dragOffset = null;
function beginDrag() {
  if (!win || win.isDestroyed()) return;
  dragOffset = gripOf(screen.getCursorScreenPoint(), win.getBounds());
}
function dragTo() {
  if (!win || win.isDestroyed() || !dragOffset) return;
  setWindowBounds(dragBounds(screen.getCursorScreenPoint(), dragOffset, winSize));
}
function endDrag() {
  if (!dragOffset) return;
  dragOffset = null;
  settleWindow();      // let go between two monitors and she settles fully onto the one she is mostly on
}

function createWindow() {
  winSize = sizeFor(false);
  const pos = startPosition(winSize);
  win = new BrowserWindow({
    width: winSize.width,
    height: winSize.height,
    x: pos.x,
    y: pos.y,
    transparent: true,
    frame: false,
    resizable: false,
    hasShadow: false,
    alwaysOnTop: settings.alwaysOnTop,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.on('closed', () => { win = null; });
  win.webContents.on('did-finish-load', () => { bubbleHeight = 0; reactions().setPageBlocked(false); });   // a fresh page has no bubble
  applyWindowSize();     // fit the size to the monitor she starts on
  win.loadURL('app://local/renderer/index.html');
}

// ------------------------------------------------------------------ settings window

const SETTINGS_SIZE = { width: 820, height: 560 };
const SETTINGS_GAP = 4;    // the page draws its own shadow inside the window, so this is the visible gap plus that margin

// Beside her, on the side with room: left first (she usually stands at the right edge of the screen),
// staying on the side it opened on while it fits, and always fully on her screen.
function settingsBounds() {
  const b = win.getBounds();
  const wa = screen.getDisplayMatching(b).workArea;
  const width = Math.min(SETTINGS_SIZE.width, wa.width);
  const height = Math.min(SETTINGS_SIZE.height, wa.height);
  const leftX = b.x - SETTINGS_GAP - width;
  const rightX = b.x + b.width + SETTINGS_GAP;
  const fitsLeft = leftX >= wa.x;
  const fitsRight = rightX + width <= wa.x + wa.width;
  if (settingsSide === 'left' && !fitsLeft && fitsRight) settingsSide = 'right';
  else if (settingsSide === 'right' && !fitsRight && fitsLeft) settingsSide = 'left';
  else if (!fitsLeft && !fitsRight) settingsSide = (b.x - wa.x) >= (wa.x + wa.width - b.x - b.width) ? 'left' : 'right';
  let x = settingsSide === 'left' ? leftX : rightX;
  // Bottom edges line up with hers, so the panel sits at her height rather than floating above her.
  let y = b.y + b.height - height;
  x = Math.min(Math.max(x, wa.x), wa.x + wa.width - width);
  y = Math.min(Math.max(y, wa.y), wa.y + wa.height - height);
  return { x: Math.round(x), y: Math.round(y), width, height };
}

function placeSettingsWindow() {
  if (!settingsWin || settingsWin.isDestroyed() || !win || win.isDestroyed()) return;
  settingsWin.setBounds(settingsBounds());
}

// opts.focus 'token': straight to the update token box (her updater asks for a new token there).
function openSettingsWindow(opts) {
  if (!win || win.isDestroyed()) return;
  win.show();
  if (settingsWin && !settingsWin.isDestroyed()) {
    placeSettingsWindow();
    settingsWin.show();
    settingsWin.focus();
    if (opts) settingsWin.webContents.send('settings:focus', opts);
    return;
  }
  const b = win.getBounds();
  const wa = screen.getDisplayMatching(b).workArea;
  settingsSide = (b.x - wa.x) >= (wa.x + wa.width - b.x - b.width) ? 'left' : 'right';
  settingsWin = new BrowserWindow({
    ...settingsBounds(),
    parent: win,
    show: false,
    transparent: true,
    frame: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    hasShadow: false,
    skipTaskbar: true,
    alwaysOnTop: !!settings.alwaysOnTop,
    title: 'Project Makise Settings',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  settingsWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  settingsWin.webContents.on('will-navigate', (e) => e.preventDefault());
  settingsWin.once('ready-to-show', () => {
    if (!settingsWin || settingsWin.isDestroyed()) return;
    settingsWin.show();
    settingsWin.focus();
  });
  settingsWin.on('closed', () => { settingsWin = null; });
  // In the address, because a message could arrive before the page listens.
  settingsWin.loadURL('app://local/renderer/settings.html' + (opts ? '#' + opts.focus : ''));
}

function closeSettingsWindow() {
  if (settingsWin && !settingsWin.isDestroyed()) settingsWin.close();
}

// Her models live in a folder in your user data (not inside the program), so updating the program never
// touches them. The public build contains none; the private build (npm run release:private) also carries the
// project's models folder, used for anything this folder does not have.
const userModelsDir = () => path.join(app.getPath('userData'), 'models');

// Maps an app:// URL to a file inside the project, or inside the models folder in your user data
// ("usermodels"), or null if it is outside the allowed places.
function resolveAppPath(urlString) {
  try {
    const rel = decodeURIComponent(new URL(urlString).pathname).replace(/^\/+/, '');
    const first = rel.split('/')[0];
    if (first === 'voicedata') {   // the wake-word model, from wherever the voice files were installed
      const inner = rel.slice('voicedata'.length).replace(/^\/+/, '');
      if (!inner) return null;
      const base = path.join(voiceDirPath(), 'vosk');
      const full = path.resolve(base, inner);
      const inside = path.relative(base, full);
      return !inside || inside.startsWith('..') || path.isAbsolute(inside) ? null : full;
    }
    if (first === 'speechdata') {   // her natural voice, from wherever it was installed
      const inner = rel.slice('speechdata'.length).replace(/^\/+/, '');
      if (!inner) return null;
      const base = speechDirPath();
      const full = path.resolve(base, inner);
      const inside = path.relative(base, full);
      return !inside || inside.startsWith('..') || path.isAbsolute(inside) ? null : full;
    }
    if (first === 'usermodels') {
      const inner = rel.slice('usermodels'.length).replace(/^\/+/, '');
      if (!inner) return null;
      const base = userModelsDir();
      const full = path.resolve(base, inner);
      const inside = path.relative(base, full);
      return !inside || inside.startsWith('..') || path.isAbsolute(inside) ? null : full;
    }
    const full = path.resolve(__dirname, rel);
    const inside = path.relative(__dirname, full);
    if (!inside || inside.startsWith('..') || path.isAbsolute(inside)) return null;
    return SERVED_DIRS.includes(inside.split(path.sep)[0]) ? full : null;
  } catch {
    return null;
  }
}

// Lets the avatar's head follow the cursor anywhere on the desktop.
function startCursorTracking() {
  let last = '';
  const clamp = (v) => Math.max(-1, Math.min(1, v));
  cursorTimer = setInterval(() => {
    if (!win || win.isDestroyed() || !win.isVisible()) return;
    const p = screen.getCursorScreenPoint();
    const b = win.getBounds();
    const x = clamp((p.x - (b.x + b.width / 2)) / 700);
    const y = clamp((p.y - (b.y + b.height - 260)) / 450);
    const key = x.toFixed(3) + ',' + y.toFixed(3);
    if (key === last) return;                       // nothing moved, nothing to send
    last = key;
    win.webContents.send('cursor', { x, y });
  }, 50);
}

if (gotLock) {
  app.on('second-instance', () => {
    if (win) { win.show(); win.focus(); }
  });

  app.whenReady().then(() => {
    protocol.handle('app', (req) => {
      const full = resolveAppPath(req.url);
      if (!full) return new Response('Not found', { status: 404 });
      return net.fetch(pathToFileURL(full).toString()).then((r) => {
        // These two let her voice engine use several CPU threads. Everything her pages load comes from app://.
        const headers = new Headers(r.headers);
        headers.set('Cross-Origin-Opener-Policy', 'same-origin');
        headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
        return new Response(r.body, { status: r.status, headers });
      });
    });

    loadSettings();
    ensureModelsFolder();
    createWindow();
    if (app.isPackaged) app.setAppUserModelId('com.example.deskassistant');   // Windows notifications need it
    win.webContents.once('did-finish-load', () => setTimeout(startReminders, 1500));   // the page shows what is due
    setTimeout(() => startMenuApps().catch(() => {}), 5000);   // read her app list early, so the first "open app" is quick

    win.webContents.once('did-finish-load', () => setTimeout(startReactions, 8000));   // let her settle in first

    updater = createUpdater({
      app,
      fetch: (url, opts) => net.fetch(url, opts),
      dialog,
      shell,
      // An installed copy can replace itself; the portable build and `npm start` just point you at the download.
      canSelfUpdate: () => app.isPackaged && !process.env.PORTABLE_EXECUTABLE_FILE,
      getAutoUpdater: () => require('electron-updater').autoUpdater,
      getSettings: () => settings,
      getToken: getUpdateToken,
      openSettings: () => openSettingsWindow({ focus: 'token' }),
      patchSettings: (patch) => { Object.assign(settings, patch); saveSettings(); },
      notify: (s) => { for (const w of [win, settingsWin]) if (w && !w.isDestroyed()) w.webContents.send('update:status', s); },
      log: (...a) => console.log('[update]', ...a)
    });
    updater.start();

    const ok = globalShortcut.register('CommandOrControl+Alt+Space', () => {
      if (!win) return;
      win.show();
      win.focus();
      win.webContents.send('ui:toggleChat');
    });
    if (!ok) console.warn('Ctrl+Alt+Space is already taken by another program, so the shortcut is off.');

    const okMonitor = globalShortcut.register('CommandOrControl+Alt+M', nextDisplay);
    if (!okMonitor) console.warn('Ctrl+Alt+M is already taken by another program, so the monitor shortcut is off.');

    updateTalkShortcut();

    // Monitors being plugged in, removed or rearranged: keep her on a screen.
    for (const ev of ['display-added', 'display-removed', 'display-metrics-changed']) screen.on(ev, settleWindow);

    startCursorTracking();
  });
}

// Push-to-talk (Ctrl+Alt+V): she listens for one request without needing her name. Only taken while voice
// input is on and installed, so the key stays free for other programs (Paste Special in Office) otherwise.
const TALK_KEY = 'CommandOrControl+Alt+V';
let talkKeyWarned = false;
function updateTalkShortcut() {
  const want = !!(settings.voiceInput && voiceParts().installer.status().state === 'ready');
  const has = globalShortcut.isRegistered(TALK_KEY);
  if (want && !has) {
    const ok = globalShortcut.register(TALK_KEY, () => { if (win) win.webContents.send('ui:pushToTalk'); });
    if (!ok && !talkKeyWarned) { talkKeyWarned = true; console.warn('Ctrl+Alt+V is already taken by another program, so the push-to-talk shortcut is off.'); }
  } else if (!want && has) {
    globalShortcut.unregister(TALK_KEY);
  }
}

app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  if (voice) { voice.engine.stop(); voice.installer.cancel(); }
  if (speechInstaller) speechInstaller.cancel();
  if (cursorTimer) clearInterval(cursorTimer);
  if (updater) updater.stop();
  if (memoryStore) memoryStore.endSession();
  if (reminderStore) reminderStore.stop();
  stopReactions();
});

// ------------------------------------------------------------------ settings and model IPC

// ------------------------------------------------------------------ memory IPC (Settings > Memory)

ipcMain.handle('memory:list', () => {
  const facts = memory().facts();
  return { facts, skipped: factsWithinBudget(facts).skipped, sessions: memory().listSessions() };
});
ipcMain.handle('memory:saveFact', (_e, f) => {
  const text = String((f && f.text) || '').trim().slice(0, 300);
  if (!text) return { error: 'A fact cannot be empty.' };
  return memory().saveFact({ id: f && typeof f.id === 'string' ? f.id : undefined, text });
});
ipcMain.handle('memory:deleteFact', (_e, id) => { memory().deleteFact(String(id)); reactions().forget(); return true; });
ipcMain.handle('memory:session', (_e, file) => memory().readSession(String(file)));
ipcMain.handle('memory:deleteSession', (_e, file) => {
  try { memory().deleteSession(String(file)); return true; } catch { return false; }
});
ipcMain.handle('memory:clear', async (e) => {
  const owner = BrowserWindow.fromWebContents(e.sender) || win;
  const r = await dialog.showMessageBox(owner, {
    type: 'warning', buttons: ['Cancel', 'Clear all'], defaultId: 0, cancelId: 0,
    message: 'Clear all of her memory?',
    detail: 'This deletes every saved fact and every past conversation. It cannot be undone.'
  });
  if (r.response !== 1) return false;
  memory().clearAll();
  reactions().forget();
  // The current chat goes too: it still holds what was just forgotten, and clearing it stops a reply
  // that is still on its way from saving anything (chat:send checks chatEpoch before it saves).
  clearHistory();
  if (win) win.webContents.send('ui:cleared');
  return true;
});
ipcMain.on('memory:open', () => {
  fs.mkdirSync(memory().dir, { recursive: true });
  shell.openPath(memory().dir);
});

ipcMain.handle('settings:get', () => publicSettings());

ipcMain.handle('settings:save', async (_e, patch) => {
  const { providerConfig } = patch || {};
  const modes = patch && Array.isArray(patch.modes) ? splitModes(patch.modes) : {};
  if (modes.error) return { error: modes.error };
  const avatarBefore = (currentAvatar() || {}).file;
  const factsBefore = settings.reactionFacts;
  withLevel(() => {
    settings = { ...settings, ...sanitizeSettings(patch || {}) };
  });
  if (factsBefore !== false && settings.reactionFacts === false) reactions().forget();
  if (!settings.voiceInput && voice) voice.engine.stop();   // voice input off: free the speech engine at once
  updateTalkShortcut();
  if (patch && typeof patch.updateRepo === 'string') {
    const raw = patch.updateRepo.trim();
    const repo = raw ? parseRepo(raw) : null;
    if (raw && !repo) return { error: 'Enter the update repository as owner/name, for example yourname/desk-assistant.' };
    settings.updateRepo = repo ? repo.slug : DEFAULT_UPDATE_REPO;   // clearing the box restores the default
  }
  if (patch && typeof patch.weatherCity === 'string' && patch.weatherCity.trim() !== settings.weatherCity) {
    const city = patch.weatherCity.trim().slice(0, 100);
    if (!city) { settings.weatherCity = ''; settings.weatherPlace = null; }
    else {
      let place;
      try { place = await weather().geocode(city); } catch (err) { return { error: err.message + ' Check the connection and save again.' }; }
      if (!place) return { error: `Open-Meteo knows no place called "${city}". Try another spelling, or add the country.` };
      settings.weatherPlace = place;
      settings.weatherCity = place.name + (place.country ? ', ' + place.country : '');
    }
  }
  if (patch && patch.clearUpdateToken === true) settings.updateTokenEnc = '';
  if (patch && typeof patch.updateToken === 'string' && patch.updateToken.trim()) {
    const token = patch.updateToken.trim();
    if (!/^[A-Za-z0-9_]{20,255}$/.test(token)) return { error: 'That does not look like a GitHub token. Paste the whole token, starting with github_pat_.' };
    if (!(await safeStorage.isAsyncEncryptionAvailable())) return { error: 'Secure storage is not available on this system.' };
    settings.updateTokenEnc = (await safeStorage.encryptStringAsync(token)).toString('base64');
    // A token on the public build means "update from my private build": its repository is the default one plus
    // -private (see npm run release:private). Without a token nothing changes, so other copies keep the public one.
    if (settings.updateRepo === DEFAULT_UPDATE_REPO && !/-private$/i.test(DEFAULT_UPDATE_REPO)) {
      const priv = parseRepo(DEFAULT_UPDATE_REPO + '-private');
      if (priv) settings.updateRepo = priv.slug;
    }
  }
  if (providerConfig && settings.providers[providerConfig.id]) {
    const p = settings.providers[providerConfig.id];
    if (typeof providerConfig.model === 'string') p.model = providerConfig.model.trim();
    if (typeof providerConfig.baseUrl === 'string') p.baseUrl = providerConfig.baseUrl.trim();
    if (providerConfig.id === 'aws' && typeof providerConfig.region === 'string') {
      const region = providerConfig.region.trim().toLowerCase();
      if (!validRegion(region)) return { error: 'Enter an AWS region such as us-east-1 or eu-central-1.' };
      p.region = region;
    }
    if (typeof providerConfig.apiKey === 'string' && providerConfig.apiKey.trim()) {
      if (!(await safeStorage.isAsyncEncryptionAvailable())) return { error: 'Secure storage is not available on this system.' };
      p.keyEnc = (await safeStorage.encryptStringAsync(providerConfig.apiKey.trim())).toString('base64');
    }
  }
  // Her modes last: a save that was refused above must not change or delete what the user wrote.
  withLevel(() => {
    Object.assign(settings, modes);
    settings.mode = activeMode(settings).id;      // the mode in use may just have been deleted
  });
  saveSettings();
  if (settingsWin && !settingsWin.isDestroyed()) settingsWin.setAlwaysOnTop(!!settings.alwaysOnTop);
  if (win) {
    win.setAlwaysOnTop(!!settings.alwaysOnTop);
    applyWindowSize();
    if (settings.clickThrough === false) win.setIgnoreMouseEvents(false);
  }
  if (updater) updater.start();     // pick up a changed repository or the automatic-check setting
  pushSettings();
  // A different model was picked: start her page afresh with it. Done from here because her window refuses
  // navigation it did not start itself. The conversation lives here, so it is kept.
  if (win && !win.isDestroyed() && (currentAvatar() || {}).file !== avatarBefore) { modelHumanoid = null; win.webContents.reload(); }
  return publicSettings();
});

// ------------------------------------------------------------------ voice input
// Speech-to-text runs on this PC: whisper-server (voice/engine.js) from files downloaded on request
// (voice/installer.js) into a "Makise Voice" folder inside the folder the user picked. The page owns the
// microphone and the wake-word listener; it sends finished recordings here to be turned into text.

const VOICE_FOLDER = 'Makise Voice';
let voice = null;   // { installer, engine }, made on first use

const voiceBaseDir = () => settings.voiceDir || path.join(app.getPath('userData'), 'voice');
function voiceDirPath() { return path.join(voiceBaseDir(), VOICE_FOLDER); }
const voiceSizes = () => Object.fromEntries(Object.entries(voiceCatalog).map(([k, items]) => [k, items.reduce((n, i) => n + i.size, 0)]));
let gpuCheck = null;
const gpuAvailable = () => (gpuCheck = gpuCheck || hasNvidiaGpu());

// After an install: can the engine really start, and on the GPU really use the graphics card?
async function voiceSelfTest({ engine, serverExe, modelPath, signal }) {
  const test = createWhisperEngine({ getPaths: () => ({ serverExe, modelPath, engine }), startTimeoutMs: 120000 });
  // Cancel, or quitting the app, stops the test server too (a large GPU model can take a while to load).
  if (signal) signal.addEventListener('abort', () => test.stop(), { once: true });
  try {
    if (signal && signal.aborted) throw new Error('cancelled');
    await test.transcribe(silentWav(1000));
    const log = test.log();
    if (engine === 'gpu' && (!/CUDA0/.test(log) || /no kernel image|CUDA error/i.test(log))) {
      throw new Error('Your graphics card could not run the speech engine.');
    }
  } catch (err) {
    throw new Error(engine === 'gpu'
      ? 'The NVIDIA speech engine did not work on this PC (' + err.message.replace(/\.$/, '') + '). Use the CPU version instead.'
      : 'The speech engine did not work on this PC (' + err.message.replace(/\.$/, '') + ').');
  } finally {
    test.stop();
  }
}

function voiceParts() {
  if (!voice) {
    const installer = createVoiceInstaller({ dir: voiceDirPath(), fetch: (url, opts) => net.fetch(url, opts), catalog: voiceCatalog, runSelfTest: voiceSelfTest });
    const engine = createWhisperEngine({
      getPaths: () => { const s = installer.status(); return s.state === 'ready' ? s : null; }
    });
    voice = { installer, engine };
  }
  return voice;
}

async function voiceStatus() {
  return { ...voiceParts().installer.status(), gpuAvailable: await gpuAvailable(), sizes: voiceSizes() };
}
async function pushVoiceStatus() {
  updateTalkShortcut();
  const s = await voiceStatus();
  for (const w of [win, settingsWin]) if (w && !w.isDestroyed()) w.webContents.send('voice:status', s);
}
const sendVoiceProgress = (p) => { for (const w of [win, settingsWin]) if (w && !w.isDestroyed()) w.webContents.send('voice:progress', p); };

ipcMain.handle('voice:status', () => voiceStatus());

ipcMain.handle('voice:install', async (_e, engine) => {
  if (engine !== 'gpu' && engine !== 'cpu') return { error: 'Unknown speech engine.' };
  const { installer, engine: eng } = voiceParts();
  await eng.stop();
  const run = installer.install(engine, sendVoiceProgress);
  pushVoiceStatus();
  try {
    await run;
    settings.voiceEngine = engine;
    saveSettings();
    pushSettings();
    return { ok: true };
  } catch (err) {
    return { error: err.message };
  } finally {
    pushVoiceStatus();
  }
});

ipcMain.on('voice:cancel', () => { if (voice) voice.installer.cancel(); });

ipcMain.handle('voice:remove', async () => {
  const { installer, engine } = voiceParts();
  await engine.stop();             // its files must be free before they can be deleted
  settings.voiceInput = false;     // the page stops listening when it sees this
  saveSettings();
  pushSettings();
  try {
    await installer.remove();
    return { ok: true };
  } catch (err) {
    return { error: 'Could not delete the voice files: ' + err.message };
  } finally {
    pushVoiceStatus();
  }
});

// Pick the folder the voice files live in. If they are already there, they move with it.
ipcMain.handle('voice:chooseDir', async () => {
  const { installer, engine } = voiceParts();
  const r = await dialog.showOpenDialog(settingsWin && !settingsWin.isDestroyed() ? settingsWin : win, {
    title: 'Where should her voice files go?',
    defaultPath: voiceBaseDir(),
    properties: ['openDirectory', 'createDirectory']
  });
  if (r.canceled || !r.filePaths[0]) return {};
  const base = r.filePaths[0];
  // Picking the "Makise Voice" folder itself means its parent.
  const chosen = path.basename(base) === VOICE_FOLDER ? path.dirname(base) : base;
  await engine.stop();             // its files must be free before they can be moved
  try {
    await installer.move(path.join(chosen, VOICE_FOLDER), sendVoiceProgress);
  } catch (err) {
    pushVoiceStatus();
    return { error: 'Could not move the voice files there: ' + err.message };
  }
  settings.voiceDir = chosen;
  saveSettings();
  pushSettings();
  pushVoiceStatus();
  return { dir: path.join(chosen, VOICE_FOLDER) };
});

// ------------------------------------------------------------------ her natural voice
// Kokoro, downloaded on request into a "Makise Speech" folder of its own (so removing it never touches voice
// input). Only the files are handled here: her page runs the engine (renderer/speech) and reads them over
// app://local/speechdata/.

let speechInstaller = null;   // made on first use
let speechProblem = '';       // why the engine last failed in her page, shown in Settings

const speechBaseDir = () => settings.speechDir || path.join(app.getPath('userData'), 'speech');
function speechDirPath() { return path.join(speechBaseDir(), SPEECH_KIND.folder); }
const speechSizes = () => Object.fromEntries(Object.entries(speechCatalog).map(([k, items]) => [k, items.reduce((n, i) => n + i.size, 0)]));

// The downloads were already checked; this makes sure the model really is on disk. Whether the engine runs is
// found out by her page, which falls back to the Windows voice if it does not.
async function speechSelfTest({ engine, modelPath }) {
  const { size } = await fs.promises.stat(modelPath);
  if (size !== speechCatalog[engine][0].size) throw new Error('The voice model on disk is incomplete. Try again.');
}

function speechFiles() {
  if (!speechInstaller) {
    speechInstaller = createVoiceInstaller({
      dir: speechDirPath(), fetch: (url, opts) => net.fetch(url, opts), catalog: speechCatalog,
      runSelfTest: speechSelfTest, kind: SPEECH_KIND
    });
  }
  return speechInstaller;
}

function speechStatus() {
  const { modelPath, voices = [], ...s } = speechFiles().status();
  return { ...s, voices: voices.map((id) => ({ id, label: voiceLabel(id) })), sizes: speechSizes(), engineProblem: speechProblem };
}
const toPages = (channel, data) => { for (const w of [win, settingsWin]) if (w && !w.isDestroyed()) w.webContents.send(channel, data); };
const pushSpeechStatus = () => toPages('speech:status', speechStatus());
const sendSpeechProgress = (p) => toPages('speech:progress', p);

// Her page lets go of the engine before its files change. Waits for its answer, but never long.
function releaseSpeech() {
  if (!win || win.isDestroyed()) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => { clearTimeout(timer); ipcMain.removeListener('speech:released', done); resolve(); };
    const timer = setTimeout(done, 2000);
    ipcMain.once('speech:released', done);
    win.webContents.send('speech:release');
  });
}

ipcMain.handle('speech:status', () => speechStatus());

ipcMain.handle('speech:install', async (_e, engine) => {
  if (engine !== 'gpu' && engine !== 'cpu') return { error: 'Unknown speech engine.' };
  const installer = speechFiles();
  const run = installer.install(engine, sendSpeechProgress);
  pushSpeechStatus();
  try {
    await run;
    await releaseSpeech();         // an engine that was already running still has the old model
    speechProblem = '';
    Object.assign(settings, { speechEngine: engine }, voiceAfterInstall(settings));
    saveSettings();
    pushSettings();
    return { ok: true };
  } catch (err) {
    return { error: err.message };
  } finally {
    pushSpeechStatus();
  }
});

ipcMain.on('speech:cancel', () => { if (speechInstaller) speechInstaller.cancel(); });

ipcMain.handle('speech:remove', async () => {
  const installer = speechFiles();
  await releaseSpeech();
  try {
    await installer.remove();
    speechProblem = '';
    Object.assign(settings, voiceAfterRemove(settings));
    saveSettings();
    pushSettings();
    return { ok: true };
  } catch (err) {
    return { error: 'Could not delete the voice files: ' + err.message };
  } finally {
    pushSpeechStatus();
  }
});

// Pick the folder the natural voice lives in. If it is already installed, it moves there.
ipcMain.handle('speech:chooseDir', async () => {
  const installer = speechFiles();
  const r = await dialog.showOpenDialog(settingsWin && !settingsWin.isDestroyed() ? settingsWin : win, {
    title: 'Where should her natural voice go?',
    defaultPath: speechBaseDir(),
    properties: ['openDirectory', 'createDirectory']
  });
  if (r.canceled || !r.filePaths[0]) return {};
  const base = r.filePaths[0];
  // Picking the "Makise Speech" folder itself means its parent.
  const chosen = path.basename(base) === SPEECH_KIND.folder ? path.dirname(base) : base;
  await releaseSpeech();
  try {
    await installer.move(path.join(chosen, SPEECH_KIND.folder), sendSpeechProgress);
  } catch (err) {
    pushSpeechStatus();
    return { error: 'Could not move the voice files there: ' + err.message };
  }
  settings.speechDir = chosen;
  saveSettings();
  pushSettings();
  pushSpeechStatus();
  return { dir: path.join(chosen, SPEECH_KIND.folder) };
});

// Her page reports whether the engine worked ('' = it did).
ipcMain.on('speech:problem', (_e, message) => {
  const next = typeof message === 'string' ? message.slice(0, 300) : '';
  if (next === speechProblem) return;
  speechProblem = next;
  pushSpeechStatus();
});

// She heard her name (or the shortcut): start loading the engine while the request is still being said.
ipcMain.on('voice:warm', () => {
  if (!settings.voiceInput) return;
  const { installer, engine } = voiceParts();
  if (installer.status().state === 'ready') engine.warm().catch(() => {});
});

ipcMain.handle('voice:transcribe', async (_e, wav) => {
  if (!settings.voiceInput) return { error: 'Voice input is off.' };
  const { installer, engine } = voiceParts();
  if (installer.status().state !== 'ready') return { error: 'Voice input is not installed. Install it in Settings > Voice.' };
  if (!(wav instanceof ArrayBuffer) && !ArrayBuffer.isView(wav)) return { error: 'No recording.' };
  try {
    return { text: await engine.transcribe(Buffer.from(wav instanceof ArrayBuffer ? wav : wav.buffer)) };
  } catch (err) {
    return { error: err.message };
  }
});

// A prop she can hold (the can she drinks from): the best .glb or .gltf, preferring a name like "can".
// The Divergence Meter has its own gesture, so it is never taken for the can.
const isMeterFile = (f) => /divergence|meter|nixie/i.test(f);
function pickPropFile(files) {
  const models = files.filter((f) => /\.(glb|gltf)$/i.test(f) && !isMeterFile(f));
  return models.find((f) => /can|soda|pepper/i.test(f)) || models[0] || null;
}
// The Divergence Meter she takes out and looks over: a .glb or .gltf in props named like "divergence_meter".
function pickMeterFile(files) {
  return files.find((f) => /\.(glb|gltf)$/i.test(f) && isMeterFile(f)) || null;
}

// Looks in your models folder first, then in the project's own models folder (handy when running from source).
function findInModels(sub, pick) {
  const roots = [
    { dir: userModelsDir(), url: 'app://local/usermodels/' },
    { dir: path.join(__dirname, 'models'), url: 'app://local/models/' }
  ];
  for (const root of roots) {
    try {
      const file = pick(fs.readdirSync(sub ? path.join(root.dir, sub) : root.dir));
      if (file) return root.url + (sub ? sub + '/' : '') + encodeURIComponent(file);
    } catch { /* that folder does not exist: try the next */ }
  }
  return null;
}

// Every model in the models folder is an avatar you can pick under Appearance. A .vrm is a full character that
// moves, gestures and plays clips; a plain .glb or .gltf is shown as a static model that floats.
const modelRoots = () => [
  { dir: userModelsDir(), url: 'app://local/usermodels/' },
  { dir: path.join(__dirname, 'models'), url: 'app://local/models/' }
];

// The name a VRM gives itself (its meta title), read from the start of the file only.
function vrmTitle(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const head = Buffer.alloc(20);
    fs.readSync(fd, head, 0, 20, 0);
    if (head.readUInt32LE(0) !== 0x46546c67) return '';               // not a binary glTF
    const len = head.readUInt32LE(12);
    if (len > 8 * 1024 * 1024) return '';
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, 20);
    const ext = JSON.parse(buf.toString('utf8')).extensions || {};
    const meta = (ext.VRMC_vrm && ext.VRMC_vrm.meta) || (ext.VRM && ext.VRM.meta) || {};
    return String(meta.name || meta.title || '').trim().slice(0, 60);
  } catch { return ''; } finally { if (fd !== undefined) fs.closeSync(fd); }
}

function listAvatars() {
  const found = new Map();
  for (const root of modelRoots()) {
    let files = [];
    try { files = fs.readdirSync(root.dir); } catch { continue; }
    for (const f of files.filter((x) => /\.(vrm|glb|gltf)$/i.test(x)).sort()) {
      if (found.has(f.toLowerCase())) continue;                         // your models folder wins over the program's
      const vrm = /\.vrm$/i.test(f);
      const stem = f.replace(/\.(vrm|glb|gltf)$/i, '');
      const name = (vrm && vrmTitle(path.join(root.dir, f)))
        || (/^\d+$/.test(stem) ? 'VRoid model ' + stem : stem.replace(/[_]+/g, ' ').trim());   // VRoid Hub files are named by number
      found.set(f.toLowerCase(), { file: f, name, kind: vrm ? 'vrm' : 'static', url: root.url + encodeURIComponent(f) });
    }
  }
  return [...found.values()];
}

// The chosen avatar, or the first .vrm (then the first .glb/.gltf) when none is chosen or it has gone.
function currentAvatar() {
  const all = listAvatars();
  return all.find((a) => a.file === settings.avatar) || all.find((a) => a.kind === 'vrm') || all[0] || null;
}
// Before the page reports what it loaded, judge by the file type.
const isHumanoid = () => (modelHumanoid !== null ? modelHumanoid : !!(currentAvatar() && currentAvatar().kind === 'vrm'));

ipcMain.handle('model:find', () => { modelHumanoid = null; const a = currentAvatar(); return a ? a.url : null; });
ipcMain.handle('avatars:list', () => ({ avatars: listAvatars().map(({ file, name, kind }) => ({ file, name, kind })), current: (currentAvatar() || {}).file || '' }));
ipcMain.on('model:loaded', (_e, info) => { modelHumanoid = !!(info && info.humanoid); });
ipcMain.handle('prop:find', () => findInModels('props', pickPropFile));
ipcMain.handle('meter:find', () => findInModels('props', pickMeterFile));

// Animation clips (.vrma, or Mixamo .fbx) for the model on screen, so a model only ever plays its own clips:
//  - "animations/<model file name>" (and its "idle" folder): clips for that one model only;
//  - "animations" (and "animations/idle"): clips shared by every VRM model.
// A static .glb/.gltf model has no skeleton to play them on, so it gets none (it only floats).
// Clips in "idle" also play now and then on their own. A clip in your models folder wins over one with the same name
// in the project's, and a model's own clip wins over a shared one.
function listClips() {
  const found = new Map();
  const avatar = currentAvatar();
  if (!avatar || !isHumanoid()) return [];
  const own = 'animations/' + avatar.file.replace(/\.(vrm|glb|gltf)$/i, '');
  const subs = /^idle$/i.test(own.slice(11)) ? ['animations', 'animations/idle'] : [own, own + '/idle', 'animations', 'animations/idle'];
  for (const sub of subs) {
    for (const root of modelRoots()) {
      let files = [];
      try { files = fs.readdirSync(path.join(root.dir, sub)); } catch { continue; }
      for (const f of files.filter((x) => /\.(vrma|fbx)$/i.test(x)).sort()) {
        const name = f.replace(/\.(vrma|fbx)$/i, '');
        if (found.has(name)) continue;
        found.set(name, { name, url: root.url + sub.split('/').map(encodeURIComponent).join('/') + '/' + encodeURIComponent(f), idle: sub.endsWith('/idle') });
      }
    }
  }
  return [...found.values()];
}
ipcMain.handle('clips:list', () => listClips());

// The "Play animation" submenu: each clip, a looping option, and the folder to put more in.
function clipMenu(send) {
  const clips = listClips();
  const openFolder = () => { ensureModelsFolder(); shell.openPath(path.join(userModelsDir(), 'animations')); };
  if (!clips.length) {
    return [{ label: 'No clips yet (.vrma or Mixamo .fbx files)', enabled: false }, { label: 'Open animations folder', click: openFolder }];
  }
  return [
    ...clips.map((c) => ({ label: c.name + (c.idle ? '  (idle)' : ''), click: send('ui:clip', { url: c.url }) })),
    { type: 'separator' },
    { label: 'Loop', submenu: clips.map((c) => ({ label: c.name, click: send('ui:clip', { url: c.url, loop: true }) })) },
    { label: 'Stop animation', click: send('ui:clip', null) },
    { label: 'Open animations folder', click: openFolder }
  ];
}

// Make sure her models folder exists, with a note about what goes in it.
function ensureModelsFolder() {
  try {
    const dir = userModelsDir();
    fs.mkdirSync(path.join(dir, 'props'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'animations', 'idle'), { recursive: true });
    const note = path.join(dir, 'PUT_YOUR_MODEL_HERE.txt');
    if (!fs.existsSync(note)) {
      fs.writeFileSync(note, [
        'Put her model in this folder: a .vrm (from VRoid), or a .glb / .gltf (with its .bin and textures folder).',
        'Pick which model she uses under Settings > Appearance. A .vrm moves and plays clips;',
        'a plain .glb / .gltf is shown as a static model that floats.',
        '',
        'Things she can hold (such as a can to drink from) go in the "props" folder.',
        '',
        'Animation clips (.vrma files, or Mixamo .fbx files) go in the "animations" folder: play them from her right-click menu.',
        'Clips in "animations\\idle" also play now and then on their own when idle animations are on.',
        'Clips in "animations\\<model file name>" play only on that model; the rest are shared by every .vrm model.',
        '',
        'This folder is not touched when Project Makise updates. The public build never contains it.',
        'Check your model\'s license before sharing anything: many models forbid redistribution.',
        ''
      ].join('\r\n'));
    }
  } catch (err) {
    console.warn('Could not create the models folder:', err.message);
  }
}

ipcMain.on('models:open', () => { ensureModelsFolder(); shell.openPath(userModelsDir()); });

// ------------------------------------------------------------------ updates

ipcMain.handle('update:check', async () => {
  if (!updater) return null;
  await updater.check({ manual: true, dialogs: false });
  return updater.status();
});
ipcMain.on('update:install', () => { if (updater) updater.install(); });

// ------------------------------------------------------------------ chat

function clearHistory() {
  history = [];
  chatEpoch++;
  reactions().clearOwnLines();
  for (const answer of [...cards.values()]) answer(false);   // a waiting card counts as Deny
  memory().endSession();
}

// Her memory (facts and past conversations), in the settings folder. Created on first use, after
// the settings folder has been set.
let memoryStore = null;
function memory() {
  if (!memoryStore) memoryStore = createMemoryStore(path.join(app.getPath('userData'), 'memory'));
  return memoryStore;
}

function todayLocal() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Her system prompt in two parts: what stays the same from message to message, and what changes when she
// learns a fact, a timer starts or ends, or the day turns. Keeping them apart lets services cache the first.
// mode: the one this reply is written in.
function systemText(cfg, mode) {
  const fixed = [], changing = [];
  try {
    fixed.push(toolsSection({ modes: settings.toolModes, city: settings.weatherCity }));
    changing.push(pendingSection({ modes: settings.toolModes, pending: reminders().list() }));
  } catch (err) {
    console.warn('[tools] left out of this message:', err.message);
  }
  try {
    const facts = factsSection({ facts: memory().facts(), today: todayLocal() });
    fixed.push(memoryInstructions({ auto: settings.memoryAuto !== false }));
    changing.unshift(facts);
  } catch (err) {
    console.warn('[memory] left out of this message:', err.message);
  }
  fixed.push(modeInstruction(allModes(settings), mode));
  const moods = settings.moods !== false;
  return {
    fixed: buildSystemText([settings.systemPrompt, mannerText(mode, { moods })].filter(Boolean).join('\n\n'), cfg, moods, fixed.filter(Boolean).join('\n\n')),
    changing: changing.filter(Boolean).join('\n\n')
  };
}

// The request itself, with its cache marks, is built in chat/claude.js.
// extra: what a [recall: ...] or a lookup found, for the second request only.
// images: a screenshot for a [look: screen], added to the last user message of this request only.
// once: { messages, timeout } for a request of its own, outside the conversation and without retries (reactions).
async function chatClaude(key, cfg, onDelta, system, extra = '', images = [], once = null) {
  const client = new Anthropic({ apiKey: key, ...(once ? { timeout: once.timeout, maxRetries: 0 } : {}) });
  const stream = client.messages.stream(claudeRequest({ model: cfg.model, system, history: once ? once.messages : history, extra, images }));
  stream.on('text', onDelta);
  const final = await stream.finalMessage();
  console.log('[chat] claude', usageLine(final.usage));
  const out = final.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  if (!out) throw new Error(`${cfg.label} sent an empty reply (${final.stop_reason}).`);
  return out;
}

// Where to send chat requests for a service. Amazon Bedrock builds its address from the region, and
// AWS documents two forms of it, so the second is tried if the first is not found.
function endpointsFor(id, cfg) {
  if (id === 'aws') {
    if (!validRegion(cfg.region)) throw new Error('Enter an AWS region such as us-east-1 in Settings.');
    const host = `https://bedrock-runtime.${cfg.region}.amazonaws.com`;
    return [host + '/openai/v1', host + '/v1'];
  }
  if (!cfg.baseUrl) throw new Error('Set a service address (base URL) in Settings.');
  return [cfg.baseUrl];
}

function errorHint(id, status) {
  if (status === 503) return ' Their servers are busy. Wait a minute and try again, or pick another model in Settings.';
  if (status === 429) return ' Too many requests, or you hit a usage limit. Wait a bit, or pick another model in Settings.';
  if (id === 'aws' && (status === 401 || status === 403)) {
    return ' Check that the Bedrock API key is correct and has not expired, and that it may use this model in this region.';
  }
  if (id === 'aws' && status === 404) {
    return ' Check the model ID (for example global.anthropic.claude-haiku-5-5) and that this region offers the model.';
  }
  return '';
}

// One chat request. net.fetch uses the same network stack as Chrome (system proxy, certificates, VPN settings).
// Busy or rate-limited responses (503, 429...) are retried a few times before giving up.
async function postChat(url, key, body, model, once = null) {
  const waits = once ? [] : [2000, 5000, 10000];
  let res;
  for (let attempt = 0; ; attempt++) {
    console.log('[chat] sending to', url, 'model', model, 'attempt', attempt + 1);
    res = await net.fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: 'Bearer ' + key } : {}) },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(once ? once.timeout : 60000)
    });
    console.log('[chat] response status', res.status);
    if (res.ok || ![429, 500, 502, 503, 504].includes(res.status) || attempt >= waits.length) return res;
    await res.text().catch(() => '');
    await new Promise((r) => setTimeout(r, waits[attempt]));
  }
}

// Gemini, Groq, Ollama, Amazon Bedrock and most other services speak the same "OpenAI-style" API.
async function chatOpenAIStyle(id, key, cfg, onDelta, system, extra = '', images = [], once = null) {
  const bases = endpointsFor(id, cfg);
  const talk = once ? once.messages : history;
  const msgs = talk.map((m, i) => i === talk.length - 1 && images.length
    ? { role: m.role, content: [{ type: 'text', text: m.content },
      ...images.map((im) => ({ type: 'image_url', image_url: { url: `data:${im.mediaType};base64,${im.data}` } }))] }
    : m);
  const body = {
    model: cfg.model,
    stream: true,
    messages: [{ role: 'system', content: [system.fixed, system.changing, extra].filter(Boolean).join('\n\n') }, ...msgs]
  };
  if (id === 'gemini') body.reasoning_effort = 'low'; // keep replies quick

  let res;
  for (const base of bases) {
    res = await postChat(base.replace(/\/+$/, '') + '/chat/completions', key, body, cfg.model, once);
    if (res.status !== 404) break;       // a 404 can just mean the other form of the address is the right one
  }

  if (!res.ok) {
    const t = await res.text().catch(() => '');
    let msg = t.slice(0, 300);
    try {
      const j = JSON.parse(t);
      const err = Array.isArray(j) ? j[0] && j[0].error : j.error;
      if (err && err.message) msg = err.message;
      else if (j && j.message) msg = j.message;
    } catch { /* keep the raw text */ }
    throw Object.assign(new Error(`${cfg.label} error ${res.status}: ${msg}${errorHint(id, res.status)}`), { status: res.status });
  }

  // Server-sent events: one "data: {...}" line per chunk.
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '', out = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') continue;
      try {
        const piece = JSON.parse(data).choices?.[0]?.delta?.content;
        if (piece) { out += piece; onDelta(piece); }
      } catch { /* ignore partial lines */ }
    }
  }
  if (!out) throw new Error(`${cfg.label} sent an empty reply.`);
  return out;
}

ipcMain.handle('chat:send', async (e, text) => {
  const epoch = chatEpoch;
  let pushed = false;
  let ownLines = [];      // what she said on her own since the last message
  let switched = null;    // the name of the mode this message switched her to
  const switchTo = (id) => { if (id && useMode(id)) switched = activeMode(settings).name; };
  reactions().chatted();
  try {
    const text0 = String(text);
    switchTo(matchModeCommand(text0, allModes(settings)));    // before anything else: it needs no AI
    const mode = activeMode(settings), active = effective(settings);   // for this whole reply, whatever is switched meanwhile
    const id = settings.provider;
    const cfg = settings.providers[id];
    const key = await getApiKey(id);
    if (id !== 'ollama' && !key) return { error: `No API key for ${cfg.label} yet. Right-click me, open Settings and paste one.`, switched };
    if (!cfg.model) return { error: `Enter a model name for ${cfg.label} in Settings.`, switched };
    // A hidden time stamp, so she always knows the time; not shown, not saved in her past conversations.
    ownLines = reactions().takeOwnLines();
    history.push({ role: 'user', content: ownLinesNote(ownLines) + timeStamp(new Date()) + ' ' + text0 });
    pushed = true;
    // One request; memory and tool tags never reach the page. In the second request (lookups: false) a
    // repeated recall or lookup tag is just removed.
    const ask = async (system, extra, images = [], lookups = true) => {
      const strip = createHiddenTagStripper({ lookups });
      const send = (t) => { if (t && epoch === chatEpoch) e.sender.send('chat:delta', t); };
      const onDelta = (t) => send(strip.push(t));
      const raw = id === 'claude'
        ? await chatClaude(key, cfg, onDelta, system, extra, images)
        : await chatOpenAIStyle(id, key, cfg, onDelta, system, extra, images);
      const mem = parseMemoryTags(raw);
      const tools = parseToolTags(mem.text);
      const recall = lookups ? mem.recall : null;
      const found = lookups ? tools.lookups : [];
      if (!recall && !found.length) send(strip.end());
      if (tools.dropped) console.log('[tools] more than 3 actions in one reply,', tools.dropped, 'dropped');
      return { text: tools.text, ops: mem.ops, recall, lookups: found, actions: tools.actions, mode: tools.mode };
    };
    let reply = await ask(systemText(cfg, mode));
    let asked = reply.mode;                       // a mode she switches to, from before she looked anything up
    const ops = allowedOps(reply.ops, text0);
    let forced = false;
    if (reply.recall || reply.lookups.length) {   // she asked to look something up: get it, then ask again once
      const extras = [];
      let images = [];
      if (reply.recall) {
        const hits = searchSessions(memory().allSessions(), reply.recall);
        console.log('[memory] recall', JSON.stringify(reply.recall), '->', hits.length, 'hits');
        extras.push(recallSection(hits));
      }
      if (reply.lookups.length) {
        console.log('[tools] lookups', JSON.stringify(reply.lookups));
        const r = await toolRunner().runLookups(reply.lookups);
        forced = r.forced;           // she has read the clipboard or the screen: every action now asks
        images = r.images;
        const s = lookupSection(r.texts);
        if (s) extras.push(s);
      }
      try {
        reply = await ask(systemText(cfg, mode), extras.join('\n\n'), images, false);
      } catch (err) {
        if (images.length && couldBeImageRefusal(err)) {
          console.warn('[tools] request with a screenshot failed:', err.message);
          throw new Error("This model can't see images. Pick one that can in Settings.");
        }
        throw err;
      }
      ops.push(...allowedOps(reply.ops, text0));
      // Not after reading the screen or the clipboard: text found there must not decide how she acts.
      if (reply.mode && !forced) asked = reply.mode;
    }
    const answer = reply.text;
    let noted = [];
    if (epoch === chatEpoch) {           // skip if the conversation was cleared while we waited
      // A reply of nothing but hidden tags: services refuse an empty message in the conversation.
      history.push({ role: 'assistant', content: answer.trim() ? answer : '...' });
      history = trimmedHistory(history);
      try {
        noted = memory().applyOps(ops);
        if (ops.some((op) => op.type === 'forget')) reactions().forget();
        if (settings.memoryKeepSessions !== false) memory().appendExchange(text0, stripMoodTags(answer));
      } catch (err) {
        console.warn('[memory] could not save:', err.message);
      }
    }
    // She switches her mode from the next reply on.
    if (epoch === chatEpoch && asked) {
      const next = findMode(asked, allModes(settings));
      if (next !== settings.mode) switchTo(next);
    }
    // Actions run after the reply, and only ever from a reply to a message the user sent (this handler).
    let tools = [];
    if (epoch === chatEpoch && reply.actions.length) {
      tools = await toolRunner().runActions(reply.actions, { forced });
      pushToolsChanged();
    }
    return { text: answer, noted, tools, active, switched };
  } catch (err) {
    console.error('[chat error]', err);
    if (pushed && epoch === chatEpoch) { history.pop(); reactions().giveBack(ownLines); }
    if (err && err.name === 'TimeoutError') {
      return { error: 'No answer from the service after 60 seconds. This usually means the connection is blocked (VPN, firewall or antivirus), or the model is overloaded.', switched };
    }
    return { error: err && err.message ? err.message : String(err), switched };
  }
});

// ------------------------------------------------------------------ tools (tools/*.js)

// A failed request that carried a screenshot: most likely the model cannot take images.
function couldBeImageRefusal(err) {
  return [400, 415, 422].includes(err && err.status) || /\berror (400|415|422)\b|image|vision|multimodal/i.test(String(err && err.message));
}

let reminderStore = null;
function reminders() {
  if (!reminderStore) {
    reminderStore = createReminders({
      file: path.join(app.getPath('userData'), 'reminders.json'),
      onDue: (item, { late }) => {
        const line = dueLine(item, { late });
        console.log('[tools] due:', item.id, line);
        if (win && !win.isDestroyed()) win.webContents.send('tools:due', { text: line, late });
        try {
          if (Notification.isSupported()) {
            const n = new Notification({ title: item.kind === 'timer' ? 'Timer' : 'Reminder', body: line });
            n.on('click', () => { if (win && !win.isDestroyed()) { win.show(); win.focus(); win.webContents.send('tools:showChat'); } });
            n.show();
          }
        } catch (err) { console.warn('[tools] notification:', err.message); }
        pushToolsChanged();
      }
    });
    reminderStore.load();
  }
  return reminderStore;
}
function startReminders() { reminders().start(); }

function pushToolsChanged() {
  if (settingsWin && !settingsWin.isDestroyed()) settingsWin.webContents.send('tools:changed', { pending: reminders().list() });
}

let weatherApi = null;
const weather = () => (weatherApi = weatherApi || createWeather({ fetch: (url) => net.fetch(url, { signal: AbortSignal.timeout(15000) }) }));

// Start menu apps: the Start menu's own list (Get-StartApps, which includes Store apps such as Notepad),
// or the Start menu shortcut folders if PowerShell cannot be run. Read again at most every 5 minutes.
let appCache = { at: 0, list: null, loading: null };
function readStartMenu() {
  return new Promise((resolve) => {
    require('child_process').execFile('powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', '[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-StartApps | ConvertTo-Json -Compress'],
      { timeout: 20000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 },
      (err, out) => {
        const list = err ? [] : parseStartApps(out);
        if (list.length) { resolve(list); return; }
        console.warn('[tools] Get-StartApps gave nothing, using the Start menu folders', err ? err.message : '');
        const dirs = [process.env.ProgramData, process.env.APPDATA].filter(Boolean)
          .map((d) => path.join(d, 'Microsoft', 'Windows', 'Start Menu', 'Programs'));
        resolve(listStartMenuApps(dirs));
      });
  });
}
async function startMenuApps() {
  if (appCache.list && Date.now() - appCache.at < 300000) return appCache.list;
  if (!appCache.loading) {
    appCache.loading = readStartMenu().then((list) => { appCache = { at: Date.now(), list, loading: null }; return list; });
  }
  return appCache.loading;
}
// An app from that list: a Start menu entry by its AppID (never a command line), or a shortcut file.
function openApp(app) {
  if (app.path) return shell.openPath(app.path);
  return new Promise((resolve) => {
    require('child_process').execFile('explorer.exe', ['shell:AppsFolder\\' + app.appId], { windowsHide: true }, () => resolve(''));
  });
}

// The Allow/Deny card: shown in her chat; no answer within 60 seconds counts as Deny.
const CARD_MS = 60000;
let cardSeq = 0;
const cards = new Map();   // id -> answer(allow)
function confirmCard(card) {
  return new Promise((resolve) => {
    if (!win || win.isDestroyed()) { resolve(false); return; }
    const id = ++cardSeq;
    const timer = setTimeout(() => {
      cards.delete(id);
      if (win && !win.isDestroyed()) win.webContents.send('tools:expired', id);
      resolve(false);
    }, CARD_MS);
    cards.set(id, (allow) => {
      clearTimeout(timer);
      cards.delete(id);
      if (win && !win.isDestroyed()) win.webContents.send('tools:closed', { id, allow: !!allow });
      resolve(!!allow);
    });
    win.webContents.send('tools:confirm', { id, ...card });
  });
}
ipcMain.on('tools:answer', (e, id, allow) => {
  if (!win || e.sender !== win.webContents) return;     // only her own chat answers a card
  const answer = cards.get(Number(id));
  if (answer) answer(allow === true);
});

let runner = null;
function toolRunner() {
  if (!runner) {
    runner = createRunner({
      modes: () => settings.toolModes,
      service: () => settings.providers[settings.provider].label,
      confirm: confirmCard,
      react: (tool) => { if (win && !win.isDestroyed()) win.webContents.send('tools:react', tool); },
      reminders: reminders(),
      openUrl: (url) => shell.openExternal(url),
      openPath: (p) => shell.openPath(p),
      openApp,
      apps: startMenuApps,
      fileOptions: () => ({ folders: { home: app.getPath('home'), documents: app.getPath('documents'), desktop: app.getPath('desktop'), downloads: app.getPath('downloads') } }),
      clipboard,
      capture: () => captureScreen({ desktopCapturer, screen, windows: [win, settingsWin] }),
      weatherCity: () => settings.weatherCity,
      weather: async (city, { named }) => {
        let place = named ? await weather().geocode(city) : settings.weatherPlace || await weather().geocode(city);
        if (!place) return `No place called "${city}" was found.`;
        return weather().report({ place, unit: unitFor(settings.weatherUnit, app.getLocale()) });
      }
    });
  }
  return runner;
}

ipcMain.handle('tools:list', () => ({ pending: reminders().list() }));
ipcMain.handle('tools:cancel', (_e, id) => { const ok = reminders().cancel(String(id)); pushToolsChanged(); return ok; });

// ------------------------------------------------------------------ acting on her own (reactions/*.js)

// One line from the AI for something she says on her own: its own request, apart from the conversation.
const REACTION_TIMEOUT = 15000;
async function askReaction({ system, user }) {
  const id = settings.reactionSource === 'chat' ? settings.provider : 'gemini';
  const cfg = settings.providers[id];
  const key = await getApiKey(id);
  if (id !== 'ollama' && !key) throw new Error(`No API key for ${cfg.label} yet.`);
  if (!cfg.model) throw new Error(`No model name for ${cfg.label} yet.`);
  const once = { messages: [{ role: 'user', content: user }], timeout: REACTION_TIMEOUT };
  return id === 'claude'
    ? chatClaude(key, cfg, () => {}, system, '', [], once)
    : chatOpenAIStyle(id, key, cfg, () => {}, system, '', [], once);
}

// The page says whether it could show the line; no answer counts as no.
const waitingLines = new Map();   // id -> resolve
function showReaction(line) {
  if (!win || win.isDestroyed() || !win.isVisible() || win.isMinimized()) return Promise.resolve(false);
  return new Promise((resolve) => {
    const timer = setTimeout(() => { waitingLines.delete(line.id); resolve(false); }, 3000);
    waitingLines.set(line.id, (ok) => { clearTimeout(timer); waitingLines.delete(line.id); resolve(ok); });
    win.webContents.send('reactions:line', line);
  });
}

let reactionsObj = null, reactionsTimer = null, pcLocked = false;
function reactions() {
  if (!reactionsObj) {
    const store = createStore(path.join(app.getPath('userData'), 'reactions.json'));
    const saved = store.load();
    reactionsObj = createReactions({
      engine: createEngine({ saved, level: effective(settings).level }),
      picker: createPicker({ recent: Array.isArray(saved.recent) ? saved.recent : [] }),
      busyCheck: createBusyCheck({ execFile: require('child_process').execFile, exePath: process.execPath }),
      ask: askReaction,
      getSettings: () => settings,
      getMode: () => {
        const mode = activeMode(settings);
        return { manner: mannerText(mode, { moods: settings.moods !== false }), set: mode.base };
      },
      getFacts: () => {
        const facts = memory().facts();
        return facts.length ? factsSection({ facts, today: todayLocal() }) : '';
      },
      getInput: () => ({ idle: powerMonitor.getSystemIdleTime(), locked: pcLocked }),
      show: showReaction,
      save: (data) => store.save(data)
    });
  }
  return reactionsObj;
}
function startReactions() {
  if (reactionsTimer) return;
  powerMonitor.on('lock-screen', () => { pcLocked = true; });
  powerMonitor.on('unlock-screen', () => { pcLocked = false; });
  reactionsTimer = setInterval(() => reactions().tick(), 2000);
}
function stopReactions() {
  if (!reactionsTimer) return;
  clearInterval(reactionsTimer);
  reactions().store();
}

ipcMain.handle('reactions:touch', (_e, kind, opening) => reactions().touch(kind === 'drag' ? 'drag' : 'click', opening));
ipcMain.on('reactions:blocked', (_e, blocked) => reactions().setPageBlocked(blocked));
ipcMain.on('reactions:shown', (_e, id, ok) => { const answer = waitingLines.get(id); if (answer) answer(ok === true); });
ipcMain.handle('reactions:sayNow', () => reactions().sayNow());
ipcMain.handle('reactions:status', () => reactions().status());

// ------------------------------------------------------------------ window IPC

ipcMain.on('window:setExpanded', (_e, open) => {
  expanded = !!open;
  applyWindowSize();
});

ipcMain.on('window:setBubble', (_e, height) => {
  const h = Math.min(400, Math.max(0, Math.round(Number(height)) || 0));
  if (h === bubbleHeight) return;
  bubbleHeight = h;
  if (!expanded) applyWindowSize();
});

// While the mouse is over empty space around her, clicks go to whatever is underneath the window.
// Mouse-move events are still forwarded so the page can tell when the cursor reaches her again.
ipcMain.on('window:setClickThrough', (_e, through) => {
  if (!win || win.isDestroyed()) return;
  if (through) win.setIgnoreMouseEvents(true, { forward: true });
  else win.setIgnoreMouseEvents(false);
});

ipcMain.on('settings:open', () => openSettingsWindow());
ipcMain.on('settings:close', closeSettingsWindow);
// "Test voice" in Settings: she says it herself, so her mouth moves, with the voice settings on screen.
ipcMain.on('voice:test', (_e, v) => {
  if (!win || win.isDestroyed() || !v || typeof v !== 'object') return;
  win.webContents.send('ui:testVoice', {
    voiceName: typeof v.voiceName === 'string' ? v.voiceName : '',
    voicePitch: Number(v.voicePitch) || 1.1,
    voiceRate: Number(v.voiceRate) || 1.05
  });
});

ipcMain.on('window:dragStart', beginDrag);
ipcMain.on('window:dragMove', dragTo);
ipcMain.on('window:dragEnd', endDrag);

ipcMain.on('menu:show', () => {
  if (!win) return;
  const send = (channel, arg) => () => { if (win) win.webContents.send(channel, arg); };
  const toggle = (key, after) => (item) => {
    settings[key] = item.checked;
    saveSettings();
    if (after) after(item.checked);
    pushSettings();
  };
  const gestures = [
    ['Hands on hips', 'hips'], ['Hands behind back', 'back'], ['Hands in front (fidget)', 'front'], ['Hand to chin (thinking)', 'chin'],
    ['Brush hair back', 'hair'], ['Swing arms', 'armswing'], ['Pace (hands behind back)', 'pace'], ['Drink a can', 'drink'],
    ['Look over the Divergence Meter', 'inspect'], ['Tap foot', 'tap'],
    ['Swing leg', 'legswing'], ['Stop gestures', 'reset']
  ];
  Menu.buildFromTemplate([
    { label: 'Chat', click: send('ui:toggleChat') },
    { label: 'Settings...', click: () => openSettingsWindow() },
    { type: 'separator' },
    { label: 'Voice replies', type: 'checkbox', checked: !!settings.voiceEnabled, click: toggle('voiceEnabled') },
    {
      label: 'Personality',
      submenu: [
        ...modeMenu(allModes(settings), activeMode(settings).id, useMode),
        { type: 'separator' },
        { label: 'Edit personalities...', click: () => openSettingsWindow({ focus: 'persona' }) }
      ]
    },
    ...(settings.voiceInput && voiceParts().installer.status().state === 'ready' ? [
      { label: 'Listen for her name', type: 'checkbox', checked: settings.wakeWords !== false, click: toggle('wakeWords') }
    ] : []),
    { label: 'Always on top', type: 'checkbox', checked: !!settings.alwaysOnTop, click: toggle('alwaysOnTop', (v) => { for (const w of [win, settingsWin]) if (w && !w.isDestroyed()) w.setAlwaysOnTop(v); }) },
    {
      label: 'Size',
      submenu: [0.75, 1, 1.25, 1.5, 1.75].map((k) => ({
        label: Math.round(k * 100) + '%',
        type: 'radio',
        checked: Math.abs((Number(settings.modelScale) || 1) - k) < 0.025,
        click: () => { settings.modelScale = k; saveSettings(); applyWindowSize(); pushSettings(); }
      }))
    },
    {
      label: 'Theme',
      submenu: [['Amadeus', 'amadeus'], ['Divergence', 'divergence'], ['Lab coat', 'labcoat']].map(([label, id]) => ({
        label,
        type: 'radio',
        checked: settings.theme === id,
        click: () => { settings.theme = id; saveSettings(); pushSettings(); }
      }))
    },
    ...(sortedDisplays().length > 1 ? [{
      label: 'Move to monitor',
      submenu: [
        { label: 'Next monitor  (Ctrl+Alt+M)', click: nextDisplay },
        { type: 'separator' },
        ...sortedDisplays().map((d, i) => ({ label: displayLabel(d, i), click: () => moveToDisplay(d) }))
      ]
    }] : []),
    { label: 'Idle animations', type: 'checkbox', checked: settings.idleGestures !== false, click: toggle('idleGestures') },
    {
      label: levelLabel(settings),
      submenu: [['Off', 'off'], ['Quiet', 'quiet'], ['Normal', 'normal'], ['Chatty', 'chatty']].map(([label, id]) => ({
        label,
        type: 'radio',
        checked: settings.reactionLevel === id,
        click: () => { withLevel(() => { settings.reactionLevel = id; }); saveSettings(); pushSettings(); }
      }))
    },
    { label: 'Moods', type: 'checkbox', checked: settings.moods !== false, click: toggle('moods') },
    ...(isHumanoid() ? [   // gestures and clips need a VRM's skeleton; a static model only floats
      { label: 'Play gesture', submenu: gestures.map(([label, id]) => ({ label, click: send('ui:gesture', id) })) },
      { label: 'Play mood', submenu: MOOD_NAMES.filter((n) => n !== 'neutral').map((n) => ({ label: n[0].toUpperCase() + n.slice(1), click: send('ui:mood', n) })) },
      { label: 'Play animation', submenu: clipMenu(send) }
    ] : []),
    { label: 'Open models folder', click: () => { ensureModelsFolder(); shell.openPath(userModelsDir()); } },
    {
      label: updater && updater.status().state === 'ready' ? 'Restart to install update' : 'Check for updates...',
      click: () => {
        if (!updater) return;
        if (updater.status().state === 'ready') updater.install();
        else updater.check({ manual: true, dialogs: true });
      }
    },
    { label: 'Developer tools', click: () => win && win.webContents.openDevTools({ mode: 'detach' }) },
    { label: 'Clear conversation', click: () => { clearHistory(); if (win) win.webContents.send('ui:cleared'); } },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() }
  ]).popup({ window: win });
});
