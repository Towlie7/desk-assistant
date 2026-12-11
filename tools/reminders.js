// Timers and reminders: kept in reminders.json in the settings folder, scheduled here in the main process.
// File: { version: 1, nextId, items: [{ id, kind: 'timer'|'reminder', due (ms), label, created (ms) }] },
// written through a temp file and a rename. Ids (r1, r2...) are never reused. A broken file is kept as
// reminders.json.bad and she starts with none. Waits are taken a minute at a time at most, so sleep and
// clock changes cannot throw them off; anything already due at start fires at once, marked late.

const fs = require('fs');
const path = require('path');

const UNIT = { h: 3600000, hr: 3600000, hrs: 3600000, hour: 3600000, hours: 3600000,
  m: 60000, min: 60000, mins: 60000, minute: 60000, minutes: 60000,
  s: 1000, sec: 1000, secs: 1000, second: 1000, seconds: 1000 };
const MAX_WAIT = 30 * 24 * 3600000;
const STEP = 60000;
const LATE_SLACK = 60000;   // due more than this before start = missed while closed

function parseDuration(s) {
  const str = String(s || '').trim().toLowerCase();
  if (!str || !/^(\d+(\.\d+)?\s*[a-z]+\s*)+$/.test(str)) return null;
  let ms = 0, m;
  const re = /(\d+(?:\.\d+)?)\s*([a-z]+)/g;
  while ((m = re.exec(str))) {
    if (!UNIT[m[2]]) return null;
    ms += Number(m[1]) * UNIT[m[2]];
  }
  ms = Math.round(ms);
  return ms >= 1000 && ms <= MAX_WAIT ? ms : null;
}

function parseWhen(s, now = new Date()) {
  const str = String(s || '').trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})$/.exec(str);
  if (m) {
    const [y, mo, d, h, mi] = m.slice(1).map(Number);
    if (h > 23 || mi > 59) return null;
    const t = new Date(y, mo - 1, d, h, mi);
    if (t.getMonth() !== mo - 1 || t.getTime() <= now.getTime() || t.getTime() - now.getTime() > 366 * 24 * 3600000) return null;
    return t;
  }
  m = /^(\d{1,2}):(\d{2})$/.exec(str);
  if (m) {
    const h = Number(m[1]), mi = Number(m[2]);
    if (h > 23 || mi > 59) return null;
    const t = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, mi);
    if (t.getTime() <= now.getTime()) t.setDate(t.getDate() + 1);
    return t;
  }
  return null;
}

const hhmm = (ms) => { const d = new Date(ms); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };

function dueLine(item, { late = false } = {}) {
  const label = String(item.label || '').trim();
  if (late) return `You missed this at ${hhmm(item.due)}` + (label ? `: ${label}.` : '.');
  if (item.kind === 'timer') return label ? `Time's up: ${label}.` : "Time's up.";
  return label ? `Reminder: ${label}.` : 'Reminder.';
}

function createReminders({ file, now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout, onDue, log = console }) {
  let items = [], nextId = 1, timer = null, running = false, startedAt = 0;

  function load() {
    items = []; nextId = 1;
    let raw;
    try { raw = fs.readFileSync(file, 'utf8'); } catch { return; }   // none yet
    try {
      const j = JSON.parse(raw);
      if (!j || !Array.isArray(j.items)) throw new Error('no items');
      items = j.items.filter((i) => i && /^r\d+$/.test(i.id) && Number.isFinite(i.due))
        .map((i) => ({ id: i.id, kind: i.kind === 'timer' ? 'timer' : 'reminder', due: i.due, label: String(i.label || '').slice(0, 200), created: Number(i.created) || 0 }));
      const maxId = Math.max(0, ...items.map((i) => Number(i.id.slice(1))));
      nextId = Math.max(Number(j.nextId) || 1, maxId + 1);
    } catch (err) {
      log.warn('[tools] reminders.json is damaged, kept as reminders.json.bad:', err.message);
      try { fs.renameSync(file, file + '.bad'); } catch { /* leave it */ }
      items = []; nextId = 1;
    }
  }

  function save() {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, nextId, items }, null, 2));
    fs.renameSync(tmp, file);
  }

  const list = () => items.slice().sort((a, b) => a.due - b.due);

  function add({ kind, due, label }) {
    const item = { id: 'r' + nextId++, kind: kind === 'timer' ? 'timer' : 'reminder', due, label: String(label || '').slice(0, 200), created: now() };
    items.push(item);
    save();
    schedule();
    return item;
  }

  function cancel(id) {
    const n = items.length;
    items = items.filter((i) => i.id !== String(id).toLowerCase());
    if (items.length === n) return false;
    save();
    schedule();
    return true;
  }

  function tick() {
    timer = null;
    const t = now();
    const due = list().filter((i) => i.due <= t);
    if (due.length) {
      items = items.filter((i) => !due.includes(i));
      try { save(); } catch (err) { log.warn('[tools] could not save reminders:', err.message); }
      for (const i of due) {
        try { onDue(i, { late: i.due < startedAt - LATE_SLACK }); } catch (err) { log.warn('[tools] reminder:', err.message); }
      }
    }
    schedule();
  }

  function schedule() {
    if (!running) return;
    if (timer) { clearTimer(timer); timer = null; }
    if (!items.length) return;
    const wait = Math.max(0, Math.min(STEP, list()[0].due - now()));
    timer = setTimer(tick, wait);
  }

  function start() { running = true; startedAt = now(); schedule(); }
  function stop() { running = false; if (timer) clearTimer(timer); timer = null; }

  return { load, list, add, cancel, start, stop };
}

module.exports = { parseDuration, parseWhen, dueLine, createReminders };
