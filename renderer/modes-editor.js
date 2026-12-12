// The modes as they are being edited on the Personality page. Nothing is saved here: the page sends `list` along
// with Save. A mode is { id, base, name, manner, speaksUp, gestures, leans, rare, voice } (see modes/index.js).

const MAX_NAME = 30;
const copy = (v) => JSON.parse(JSON.stringify(v));

export function createEditor(modes, originals, newId = () => 'own-' + Date.now().toString(36)) {
  let list = copy(modes);
  let saved = new Set(modes.map((m) => m.id));
  let currentId = list[0].id;
  const index = () => list.findIndex((m) => m.id === currentId);
  const original = () => originals.find((m) => m.id === currentId);

  // 'Gentle copy', 'Gentle copy 2', ...: the first that is free, cut so it fits.
  function freeName(name) {
    const taken = new Set(list.map((m) => m.name.trim().toLowerCase()));
    for (let n = 1; ; n++) {
      const end = n === 1 ? ' copy' : ` copy ${n}`;
      const s = name.trim().slice(0, MAX_NAME - end.length).trim() + end;
      if (!taken.has(s.toLowerCase())) return s;
    }
  }

  const e = {
    get list() { return list; },
    get current() { return list[index()]; },
    select(id) { if (list.some((m) => m.id === id)) currentId = id; },
    change(patch) { Object.assign(e.current, patch); },
    // which: 'leans' or 'rare'. A mood is in one of them at most.
    toggle(which, mood, on) {
      const m = e.current, other = which === 'leans' ? 'rare' : 'leans';
      m[which] = m[which].filter((x) => x !== mood).concat(on ? mood : []);
      if (on) m[other] = m[other].filter((x) => x !== mood);
    },
    duplicate() {
      const m = { ...copy(e.current), id: newId(), name: freeName(e.current.name) };
      list.push(m);
      currentId = m.id;
      return m;
    },
    isOwn: () => !original(),
    remove() {
      if (!e.isOwn()) return;
      const i = index();
      list.splice(i, 1);
      currentId = list[i - 1].id;
    },
    reset() { if (original()) list[index()] = copy(original()); },
    isSaved: (id) => saved.has(id),
    markSaved(now) { saved = new Set(now.map((m) => m.id)); }
  };
  return e;
}
