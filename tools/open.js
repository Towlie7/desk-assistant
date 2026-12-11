// Safety checks for opening things: websites (http/https only), files and folders (must exist, never a
// program or script), and apps (only names found in the Start menu, never a command line or a path).

const path = require('path').win32;
const fs = require('fs');

function checkUrl(s) {
  let str = String(s || '').trim();
  if (!str) return { error: 'no address' };
  if (!/^[a-z][a-z0-9+.-]*:/i.test(str)) {
    if (!/^[\w-]+(\.[\w-]+)+([/?#:]|$)/.test(str)) return { error: 'not a web address: ' + str.slice(0, 80) };
    str = 'https://' + str;
  }
  let u;
  try { u = new URL(str); } catch { return { error: 'not a web address: ' + str.slice(0, 80) }; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return { error: 'only http and https addresses open' };
  if (!u.hostname) return { error: 'not a web address' };
  if (u.username || u.password) return { error: 'addresses with a password do not open' };
  return { url: u.href };
}

const BLOCKED = new Set(('exe bat cmd com ps1 psm1 vbs vbe js jse wsf wsh msi msp scr lnk url pif cpl hta reg jar ' +
  'appref-ms application gadget msc inf sys dll').split(' '));

// opts: { folders: { home, documents, desktop, downloads }, exists(p), isDir(p) }
function checkFile(p, { folders = {}, exists = fs.existsSync, isDir = (x) => fs.statSync(x).isDirectory() } = {}) {
  let str = String(p || '').trim().replace(/^["']|["']$/g, '').replace(/\//g, '\\');
  if (!str) return { error: 'no path' };
  const m = /^(~|documents|desktop|downloads)(\\|$)(.*)$/i.exec(str);
  if (m) {
    const base = m[1] === '~' ? folders.home : folders[m[1].toLowerCase()];
    if (!base) return { error: 'unknown folder ' + m[1] };
    str = path.join(base, m[3] || '');
  }
  if (!/^[a-z]:\\/i.test(str)) return { error: 'not a full path: ' + str.slice(0, 120) };
  if (str.indexOf(':', 2) >= 0) return { error: 'not a valid path' };
  const full = path.normalize(str).replace(/\\+$/, '') || str;
  const ext = path.extname(full).slice(1).toLowerCase();
  if (BLOCKED.has(ext)) return { error: 'programs and scripts do not open this way (.' + ext + '); apps open by name' };
  if (!exists(full)) return { error: 'not found: ' + full };
  let dir = false;
  try { dir = !!isDir(full); } catch { /* treat as a file */ }
  return { path: full, dir };
}

// Start menu shortcuts (.lnk and .url), all users and the current user. Uninstallers are skipped.
function listStartMenuApps(dirs, { readdir = (d) => fs.readdirSync(d, { withFileTypes: true }) } = {}) {
  const found = new Map();
  const walk = (dir, depth) => {
    let entries;
    try { entries = readdir(dir); } catch { return; }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) { if (depth < 4) walk(full, depth + 1); continue; }
      if (!/\.(lnk|url)$/i.test(e.name)) continue;
      const name = e.name.replace(/\.(lnk|url)$/i, '').trim();
      if (!name || /uninstall/i.test(name)) continue;
      if (!found.has(name.toLowerCase())) found.set(name.toLowerCase(), { name, path: full });
    }
  };
  for (const d of dirs || []) walk(d, 0);
  return [...found.values()];
}

// The Start menu's own list (PowerShell's Get-StartApps as JSON): desktop and Store apps alike, each with the
// AppID Windows starts it by (explorer.exe shell:AppsFolder\<AppID>). Uninstallers are skipped.
function parseStartApps(json) {
  let list;
  try { list = JSON.parse(String(json || '').trim() || '[]'); } catch { return []; }
  if (!Array.isArray(list)) list = [list];
  const found = new Map();
  for (const a of list) {
    const name = a && typeof a.Name === 'string' ? a.Name.trim() : '';
    const appId = a && typeof a.AppID === 'string' ? a.AppID.trim() : '';
    if (!name || !appId || /uninstall/i.test(name) || /["\r\n]/.test(appId)) continue;
    if (!found.has(name.toLowerCase())) found.set(name.toLowerCase(), { name, appId });
  }
  return [...found.values()];
}

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9+#]+/g, ' ').trim();

function similarity(a, b) {
  if (!a.length || !b.length) return 0;
  const prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return 1 - prev[b.length] / Math.max(a.length, b.length);
}

function matchApp(name, apps) {
  const q = norm(name);
  if (!q) return null;
  let best = null, bestScore = 0;
  for (const app of apps || []) {
    const n = norm(app.name);
    let score = 0;
    if (n === q) score = 1;
    else if (n.startsWith(q + ' ')) score = 0.9;
    else if ((' ' + n + ' ').includes(' ' + q + ' ')) score = 0.8;
    else {
      const sim = similarity(q, n);
      if (sim >= 0.75) score = sim * 0.75;
    }
    if (score > bestScore || (score && score === bestScore && app.name.length < best.name.length)) { best = app; bestScore = score; }
  }
  return best;
}

module.exports = { checkUrl, checkFile, listStartMenuApps, parseStartApps, matchApp, BLOCKED };
