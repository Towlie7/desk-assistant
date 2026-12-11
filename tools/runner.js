// Runs her tool tags: lookups before the second request, actions after her reply. Everything the outside
// world offers (shell, clipboard, screen, weather, the page's Allow/Deny card) comes in as deps, so this is
// tested with fakes. Nothing here ever throws: a failure becomes a red badge or a line for her to read.

const { decide } = require('./policy');
const { parseDuration, parseWhen } = require('./reminders');
const { checkUrl, checkFile, matchApp } = require('./open');
const { readText, writeText, preview } = require('./clipboard');

const pad = (n) => String(n).padStart(2, '0');

function fmtDuration(ms) {
  const s = Math.round(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return [h && h + ' h', m && m + ' min', sec && sec + ' s'].filter(Boolean).join(' ');
}

function fmtWhen(ms, now) {
  const d = new Date(ms), t = pad(d.getHours()) + ':' + pad(d.getMinutes());
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(d) - day(now)) / 86400000);
  if (diff === 0) return t;
  if (diff === 1) return 'tomorrow ' + t;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${t}`;
}

const withLabel = (s, label) => (label ? s + ' · ' + label : s);
const shortHost = (url) => new URL(url).hostname.replace(/^www\./, '');

function createRunner(deps) {
  const log = deps.log || console;
  const now = () => (deps.now ? deps.now() : new Date());

  // Each action becomes { title, detail, run() -> badge text } or { error }.
  async function prepare(a) {
    switch (a.type) {
      case 'timer': {
        const ms = parseDuration(a.duration);
        if (!ms) return { error: `couldn't read the time "${String(a.duration).slice(0, 40)}"` };
        const what = withLabel(fmtDuration(ms), a.label);
        return { title: 'Start a timer?', detail: what,
          run: () => { deps.reminders.add({ kind: 'timer', due: now().getTime() + ms, label: a.label }); return 'timer ' + what; } };
      }
      case 'remind': {
        const t = parseWhen(a.when, now());
        if (!t) return { error: `couldn't read the time "${String(a.when).slice(0, 40)}"` };
        const what = withLabel(fmtWhen(t.getTime(), now()), a.label);
        return { title: 'Set a reminder?', detail: what,
          run: () => { deps.reminders.add({ kind: 'reminder', due: t.getTime(), label: a.label }); return 'reminder ' + what; } };
      }
      case 'cancel': {
        const item = deps.reminders.list().find((i) => i.id === a.id);
        if (!item) return { error: `no timer or reminder ${a.id || ''}`.trim() };
        return { title: 'Cancel this?', detail: withLabel(a.id + ': ' + fmtWhen(item.due, now()), item.label),
          run: () => { deps.reminders.cancel(a.id); return 'cancelled ' + a.id; } };
      }
      case 'site': {
        const c = checkUrl(a.target);
        if (c.error) return c;
        return { title: 'Open this website?', detail: c.url, run: async () => { await deps.openUrl(c.url); return 'opened ' + shortHost(c.url); } };
      }
      case 'app': {
        const app = matchApp(a.target, await deps.apps());
        if (!app) return { error: 'no app called ' + String(a.target).slice(0, 60) };
        return { title: 'Open this app?', detail: app.name, run: async () => {
          const err = await deps.openApp(app);
          if (err) throw new Error(err);
          return 'opened ' + app.name;
        } };
      }
      case 'file': {
        const c = checkFile(a.target, deps.fileOptions());
        if (c.error) return c;
        return { title: c.dir ? 'Open this folder?' : 'Open this file?', detail: c.path, run: async () => {
          const err = await deps.openPath(c.path);
          if (err) throw new Error(err);
          return 'opened ' + (c.path.split('\\').pop() || c.path);
        } };
      }
      case 'copy': {
        const text = String(a.text || '');
        if (!text.trim()) return { error: 'nothing to copy' };
        return { title: 'Copy this to the clipboard?', detail: preview(text), run: () => { writeText(deps.clipboard, text); return 'copied'; } };
      }
      default:
        return { error: 'unknown tool' };
    }
  }

  async function runActions(actions, { forced = false } = {}) {
    const badges = [];
    for (const a of actions || []) {
      try {
        const how = decide(a.tool, deps.modes(), { forced });
        if (how === 'skip') { log.log('[tools] ignored (off):', a.tool); continue; }
        const p = await prepare(a);
        if (p.error) { badges.push({ kind: 'bad', text: p.error, tool: a.tool }); continue; }
        if (how === 'ask' && !(await deps.confirm({ tool: a.tool, title: p.title, detail: p.detail }))) {
          badges.push({ kind: 'declined', text: 'declined', tool: a.tool });
          continue;
        }
        const text = await p.run();
        badges.push({ kind: 'ok', text, tool: a.tool });
        deps.react(a.tool);
      } catch (err) {
        log.warn('[tools] action failed:', a.tool, err && err.message);
        badges.push({ kind: 'bad', text: 'failed: ' + String((err && err.message) || err).slice(0, 80), tool: a.tool });
      }
    }
    return badges;
  }

  const OFF = { screen: 'look at the screen', clipboardRead: 'read the clipboard', weather: 'look up the weather' };

  async function runLookups(lookups) {
    const texts = [], images = [];
    let forced = false;
    const seen = new Set();
    for (const l of lookups || []) {
      const key = l.tool + '|' + (l.city || '');
      if (seen.has(key)) continue;
      seen.add(key);
      try {
        const how = decide(l.tool, deps.modes());
        if (how === 'skip') { texts.push(`You cannot ${OFF[l.tool] || 'do that'}: the user has turned off that tool.`); continue; }
        const note = `Its contents will be sent to ${deps.service()}.`;
        if (l.tool === 'screen') {
          if (how === 'ask' && !(await deps.confirm({ tool: 'screen', title: 'Let her look at your screen?', detail: 'A screenshot of the monitor your mouse is on.', note }))) {
            texts.push('The user declined to share the screen.');
            continue;
          }
          deps.react('screen');
          try {
            images.push(await deps.capture());
            texts.push('The user\'s screen is in the attached image.');
            forced = true;
          } catch (err) {
            texts.push('The screen could not be captured.');
            log.warn('[tools] screen:', err && err.message);
          }
        } else if (l.tool === 'clipboardRead') {
          const text = readText(deps.clipboard);
          if (!text.trim()) { texts.push('The clipboard has no text on it.'); continue; }
          if (how === 'ask' && !(await deps.confirm({ tool: 'clipboardRead', title: 'Let her read your clipboard?', detail: preview(text), note }))) {
            texts.push('The user declined to share the clipboard.');
            continue;
          }
          deps.react('clipboardRead');
          texts.push('Text on the clipboard:\n"""\n' + text + '\n"""');
          forced = true;
        } else if (l.tool === 'weather') {
          const city = l.city || deps.weatherCity();
          if (!city) { texts.push('No city is set for the weather. Ask the user to set one in Settings > Tools, or to name a city.'); continue; }
          if (how === 'ask' && !(await deps.confirm({ tool: 'weather', title: 'Look up the weather?', detail: city }))) {
            texts.push('The user declined the weather lookup.');
            continue;
          }
          deps.react('weather');
          try {
            texts.push(await deps.weather(city, { named: !!l.city }));
          } catch (err) {
            texts.push('The weather could not be fetched right now (' + String((err && err.message) || err).slice(0, 100) + '). Tell the user.');
          }
        }
      } catch (err) {
        log.warn('[tools] lookup failed:', l.tool, err && err.message);
        texts.push('That lookup failed.');
      }
    }
    return { texts, images, forced };
  }

  return { runActions, runLookups };
}

module.exports = { createRunner, fmtDuration, fmtWhen };
