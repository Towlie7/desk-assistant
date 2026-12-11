// Her mood over time: which mood she is in and how strongly, as weights that ease in and out, so her
// face and body blend between moods instead of snapping. `release` keeps the mood a little longer
// after she stops talking, then lets her drift back to neutral.

export const HOLD_AFTER_SPEECH = 2.5;   // seconds she keeps the mood after her last word
export const holdAfterReading = (length) => Math.min(10, 4 + 0.05 * length);   // voice off: time to read

export function createMoodDirector({ rateIn = 5, rateOut = 1.5 } = {}) {
  const weights = {};
  let target = 'neutral', releaseAt = Infinity;
  const d = {
    current: 'neutral',
    changedAt: 0,
    set(mood, t) {
      releaseAt = Infinity;
      if (mood !== target) { target = mood; d.current = mood; d.changedAt = t; }
    },
    release(t, seconds) { releaseAt = t + seconds; },
    clear() { releaseAt = Infinity; target = 'neutral'; d.current = 'neutral'; },
    update(t, dt) {
      if (t >= releaseAt) { d.clear(); }
      const kIn = 1 - Math.exp(-rateIn * dt), kOut = 1 - Math.exp(-rateOut * dt);
      if (target !== 'neutral') weights[target] = (weights[target] || 0) + (1 - (weights[target] || 0)) * kIn;
      let others = 0;
      for (const m of Object.keys(weights)) {
        if (m === target) continue;
        weights[m] -= weights[m] * kOut;
        if (weights[m] < 1e-4) delete weights[m]; else others += weights[m];
      }
      const own = weights[target] || 0;
      if (own + others > 1 && others > 0) {           // the rising mood takes its share from the others
        const k = (1 - own) / others;
        for (const m of Object.keys(weights)) if (m !== target) weights[m] *= k;
      }
      return { ...weights };
    }
  };
  return d;
}
