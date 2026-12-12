// A small movement of her whole body when she is clicked, picked up or put down: a hop or a tilt that swings
// out and settles. It moves the group she stands in, so it works for every model, also one without a skeleton.

const KICKS = {                       // how far up (metres) and to the side (radians) the swing starts out
  click: { y: 0.035, tilt: 0.02 },
  poked: { y: 0.02, tilt: 0.07 },
  lift: { y: 0.06, tilt: 0.05 },
  drop: { y: -0.05, tilt: 0.015 }
};
const SPEED = 9, FADE = 4, LENGTH = 1.9;   // swing (rad/s), how fast it dies down, seconds until it is over

export function createNudge() {
  let kicks = [];
  return {
    kick(kind) { if (KICKS[kind]) kicks = kicks.concat({ ...KICKS[kind], t: 0 }).slice(-2); },
    update(dt) {
      let y = 0, tilt = 0;
      for (const k of kicks) {
        k.t += dt;
        const swing = Math.sin(SPEED * k.t) * Math.exp(-FADE * k.t);
        y += k.y * swing;
        tilt += k.tilt * swing;
      }
      kicks = kicks.filter((k) => k.t < LENGTH);
      return { y, tilt };
    }
  };
}
