const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRunner } = require('../tools/runner.js');
const { sanitizeModes } = require('../tools/policy.js');

function setup(over = {}) {
  const log = { cards: [], opened: [], reactions: [], added: [], copied: null };
  let clip = 'secret text';
  const deps = {
    modes: () => sanitizeModes(over.modes),
    service: () => 'Claude (Anthropic)',
    confirm: async (card) => { log.cards.push(card); return over.answer !== undefined ? over.answer : true; },
    react: (tool) => log.reactions.push(tool),
    now: () => new Date(2026, 11, 11, 12, 0),
    reminders: {
      list: () => [{ id: 'r3', kind: 'reminder', due: new Date(2026, 11, 12, 9).getTime(), label: 'call mom' }],
      add: (i) => { log.added.push(i); return { id: 'r4', ...i }; },
      cancel: (id) => id === 'r3'
    },
    openUrl: async (u) => { log.opened.push(u); },
    openPath: async (p) => { log.opened.push(p); return ''; },
    openApp: async (app) => { log.opened.push(app.path); return ''; },
    apps: () => [{ name: 'Spotify', path: 'C:\\SM\\Spotify.lnk' }, { name: 'Notepad', path: 'C:\\SM\\Notepad.lnk' }],
    fileOptions: () => ({ folders: { home: 'C:\\Users\\me', documents: 'C:\\Users\\me\\Documents' }, exists: () => true, isDir: () => false }),
    clipboard: { readText: () => clip, writeText: (t) => { clip = t; log.copied = t; } },
    weather: async (city) => 'Weather for ' + city,
    weatherCity: () => over.city === undefined ? 'Tokyo' : over.city,
    capture: async () => ({ mediaType: 'image/jpeg', data: 'AAAA' }),
    log: { log() {}, warn() {} },
    ...over.deps
  };
  return { runner: createRunner(deps), log };
}

test('Always runs without a card', async () => {
  const { runner, log } = setup({ modes: { openSite: 'always' } });
  const badges = await runner.runActions([{ tool: 'openSite', type: 'site', target: 'https://www.youtube.com' }]);
  assert.deepEqual(log.cards, []);
  assert.deepEqual(log.opened, ['https://www.youtube.com/']);
  assert.deepEqual(badges, [{ kind: 'ok', text: 'opened youtube.com', tool: 'openSite' }]);
  assert.deepEqual(log.reactions, ['openSite']);
});

test('Ask shows the exact target; deny skips it', async () => {
  const { runner, log } = setup({ answer: false });
  const badges = await runner.runActions([{ tool: 'openSite', type: 'site', target: 'youtube.com' }]);
  assert.equal(log.cards[0].title, 'Open this website?');
  assert.equal(log.cards[0].detail, 'https://youtube.com/');
  assert.deepEqual(log.opened, []);
  assert.deepEqual(badges, [{ kind: 'declined', text: 'declined', tool: 'openSite' }]);
});

test('Never ignores the tag', async () => {
  const { runner, log } = setup({ modes: { openApp: 'never' } });
  const badges = await runner.runActions([{ tool: 'openApp', type: 'app', target: 'Spotify' }]);
  assert.deepEqual(badges, []);
  assert.deepEqual(log.cards, []);
});

test('forced Ask cards an Always tool', async () => {
  const { runner, log } = setup({ modes: { clipboardSet: 'always' } });
  await runner.runActions([{ tool: 'clipboardSet', type: 'copy', text: 'hi' }], { forced: true });
  assert.equal(log.cards.length, 1);
  assert.equal(log.cards[0].title, 'Copy this to the clipboard?');
  assert.equal(log.copied, 'hi');
});

test('an unknown app is a red badge, no card', async () => {
  const { runner, log } = setup();
  const badges = await runner.runActions([{ tool: 'openApp', type: 'app', target: 'Photoshop' }]);
  assert.deepEqual(badges, [{ kind: 'bad', text: 'no app called Photoshop', tool: 'openApp' }]);
  assert.deepEqual(log.cards, []);
});

test('an app opens by its Start menu name', async () => {
  const { runner, log } = setup();
  const badges = await runner.runActions([{ tool: 'openApp', type: 'app', target: 'spotfy' }]);
  assert.equal(log.cards[0].detail, 'Spotify');
  assert.deepEqual(log.opened, ['C:\\SM\\Spotify.lnk']);
  assert.equal(badges[0].text, 'opened Spotify');
});

