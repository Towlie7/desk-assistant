// Builds the Windows installer and uploads it to a draft GitHub release.
//
// Why this exists: when no release exists yet, electron-builder uploads its files in parallel and each upload
// can create its own release, leaving two drafts with the files split between them (the updater then misses
// the .blockmap or latest.yml). Creating the draft first means every upload finds it and goes to one place.
//
// Usage:  npm run release
// Token:  uses $env:GH_TOKEN if set, otherwise asks the GitHub CLI (`gh auth token`) for your login.

const { execFileSync, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const gh = (pkg.build.publish || []).find(p => p.provider === 'github');
const tag = `v${pkg.version}`;
const NEEDED = [`Desk-Assistant-Setup-${pkg.version}.exe`, `Desk-Assistant-Setup-${pkg.version}.exe.blockmap`, 'latest.yml'];

function fail(msg) {
  console.error(`\nRelease stopped: ${msg}\n`);
  process.exit(1);
}

function getToken() {
  if (process.env.GH_TOKEN) return process.env.GH_TOKEN.trim();
  const candidates = ['gh', 'C:\\Program Files\\GitHub CLI\\gh.exe'];
  for (const exe of candidates) {
    try {
      const t = execFileSync(exe, ['auth', 'token'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      if (t) return t;
    } catch { /* try the next one */ }
  }
  fail('no GitHub token. Sign in with `gh auth login`, or set $env:GH_TOKEN.');
}

async function api(token, method, url, body) {
  const res = await fetch(`https://api.github.com${url}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) fail(`GitHub said ${res.status} for ${method} ${url}: ${await res.text()}`);
  return res.status === 204 ? null : res.json();
}

function warnIfUncommitted() {
  try {
    const dirty = execFileSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' }).trim();
    if (dirty) console.warn('Note: you have uncommitted changes. They will be in this build but not on GitHub.\n' + dirty + '\n');
  } catch { /* git not on PATH: skip the check */ }
}

async function main() {
  if (!gh || !gh.owner || gh.owner === 'YOUR_GITHUB_NAME') fail('set build.publish owner/repo in package.json.');
  const repo = `/repos/${gh.owner}/${gh.repo}`;
  const token = getToken();
  warnIfUncommitted();

  // Find the release for this version, the same way electron-builder does (drafts have no git tag yet).
  const releases = await api(token, 'GET', `${repo}/releases?per_page=100`);
  const matching = releases.filter(r => r.tag_name === tag || r.tag_name === pkg.version);
  const published = matching.find(r => !r.draft);
  if (published) {
    fail(`version ${pkg.version} is already published (${published.html_url}).\n` +
         'Raise "version" in package.json, then run this again.');
  }
  if (matching.length > 1) {
    fail(`there are ${matching.length} draft releases for ${tag}. Delete the extras on GitHub, then run this again.`);
  }

  let draft = matching[0];
  if (draft) {
    console.log(`Using the existing draft for ${tag} (its files will be replaced).`);
  } else {
    draft = await api(token, 'POST', `${repo}/releases`, { tag_name: tag, name: pkg.version, draft: true });
    console.log(`Created a draft release for ${tag}.`);
  }

  // Build and upload. electron-builder finds the draft above and uploads every file into it.
  const cli = require.resolve('electron-builder/cli.js', { paths: [root] });
  const run = spawnSync(process.execPath, [cli, '--win', 'nsis', '--publish', 'always'], {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, GH_TOKEN: token },
  });
  if (run.status !== 0) fail(`electron-builder exited with code ${run.status}.`);

  // Check that the updater will find everything it needs in this one release.
  const assets = await api(token, 'GET', `${repo}/releases/${draft.id}/assets?per_page=100`);
  const names = assets.map(a => a.name);
  const missing = NEEDED.filter(n => !names.includes(n));
  if (missing.length) fail(`the draft is missing: ${missing.join(', ')}. Run this again to re-upload.`);

  const after = (await api(token, 'GET', `${repo}/releases?per_page=100`)).filter(r => r.tag_name === tag);
  if (after.length > 1) console.warn(`Warning: ${after.length} releases now use ${tag}; delete the empty one on GitHub.`);

  console.log(`\nDone. Draft ${tag} has: ${names.join(', ')}`);
  console.log(`Review it and press "Publish release": ${draft.html_url}`);
  console.log('(The release page link above changes once it is published.)\n');
}

main().catch(e => fail(e.stack || String(e)));
