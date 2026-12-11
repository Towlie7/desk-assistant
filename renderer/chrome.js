// The themed parts of her chat panel: the nixie meter (Divergence), the voice line (Amadeus)
// and her handwritten notes (Lab coat). renderer.js calls these; themes.css holds the colours.

const $ = (id) => document.getElementById(id);
const meter = $('meter');
const voice = $('voice');
const note = $('note');
const vctx = voice.getContext('2d');

let theme = 'amadeus';
let chatOpen = false;

export function applyTheme(name) {
  theme = name || 'amadeus';
  document.documentElement.dataset.theme = theme;
  refreshMeter();
  if (theme !== 'labcoat') note.hidden = true;
}

// The microphone indicator next to Send: 'off' | 'idle' | 'recording' | 'transcribing'.
const MIC_TITLES = { idle: 'Listening for her name', recording: 'Listening…', transcribing: 'Working out what you said…' };
export function setMic(state) {
  const el = $('mic');
  el.hidden = state === 'off';
  el.className = state;
  el.title = MIC_TITLES[state] || '';
}

export function setChatOpen(open) {
  chatOpen = open;
  refreshMeter();
  if (open) maybeNote();
}

// ---------------------------------------------------------------- Divergence: the meter
// A clock while she waits; the digits scramble while she thinks, like the world line shifting,
// then land on 1.048596 (the Steins;Gate world line) for a few seconds when her answer arrives.
let meterMode = 'clock';   // 'clock' | 'shift' | 'arrived'
let meterTimer = 0;
let arrivedTimer = 0;
let shown = '';

function showDigits(text) {
  if (text === shown) return;
  if (text.length !== shown.length) {
    meter.innerHTML = '';
    for (const ch of text) {
      const s = document.createElement('span');
      s.className = 'tube';
      meter.appendChild(s);
    }
  }
  [...text].forEach((ch, i) => {
    const s = meter.children[i];
    s.textContent = ch === ' ' ? '' : ch;
    s.classList.toggle('dot', ch === '.');
    s.classList.toggle('off', ch === ' ');
  });
  shown = text;
}

const two = (n) => String(n).padStart(2, '0');
function clockText() {
  const d = new Date();
  return `${two(d.getHours())} ${two(d.getMinutes())} ${two(d.getSeconds())}`;
}
function shiftText() {
  let s = String(Math.floor(Math.random() * 2)) + '.';
  for (let i = 0; i < 6; i++) s += Math.floor(Math.random() * 10);
  return s;
}

function refreshMeter() {
  clearInterval(meterTimer);
  meterTimer = 0;
  if (theme !== 'divergence' || !chatOpen) return;
  const tick = () => showDigits(meterMode === 'clock' ? clockText() : meterMode === 'shift' ? shiftText() : '1.048596');
  tick();
  if (meterMode !== 'arrived') meterTimer = setInterval(tick, meterMode === 'shift' ? 70 : 1000);
}

export function thinking(on) {
  clearTimeout(arrivedTimer);
  if (on) {
    meterMode = 'shift';
    note.hidden = true;
  } else {
    meterMode = 'arrived';
    arrivedTimer = setTimeout(() => { meterMode = 'clock'; refreshMeter(); }, 5000);
  }
  refreshMeter();
}

// ---------------------------------------------------------------- Amadeus: the voice line
// A thin line under the chat that moves with her mouth while she talks.
let drawnLevel = 0;
export function drawVoice(level, t) {
  if (theme !== 'amadeus' || !chatOpen) return;
  if (level < 0.01 && drawnLevel < 0.01) return;   // flat and already drawn flat: nothing to do
  drawnLevel = level;
  const dpr = window.devicePixelRatio || 1;
  const w = voice.clientWidth, h = voice.clientHeight;
  if (voice.width !== Math.round(w * dpr) || voice.height !== Math.round(h * dpr)) {
    voice.width = Math.round(w * dpr);
    voice.height = Math.round(h * dpr);
  }
  vctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  vctx.clearRect(0, 0, w, h);
  vctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#C4582B';
  vctx.lineWidth = 1.4;
  vctx.beginPath();
  const mid = h / 2;
  for (let x = 0; x <= w; x += 2) {
    const u = x / w - 0.5;
    const env = Math.exp(-u * u * 18);   // strongest in the middle, flat at the ends
    const y = mid + level * env * (h * 0.42) *
      (Math.sin(x * 0.11 + t * 14) * 0.6 + Math.sin(x * 0.047 - t * 9) * 0.4);
    if (x === 0) vctx.moveTo(x, y); else vctx.lineTo(x, y);
  }
  vctx.stroke();
}

// ---------------------------------------------------------------- Lab coat: her notes
const NOTES = [
  "don't call me Christina.",
  'drink some water. now.',
  "I'm a neuroscientist, you know.",
  'sleep is not optional.',
  "it's not like I was waiting.",
  'stand up and stretch.'
];
let lastNote = -1;
function maybeNote() {
  if (theme !== 'labcoat' || Math.random() > 0.4) return;
  let i;
  do { i = Math.floor(Math.random() * NOTES.length); } while (i === lastNote && NOTES.length > 1);
  lastNote = i;
  note.textContent = NOTES[i];
  note.hidden = false;
}
