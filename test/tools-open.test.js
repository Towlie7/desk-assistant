const { test } = require('node:test');
const assert = require('node:assert/strict');
const { checkUrl, checkFile, matchApp, listStartMenuApps, parseStartApps } = require('../tools/open.js');
const { readText, writeText, preview, MAX_CLIP } = require('../tools/clipboard.js');

test('urls: http and https only', () => {
  assert.deepEqual(checkUrl('https://youtube.com'), { url: 'https://youtube.com/' });
  assert.deepEqual(checkUrl('youtube.com/watch?v=1'), { url: 'https://youtube.com/watch?v=1' });
  for (const bad of ['javascript:alert(1)', 'file:///c:/x', 'ftp://x.com', 'ms-settings:privacy', 'C:\\x', '', 'http://user:pw@x.com']) {
    assert.ok(checkUrl(bad).error, bad);
  }
});

const folders = { home: 'C:\\Users\\me', documents: 'C:\\Users\\me\\Documents', desktop: 'C:\\Users\\me\\OneDrive\\Desktop', downloads: 'C:\\Users\\me\\Downloads' };
const fsFake = (existing) => ({ exists: (p) => existing.includes(p), isDir: (p) => p.endsWith('Folder') });

test('files: expand known folders, must exist', () => {
  const o = { folders, ...fsFake(['C:\\Users\\me\\Documents\\notes.txt', 'C:\\Users\\me\\OneDrive\\Desktop\\Folder']) };
  assert.deepEqual(checkFile('Documents\\notes.txt', o), { path: 'C:\\Users\\me\\Documents\\notes.txt', dir: false });
  assert.deepEqual(checkFile('desktop/Folder', o), { path: 'C:\\Users\\me\\OneDrive\\Desktop\\Folder', dir: true });
  assert.ok(checkFile('C:\\Users\\me\\Documents\\missing.txt', o).error);
  assert.ok(checkFile('notes.txt', o).error);          // not a full path
});

test('files: programs and scripts refused', () => {
  const o = { folders, ...fsFake(['C:\\x\\run.exe', 'C:\\x\\a.PS1', 'C:\\x\\x.lnk', 'C:\\x\\s.bat', 'C:\\x\\ok.pdf']) };
  for (const p of ['C:\\x\\run.exe', 'C:\\x\\a.PS1', 'C:\\x\\x.lnk', 'C:\\x\\s.bat']) assert.match(checkFile(p, o).error, /program|script|app/i, p);
  assert.equal(checkFile('C:\\x\\ok.pdf', o).path, 'C:\\x\\ok.pdf');
  assert.ok(checkFile('\\\\server\\share\\a.txt', o).error);
});

const apps = [
  { name: 'Spotify', path: 'S.lnk' }, { name: 'Notepad', path: 'N.lnk' }, { name: 'Notepad++', path: 'NPP.lnk' },
  { name: 'Visual Studio Code', path: 'V.lnk' }, { name: 'Google Chrome', path: 'C.lnk' }
];

test('app matching', () => {
  assert.equal(matchApp('spotify', apps).name, 'Spotify');
  assert.equal(matchApp('Spotfy', apps).name, 'Spotify');
  assert.equal(matchApp('notepad++', apps).name, 'Notepad++');
  assert.equal(matchApp('Notepad', apps).name, 'Notepad');
  assert.equal(matchApp('chrome', apps).name, 'Google Chrome');
  assert.equal(matchApp('visual studio', apps).name, 'Visual Studio Code');
  assert.equal(matchApp('photoshop', apps), null);
  assert.equal(matchApp('', apps), null);
});

test('start menu scan skips uninstallers', () => {
  const tree = {
    'C:\\SM': [{ name: 'Spotify.lnk', dir: false }, { name: 'Tools', dir: true }, { name: 'desktop.ini', dir: false }],
    'C:\\SM\\Tools': [{ name: 'Uninstall Foo.lnk', dir: false }, { name: 'Foo.url', dir: false }]
  };
  const readdir = (d) => (tree[d] || []).map((e) => ({ name: e.name, isDirectory: () => e.dir, isFile: () => !e.dir }));
  const found = listStartMenuApps(['C:\\SM', 'C:\\Missing'], { readdir });
  assert.deepEqual(found.map((a) => a.name).sort(), ['Foo', 'Spotify']);
});

test('Get-StartApps list, Store apps included, uninstallers skipped', () => {
  const json = JSON.stringify([
    { Name: 'Notepad', AppID: 'Microsoft.WindowsNotepad_8wekyb3d8bbwe!App' },
    { Name: 'Google Chrome', AppID: 'Chrome' },
    { Name: 'Uninstall Foo', AppID: 'C:\\Foo\\unins000.exe' },
    { Name: 'Bad', AppID: 'x" & calc' }
  ]);
  assert.deepEqual(parseStartApps(json), [
    { name: 'Notepad', appId: 'Microsoft.WindowsNotepad_8wekyb3d8bbwe!App' },
    { name: 'Google Chrome', appId: 'Chrome' }
  ]);
  assert.deepEqual(parseStartApps(JSON.stringify({ Name: 'One', AppID: 'One' })), [{ name: 'One', appId: 'One' }]);
  assert.deepEqual(parseStartApps('not json'), []);
});

test('clipboard text is capped both ways', () => {
  const clip = { text: 'x'.repeat(5000), readText() { return this.text; }, writeText(t) { this.text = t; } };
  assert.equal(readText(clip).length, MAX_CLIP);
  assert.equal(writeText(clip, 'y'.repeat(5000)).length, MAX_CLIP);
  assert.equal(clip.text.length, MAX_CLIP);
  assert.equal(preview('a\nb\nc\nd'), 'a\nb\nc\n...');
});
