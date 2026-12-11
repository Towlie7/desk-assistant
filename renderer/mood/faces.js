// Her face for each mood: a mix of the standard VRM expressions (happy, angry, sad, relaxed, surprised)
// and, on VRoid models, the separate brow / eye / mouth shapes (Fcl_BRW_*, Fcl_EYE_*, Fcl_MTH_*), which
// registerMoodExpressions turns into expressions of their own. That is what makes looks like smug possible.
// `fallback` is used instead on models without those shapes; `blush` drives the drawn blush (blush.js).
// Values are tuned by screenshot (see the plan); keep them modest, they add up with talking and blinking.

export const FACES = {
  happy: { happy: 0.7, Fcl_EYE_Joy: 0.35, fallback: { happy: 0.7 } },   // eye smile stays while she talks
  // Her bangs cover her brows, so the eyes and mouth carry each look; brows are kept for other models.
  smug: { relaxed: 0.45, Fcl_EYE_Close: 0.32, Fcl_BRW_Angry: 0.15, Fcl_MTH_Fun: 0.35, fallback: { relaxed: 0.5 } },
  annoyed: { Fcl_BRW_Angry: 0.8, Fcl_EYE_Angry: 0.85, Fcl_MTH_Angry: 0.6, fallback: { angry: 0.6 } },
  flustered: { Fcl_BRW_Sorrow: 0.5, Fcl_EYE_Surprised: 0.25, Fcl_MTH_Sorrow: 0.3, Fcl_MTH_Surprised: 0.15, blush: 1, fallback: { surprised: 0.2, happy: 0.2 } },
  surprised: { surprised: 0.75 },
  thinking: { Fcl_BRW_Sorrow: 0.2, Fcl_EYE_Close: 0.18, Fcl_MTH_Neutral: 0.4, Fcl_MTH_Down: 0.2, fallback: { relaxed: 0.2 } },
  sad: { sad: 0.75, Fcl_EYE_Sorrow: 0.2, fallback: { sad: 0.75 } },
  curious: { Fcl_BRW_Surprised: 0.6, Fcl_EYE_Surprised: 0.35, Fcl_MTH_Up: 0.3, fallback: { surprised: 0.25 } }
};

const isMouth = (k) => k.startsWith('Fcl_MTH_') || k === 'happy';

// Expression values for the current mood weights. `mouthAmp` (0..1, how much she is talking) turns the
// mouth part of a mood down so it does not fight the vowel shapes; `has` lists the expressions this
// model has. Returns only the names this face needs; the caller adds them to its own values.
export function faceValues(weights, { mouthAmp = 0, has }) {
  const out = {};
  for (const [mood, w] of Object.entries(weights)) {
    const recipe = FACES[mood];
    if (!recipe || !(w > 0)) continue;
    const parts = Object.entries(recipe).filter(([k, v]) => typeof v === 'number' && k !== 'blush');
    const usable = parts.every(([k]) => has.has(k));
    const use = usable ? parts : Object.entries(recipe.fallback || {}).filter(([k]) => has.has(k));
    for (const [k, v] of use) out[k] = (out[k] || 0) + v * w * (isMouth(k) ? 1 - 0.6 * mouthAmp : 1);
  }
  for (const k of Object.keys(out)) out[k] = Math.min(1, Math.max(0, out[k]));
  return out;
}

export function faceBlush(weights) {
  let b = 0;
  for (const [mood, w] of Object.entries(weights)) b += (FACES[mood] && FACES[mood].blush || 0) * w;
  return Math.min(1, b);
}

// Registers every Fcl_BRW_* / Fcl_EYE_* / Fcl_MTH_* morph of a VRoid face as an expression named by
// that suffix. Call it before VRMUtils.combineMorphs, which keeps only morphs that some expression uses.
// `VRM` is the @pixiv/three-vrm namespace. `morphNames(mesh)` gives a mesh's morph names by index when
// three.js did not get them (VRoid keeps them where GLTFLoader does not look, so they load as "0", "1"...).
// Returns the names of all expressions the model now has.
export function registerMoodExpressions(vrm, VRM, morphNames = () => null) {
  const em = vrm.expressionManager;
  if (!em) return new Set();
  const found = new Map();   // suffix -> [{ mesh, index }]
  vrm.scene.traverse((o) => {
    if (!o.isMesh || !o.morphTargetDictionary) return;
    const names = morphNames(o);
    const entries = names ? names.map((n, i) => [n, i]) : Object.entries(o.morphTargetDictionary);
    for (const [name, index] of entries) {
      const m = /(Fcl_(?:BRW|EYE|MTH)_[A-Za-z0-9_]+)$/.exec(name);
      if (!m) continue;
      if (!found.has(m[1])) found.set(m[1], []);
      found.get(m[1]).push({ mesh: o, index });
    }
  });
  for (const [suffix, list] of found) {
    if (em.getExpression(suffix)) continue;
    const ex = new VRM.VRMExpression(suffix);
    // Meshes that share one morph index are bound together, as three-vrm does for multi-primitive meshes.
    const byIndex = new Map();
    for (const { mesh, index } of list) { if (!byIndex.has(index)) byIndex.set(index, []); byIndex.get(index).push(mesh); }
    for (const [index, primitives] of byIndex) ex.addBind(new VRM.VRMExpressionMorphTargetBind({ primitives, index, weight: 1 }));
    vrm.scene.add(ex);
    em.registerExpression(ex);
  }
  return new Set(em.expressions.map((e) => e.expressionName));
}
