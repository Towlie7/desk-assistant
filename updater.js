'use strict';
// Desk Assistant: checking GitHub Releases for new versions, and installing them where that is possible.
//
//  - Installed copy (the installer build): the update is downloaded and installed by electron-updater.
//  - Portable build, or running from source with `npm start`: she tells you a new version exists and opens
//    its download page, since those cannot replace themselves safely.
//
// Everything that touches the outside world is passed in, so the logic can be tested without Electron.

const REPO_RE = /^([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9._-]{1,100})$/;

class UpdateError extends Error {}

const TOKEN_REJECTED = 'GitHub did not accept your update token. It has probably expired: make a new one and paste it in Settings.';

// GitHub turned the update token down (expired, revoked or mistyped): answers 401 "Bad credentials".
function tokenRejected(err) {
  if (!err) return false;
  if (err.tokenRejected) return true;
  if (err.statusCode === 401) return true;
  return /\b401\b|bad credentials/i.test(String(err.message || err));
}

// "owner/name" or a github.com link. Strictly checked, because the result is put into web addresses.
function parseRepo(input) {
  if (typeof input !== 'string') return null;
  let s = input.trim();
  const link = s.match(/^https:\/\/github\.com\/([^/]+)\/([^/#?]+?)(?:\.git)?\/?$/i);
  if (link) s = link[1] + '/' + link[2];
  const m = REPO_RE.exec(s);
  if (!m) return null;
  const repo = m[2].replace(/\.git$/i, '');
  if (!repo || /^\.+$/.test(repo)) return null;
  return { owner: m[1], repo, slug: m[1] + '/' + repo };
}

function parseVersion(v) {
  const m = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(String(v).trim());
  if (!m) return null;
  return { nums: [Number(m[1]), Number(m[2] || 0), Number(m[3] || 0)], pre: m[4] ? m[4].split('.') : [] };
}

// 1 if a is newer than b, -1 if older, 0 if the same, null if either is not a version number.
function compareVersions(a, b) {
  const x = parseVersion(a), y = parseVersion(b);
  if (!x || !y) return null;
  for (let i = 0; i < 3; i++) if (x.nums[i] !== y.nums[i]) return x.nums[i] > y.nums[i] ? 1 : -1;
  if (!x.pre.length && !y.pre.length) return 0;
  if (!x.pre.length) return 1;          // 1.0.0 is newer than 1.0.0-beta
  if (!y.pre.length) return -1;
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i], q = y.pre[i];
    if (p === undefined) return -1;
    if (q === undefined) return 1;
    const pn = /^\d+$/.test(p), qn = /^\d+$/.test(q);
    if (pn && qn) { if (Number(p) !== Number(q)) return Number(p) > Number(q) ? 1 : -1; }
    else if (pn) return -1;
    else if (qn) return 1;
    else if (p !== q) return p > q ? 1 : -1;
  }
  return 0;
}

// The newest published release of a repository (a private one needs a token that can read it).
async function latestFromGithub(slug, fetchFn, userAgent, token) {
  let res;
  try {
    res = await fetchFn(`https://api.github.com/repos/${slug}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': userAgent, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      signal: AbortSignal.timeout(15000)
    });
  } catch (err) {
    if (err && err.name === 'TimeoutError') throw new UpdateError('GitHub did not answer in time. Check your connection and try again.');
    throw new UpdateError('Could not reach GitHub. Check your connection and try again.');
  }
  if (res.status === 404) {
    throw new UpdateError(token
      ? `No published release found in ${slug}. Check the name, that your update token can read this repository, and that a release has been published (not left as a draft).`
      : `No published release found in ${slug}. Check the name, and that a release has been published (not left as a draft). A private repository also needs an update token in Settings.`);
  }
  if (res.status === 401) throw Object.assign(new UpdateError(TOKEN_REJECTED), { tokenRejected: true });
  if (res.status === 403 || res.status === 429) throw new UpdateError('GitHub is limiting requests right now. Try again in a little while.');
  if (!res.ok) throw new UpdateError(`GitHub answered with error ${res.status}.`);
  let j;
  try { j = await res.json(); } catch { throw new UpdateError('GitHub sent an answer that could not be read.'); }
  if (!j || typeof j.tag_name !== 'string' || j.draft || j.prerelease) {
    throw new UpdateError(`No published release found in ${slug}.`);
  }
  // Only ever open a page that belongs to this repository's releases.
  const base = `https://github.com/${slug}/releases`;
  const url = typeof j.html_url === 'string' && j.html_url.toLowerCase().startsWith(base.toLowerCase() + '/') ? j.html_url : base + '/latest';
  return {
    version: j.tag_name.replace(/^v/i, ''),
    tag: j.tag_name,
    url,
    notes: typeof j.body === 'string' ? j.body.trim().slice(0, 600) : ''
  };
}

function createUpdater(deps) {
  const { app, fetch: fetchFn, dialog, shell, getAutoUpdater, getSettings, patchSettings, notify, canSelfUpdate } = deps;
  const getToken = deps.getToken || (async () => '');
  const openSettings = deps.openSettings || (() => {});
  let tokenAsked = false;   // asked about a rejected token already in this session (background checks ask once)
  const log = deps.log || (() => {});
  const timers = deps.timers || { setTimeout, setInterval, clearTimeout, clearInterval };
  const USER_AGENT = 'DeskAssistant-Updater';
  const TITLE = 'Desk Assistant';

  let status = { state: 'idle', message: '' };
  let busy = false;
  let current = { manual: false, dialogs: false };   // how the check that is running was started
  let attached = null;                                // the electron-updater instance we listen to
  let startTimer = null, repeatTimer = null;

  const setStatus = (state, message, extra = {}) => {
    status = { state, message, version: extra.version !== undefined ? extra.version : status.version, percent: extra.percent };
    log(state, message);
    notify(status);
  };
  const say = (message, detail, type = 'info') =>
    dialog.showMessageBox({ type, title: TITLE, message, detail, buttons: ['OK'], noLink: true });
  const ask = async (message, detail, buttons) => {
    const r = await dialog.showMessageBox({ type: 'info', title: TITLE, message, detail, buttons, defaultId: 0, cancelId: 1, noLink: true });
    return r.response;
  };
  const friendly = (err) => (tokenRejected(err) ? TOKEN_REJECTED
    : err instanceof UpdateError ? err.message
    : 'The update check failed: ' + String((err && err.message) || err).split('\n')[0].slice(0, 200));

  // Something went wrong. If it was the token, offer to open Settings at the token box (once per session for
  // background checks, every time for one she was asked to make).
  async function failed(err) {
    setStatus('error', friendly(err));
    if (!tokenRejected(err)) return false;
    if (tokenAsked && !current.manual) return true;
    tokenAsked = true;
    const choice = await ask('Your update token has stopped working',
      'GitHub did not accept it, so she cannot check for or download updates. It has probably expired.\n\n' +
      'Make a new fine-grained token on GitHub (only your private repository, Contents: Read-only) and paste it in Settings > Update token.',
      ['Open Settings', 'Later']);
    if (choice === 0) openSettings();
    return true;
  }
  const skipped = (version) => !current.manual && getSettings().skippedVersion === version;

  function installable() {
    if (!canSelfUpdate()) return null;
    try { return getAutoUpdater() || null; } catch { return null; }   // not available: fall back to just telling her
  }

  function attach(au) {
    if (attached === au) return;
    attached = au;
    au.on('update-available', async (info) => {
      setStatus('available', `Version ${info.version} is available.`, { version: info.version });
      if (skipped(info.version)) return;
      const choice = await ask(`Version ${info.version} is available`,
        `You have ${app.getVersion()}. It downloads in the background and installs when you restart.`, ['Download', 'Later', 'Skip this version']);
      if (choice === 0) {
        setStatus('downloading', 'Downloading the update...', { version: info.version, percent: 0 });
        try { await au.downloadUpdate(); } catch (err) { await failed(err); }
      } else if (choice === 2) {
        patchSettings({ skippedVersion: info.version });
      }
    });
    au.on('update-not-available', async () => {
      setStatus('uptodate', `You are up to date (version ${app.getVersion()}).`);
      if (current.dialogs) await say('You are up to date', `Desk Assistant ${app.getVersion()} is the newest version.`);
    });
    au.on('download-progress', (p) => {
      const percent = Math.round((p && p.percent) || 0);
      setStatus('downloading', `Downloading the update: ${percent}%`, { percent });
    });
    au.on('update-downloaded', async (info) => {
      setStatus('ready', `Version ${info.version} is ready. Restart to install it.`, { version: info.version, percent: 100 });
      const choice = await ask('The update is ready', `Version ${info.version} has been downloaded. Restart now to install it?`, ['Restart now', 'Later']);
      if (choice === 0) au.quitAndInstall(false, true);
    });
    // Errors also reject the check or download that hit them, which reports them; this one only keeps the status
    // right for errors that arrive outside those (failed() asks about a token at most once per check anyway).
    au.on('error', (err) => setStatus('error', friendly(err)));
  }

  async function checkWithInstaller(au, repo, token) {
    attach(au);
    au.autoDownload = false;            // always ask first
    au.autoInstallOnAppQuit = true;     // a downloaded update installs the next time she quits
    au.allowPrerelease = false;
    au.allowDowngrade = false;
    // With a token, the update and its download are fetched through GitHub's API, signed in (private repositories).
    au.setFeedURL(token
      ? { provider: 'github', owner: repo.owner, repo: repo.repo, private: true, token }
      : { provider: 'github', owner: repo.owner, repo: repo.repo });
    await au.checkForUpdates();         // the outcome arrives through the events above
  }

  async function checkAndNotify(repo, token) {
    const info = await latestFromGithub(repo.slug, fetchFn, USER_AGENT, token);
    const cmp = compareVersions(info.version, app.getVersion());
    if (cmp === null) throw new UpdateError(`Could not compare version "${info.tag}" with ${app.getVersion()}.`);
    if (cmp <= 0) {
      setStatus('uptodate', `You are up to date (version ${app.getVersion()}).`);
      if (current.dialogs) await say('You are up to date', `Desk Assistant ${app.getVersion()} is the newest version.`);
      return;
    }
    setStatus('available', `Version ${info.version} is available.`, { version: info.version });
    if (skipped(info.version)) return;
    const choice = await ask(`Version ${info.version} is available`,
      `You have ${app.getVersion()}.\n\n${info.notes}`.trim(), ['Open download page', 'Later', 'Skip this version']);
    if (choice === 0) await shell.openExternal(info.url);
    else if (choice === 2) patchSettings({ skippedVersion: info.version });
  }

  // opts.manual: she asked for it (so a skipped version is offered again, and problems are reported)
  // opts.dialogs: also answer "you are up to date" / errors in a dialog (used by the right-click menu)
  async function check(opts = {}) {
    if (busy) return status;
    const repo = parseRepo(getSettings().updateRepo || '');
    if (!repo) {
      if (!opts.manual) return status;        // quiet background check with nothing set up: do nothing
      setStatus('error', 'Enter your GitHub repository (owner/name) in Settings first.');
      if (opts.dialogs) await say('Set your GitHub repository first', 'Open Settings and enter it as owner/name, for example yourname/desk-assistant.', 'warning');
      return status;
    }
    busy = true;
    current = { manual: !!opts.manual, dialogs: !!opts.dialogs };
    setStatus('checking', 'Checking for updates...');
    try {
      const au = installable();
      const token = await getToken();
      if (au) await checkWithInstaller(au, repo, token);
      else await checkAndNotify(repo, token);
    } catch (err) {
      const asked = await failed(err);
      if (opts.dialogs && !asked) await say('Could not check for updates', friendly(err), 'warning');
    } finally {
      busy = false;
    }
    return status;
  }

  function install() {
    if (status.state !== 'ready') return false;
    const au = installable();
    if (!au) return false;
    au.quitAndInstall(false, true);
    return true;
  }

  function stop() {
    if (startTimer) timers.clearTimeout(startTimer);
    if (repeatTimer) timers.clearInterval(repeatTimer);
    startTimer = repeatTimer = null;
  }

  // Quietly check shortly after start-up and every few hours, if automatic checks are on.
  function start() {
    stop();
    if (getSettings().autoUpdate === false) return;
    startTimer = timers.setTimeout(() => check({ manual: false, dialogs: false }), 15000);
    repeatTimer = timers.setInterval(() => {
      if (getSettings().autoUpdate !== false) check({ manual: false, dialogs: false });
    }, 6 * 60 * 60 * 1000);
  }

  return { check, install, start, stop, status: () => status, mode: () => (canSelfUpdate() && installable() ? 'auto' : 'notify') };
}

module.exports = { UpdateError, tokenRejected, parseRepo, compareVersions, latestFromGithub, createUpdater };
