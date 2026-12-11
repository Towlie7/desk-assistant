// Her body for each mood: which gesture she strikes (arm / leg, from the idle gestures in renderer.js,
// plus 'chin', a hand to the chin), how she holds her head and chest, a quick head move, where she looks,
// and a shrug. Posture values are radians, the same sense as postureTarget in renderer.js:
// lean + = chest up and back, headX + = chin up, headY + = turned to her left, headZ + = head towards
// her left shoulder. Gestures only play while "Idle animations" is on; posture and head always do.

export const MOOD_BODY = {
  neutral: {},
  happy: { arm: 'armswing', head: 'nod', posture: { headX: 0.03 } },
  smug: { arm: 'back', posture: { headX: 0.07, headZ: 0.04 } },
  annoyed: { arm: 'hips', leg: 'tap', head: 'shake', posture: { headX: 0.02 } },
  flustered: { arm: 'hair', gaze: 'away', posture: { headY: 0.14, headX: -0.06 } },
  surprised: { posture: { lean: 0.05, headX: 0.05 }, shrug: 0.5 },
  thinking: { arm: 'chin', gaze: 'up', posture: { headZ: 0.06, headX: 0.03 } },
  sad: { arm: 'front', posture: { headX: -0.12, lean: -0.03 } },
  curious: { head: 'tilt', posture: { lean: -0.04, headZ: 0.09 } }
};

export function moodPosture(weights) {
  const o = { lean: 0, headX: 0, headY: 0, headZ: 0 };
  for (const [mood, w] of Object.entries(weights)) {
    const p = MOOD_BODY[mood] && MOOD_BODY[mood].posture;
    if (!p) continue;
    for (const k of Object.keys(o)) o[k] += (p[k] || 0) * w;
  }
  return o;
}

export const HEAD_MOVE_LENGTH = { shake: 0.9, tilt: 2.4, nod: 0.5 };
const bump = (x) => (x <= 0 || x >= 1 ? 0 : Math.sin(Math.PI * x));   // 0 -> 1 -> 0

// A short head move `k` seconds after it started: { x: chin up/down, y: turn, z: tip }, in radians.
export function headMove(kind, k) {
  const len = HEAD_MOVE_LENGTH[kind];
  const zero = { x: 0, y: 0, z: 0 };
  if (!len || k <= 0 || k >= len) return zero;
  const u = k / len;
  if (kind === 'shake') return { x: 0, y: 0.12 * Math.sin(u * Math.PI * 4) * bump(u), z: 0 };   // two turns each way, easing in and out
  if (kind === 'nod') return { x: -0.09 * bump(u), y: 0, z: 0 };
  if (kind === 'tilt') return { x: 0, y: 0, z: 0.1 * Math.min(1, 4 * bump(u)) };                 // tips in, holds, comes back
  return zero;
}
