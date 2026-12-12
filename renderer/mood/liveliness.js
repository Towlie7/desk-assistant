// How often she moves while idle, by her mode. Works on the [gesture, weight] lists of pickArm and pickLeg.
const RESTLESS = ['pace', 'tap', 'legswing'];   // not in a calm mode
const FACTOR = { calm: 0.5, lively: 1.5 };

export function tuneGestures(options, gestures) {
  const factor = FACTOR[gestures];
  if (!factor) return options;
  const sum = (list) => list.reduce((s, [, w]) => s + w, 0);
  const moves = options.filter(([name]) => name !== 'none');
  const kept = gestures === 'calm' ? moves.filter(([name]) => !RESTLESS.includes(name)) : moves;
  if (!kept.length) return [['none', 1]];
  const chance = Math.min(0.95, factor * sum(moves) / sum(options));   // of a gesture instead of resting
  return [['none', sum(kept) * (1 - chance) / chance], ...kept];
}