test('timer, reminder and cancel', async () => {
  const { runner, log } = setup();
  const badges = await runner.runActions([
    { tool: 'timers', type: 'timer', duration: '10m', label: 'tea' },
    { tool: 'timers', type: 'remind', when: '18:30', label: 'call mom' },
    { tool: 'timers', type: 'cancel', id: 'r3' }
  ]);
  assert.deepEqual(badges.map((b) => b.text), ['timer 10 min · tea', 'reminder 18:30 · call mom', 'cancelled r3']);
  assert.equal(log.added[0].kind, 'timer');
  assert.equal(log.added[0].due, new Date(2026, 11, 11, 12, 10).getTime());
  assert.equal(log.added[1].due, new Date(2026, 11, 11, 18, 30).getTime());
  assert.deepEqual(log.reactions, ['timers', 'timers', 'timers']);
});

test('a bad timer and an unknown id are red badges', async () => {
  const { runner } = setup();
  const badges = await runner.runActions([
    { tool: 'timers', type: 'timer', duration: 'a while', label: '' },
    { tool: 'timers', type: 'cancel', id: 'r9' }
  ]);
  assert.deepEqual(badges.map((b) => b.kind), ['bad', 'bad']);
});

test('a file opens; an executable is refused', async () => {
  const { runner, log } = setup({ modes: { openFile: 'always' } });
  const badges = await runner.runActions([
    { tool: 'openFile', type: 'file', target: 'Documents\\notes.txt' },
    { tool: 'openFile', type: 'file', target: 'C:\\x\\evil.exe' }
  ]);
  assert.deepEqual(log.opened, ['C:\\Users\\me\\Documents\\notes.txt']);
  assert.equal(badges[0].text, 'opened notes.txt');
  assert.equal(badges[1].kind, 'bad');
});

test('a screen lookup: card, image, forced', async () => {
  const { runner, log } = setup();
  const r = await runner.runLookups([{ tool: 'screen' }]);
  assert.equal(log.cards[0].note, 'Its contents will be sent to Claude (Anthropic).');
  assert.equal(r.images.length, 1);
  assert.equal(r.forced, true);
  assert.deepEqual(log.reactions, ['screen']);
});

test('a denied screen lookup tells her so', async () => {
  const { runner } = setup({ answer: false });
  const r = await runner.runLookups([{ tool: 'screen' }]);
  assert.deepEqual(r.texts, ['The user declined to share the screen.']);
  assert.equal(r.images.length, 0);
  assert.equal(r.forced, false);
});

test('clipboard lookup shows a preview and sends the text', async () => {
  const { runner, log } = setup();
  const r = await runner.runLookups([{ tool: 'clipboardRead' }]);
  assert.equal(log.cards[0].detail, 'secret text');
  assert.match(r.texts[0], /secret text/);
  assert.equal(r.forced, true);
});

test('weather: saved city, named city, no city', async () => {
  let { runner } = setup();
  assert.deepEqual((await runner.runLookups([{ tool: 'weather' }])).texts, ['Weather for Tokyo']);
  assert.deepEqual((await runner.runLookups([{ tool: 'weather', city: 'Oslo' }])).texts, ['Weather for Oslo']);
  ({ runner } = setup({ city: '' }));
  assert.match((await runner.runLookups([{ tool: 'weather' }])).texts[0], /Settings > Tools/);
  ({ runner } = setup({ deps: { weather: async () => { throw new Error('Could not get the weather.'); } } }));
  assert.match((await runner.runLookups([{ tool: 'weather' }])).texts[0], /could not be fetched/i);
});

test('a lookup set to Never tells her it is off', async () => {
  const { runner, log } = setup({ modes: { screen: 'never' } });
  const r = await runner.runLookups([{ tool: 'screen' }]);
  assert.match(r.texts[0], /turned off/);
  assert.deepEqual(log.cards, []);
});

test('a failing action never throws', async () => {
  const { runner } = setup({ modes: { openSite: 'always' }, deps: { openUrl: async () => { throw new Error('boom'); } } });
  const badges = await runner.runActions([{ tool: 'openSite', type: 'site', target: 'https://x.com' }]);
  assert.equal(badges[0].kind, 'bad');
});
