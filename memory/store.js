// Her memory on disk, in <userData>\memory:
//   facts.json                      { version: 1, facts: [{ id, text, created, updated }] }
//   sessions\YYYY-MM-DD_HHMMSS.json { version: 1, started, ended, messages: [{ role, text, at }] }
// Plain JSON. Writes go to a temp file first and are then renamed, so a crash never leaves half a file.
// A file that cannot be read counts as empty and is left as it is (it is only replaced on the next save).

const fs = require('fs');
const path = require('path');

const SESSION_NAME = /^\d{4}-\d{2}-\d{2}_\d{6}\.json$/;
const pad = (n) => String(n).padStart(2, '0');
const idNum = (id) => Number(String(id).slice(1)) || 0;
const norm = (t) => String(t).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const sameText = (a, b) => norm(a) === norm(b);

function createMemoryStore(dir, { now = () => new Date(), idleMs = 2 * 3600000, log = console.warn } = {}) {
  const factsFile = path.join(dir, 'facts.json');
  const sessionsDir = path.join(dir, 'sessions');
  let current = null;   // { file, data } of the session being written

  function readJson(file) {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (err) {
      if (err.code !== 'ENOENT') log('[memory] could not read', file, err.message);
      return null;
    }
  }

  function writeJson(file, data) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data, null, 1), 'utf8');
    fs.renameSync(tmp, file);
  }

  // ---------------------------------------------------------------- facts

  function loadFacts() {
    const j = readJson(factsFile);
    const list = j && Array.isArray(j.facts) ? j.facts : [];
    return list.filter((f) => f && typeof f.id === 'string' && typeof f.text === 'string');
  }

  const sortFacts = (list) => list.slice().sort((a, b) => idNum(a.id) - idNum(b.id));
  // A facts file that cannot be read (hand-edited, half-written) is kept as facts.json.bad before it
  // is replaced, so whatever was in it can still be recovered by hand.
  function keepDamaged() {
    let raw;
    try { raw = fs.readFileSync(factsFile, 'utf8'); } catch { return; }
    try { JSON.parse(raw); } catch {
      fs.renameSync(factsFile, factsFile + '.bad');
      log('[memory] facts.json could not be read; kept it as facts.json.bad');
    }
  }
  const saveFacts = (list) => { keepDamaged(); writeJson(factsFile, { version: 1, facts: sortFacts(list) }); };
  const nextId = (list) => 'f' + (list.reduce((m, f) => Math.max(m, idNum(f.id)), 0) + 1);

  function facts() {
    return sortFacts(loadFacts());
  }

  function upsert(list, id, text) {
    const at = now().toISOString();
    const old = id && list.find((f) => f.id === id);
    if (old) {
      old.text = text;
      old.updated = at;
      return old;
    }
    const f = { id: nextId(list), text, created: at, updated: at };
    list.push(f);
    return f;
  }

  function applyOps(ops) {
    const list = loadFacts();
    const changed = [];
    let dirty = false;
    for (const op of ops || []) {
      if (op.type === 'add' && list.some((f) => sameText(f.text, op.text))) continue;   // she already knows it
      if (op.type === 'add' || op.type === 'replace') {
        changed.push(upsert(list, op.type === 'replace' ? op.id : null, op.text));
        dirty = true;
      } else if (op.type === 'forget') {
        const i = list.findIndex((f) => f.id === op.id);
        if (i >= 0) { list.splice(i, 1); dirty = true; }
      }
    }
    if (dirty) saveFacts(list);
    return changed;
  }

  function saveFact({ id, text }) {
    const list = loadFacts();
    const f = upsert(list, id, text);
    saveFacts(list);
    return f;
  }

  function deleteFact(id) {
    const list = loadFacts();
    const kept = list.filter((f) => f.id !== id);
    if (kept.length !== list.length) saveFacts(kept);
  }

  // ---------------------------------------------------------------- sessions

  function sessionName(d) {
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.json`;
  }

  function startSession(at) {
    let d = new Date(at);
    while (fs.existsSync(path.join(sessionsDir, sessionName(d)))) d = new Date(d.getTime() + 1000);
    current = { file: sessionName(d), data: { version: 1, started: at.toISOString(), ended: at.toISOString(), messages: [] } };
  }

  function appendExchange(userText, botText) {
    const at = now();
    const last = current && Date.parse(current.data.ended);
    if (!current || at.getTime() - last > idleMs) startSession(at);
    const iso = at.toISOString();
    current.data.messages.push({ role: 'user', text: String(userText), at: iso }, { role: 'assistant', text: String(botText), at: iso });
    current.data.ended = iso;
    writeJson(path.join(sessionsDir, current.file), current.data);
  }

  function endSession() {
    current = null;
  }

  function sessionFiles() {
    try {
      return fs.readdirSync(sessionsDir).filter((f) => SESSION_NAME.test(f));
    } catch {
      return [];
    }
  }

  function readSession(file) {
    if (!SESSION_NAME.test(String(file))) return null;
    const j = readJson(path.join(sessionsDir, file));
    if (!j || !Array.isArray(j.messages)) return null;
    return { started: j.started, ended: j.ended, messages: j.messages.filter((m) => m && typeof m.text === 'string') };
  }

  function allSessions() {
    return sessionFiles()
      .map((file) => ({ file, s: readSession(file) }))
      .filter((x) => x.s)
      .map(({ file, s }) => ({ file, started: s.started, ended: s.ended, messages: s.messages }))
      .sort((a, b) => String(b.started).localeCompare(String(a.started)));
  }

  function listSessions() {
    return allSessions().map((s) => {
      const first = s.messages.find((m) => m.role === 'user');
      return { file: s.file, started: s.started, ended: s.ended, count: s.messages.length, first: first ? first.text.slice(0, 80) : '' };
    });
  }

  function deleteSession(file) {
    if (!SESSION_NAME.test(String(file))) throw new Error('Not a session file: ' + file);
    fs.rmSync(path.join(sessionsDir, file), { force: true });
    if (current && current.file === file) current = null;
  }

  function clearAll() {
    fs.rmSync(factsFile, { force: true });
    for (const f of sessionFiles()) fs.rmSync(path.join(sessionsDir, f), { force: true });
    current = null;
  }

  return { dir, facts, applyOps, saveFact, deleteFact, appendExchange, endSession, listSessions, readSession, allSessions, deleteSession, clearAll };
}

module.exports = { createMemoryStore };
