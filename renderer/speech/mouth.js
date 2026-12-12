// Moves her mouth along a list of cues (shapes.js), in time with a clock: the one the sound plays on, so the
// two cannot drift apart. sample() is called once per frame and eases from shape to shape.

const KEYS = ['aa', 'ih', 'ou', 'ee', 'oh'];
const OPEN = 0.034, CLOSE = 0.014;    // seconds to get most of the way to the next shape; lips close faster
const STEP = 1 / 120;
const REST = { aa: 0, ih: 0, ou: 0, ee: 0, oh: 0 };

export function createMouth() {
  const cur = { ...REST };
  let cues = [], clock = null, last = null, at = 0;

  function cueAt(time) {
    if (at >= cues.length || (at > 0 && time < cues[at].t)) at = 0;
    while (at < cues.length - 1 && time >= cues[at].end) at++;
    const c = cues[at];
    return c && time >= c.t && time < c.end ? c : REST;
  }
  function ease(target, dt) {
    const shut = KEYS.every((k) => target[k] === 0);
    const f = 1 - Math.exp(-dt / (shut ? CLOSE : OPEN));
    for (const k of KEYS) cur[k] += (target[k] - cur[k]) * f;
  }

  return {
    // cues are in the clock's seconds. Calling it again with a longer list carries on smoothly.
    play(list, clockFn) { cues = list; clock = clockFn; last = null; at = 0; },
    stop() { cues = []; clock = null; last = null; },
    // loudness 0..1 (how loud the sound is right now) opens the mouth less for quiet moments.
    sample(dt, loudness = 1) {
      const now = clock ? clock() : 0;
      const from = last !== null && now >= last && now - last < 0.5 ? last : now - dt;
      if (clock) last = now;
      const n = Math.max(1, Math.ceil(dt / STEP));
      for (let i = 1; i <= n; i++) ease(clock ? cueAt(from + ((now - from) * i) / n) : REST, dt / n);
      const loud = 0.4 + 0.6 * Math.min(1, Math.max(0, loudness));
      const out = { level: 0 };
      for (const k of KEYS) { out[k] = cur[k] * loud; out.level += out[k]; }
      out.level = Math.min(1, out.level);
      return out;
    }
  };
}
