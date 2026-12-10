// Writes a small sample animation clip, models/animations/wave.vrma: she raises her right hand and waves.
// It only moves her right arm, so the rest of her keeps her own idle animation while it plays.
// Run with:  node scripts/make-sample-clip.js
//
// A .vrma file is a glTF binary with the VRMC_vrm_animation extension. Its skeleton is in a T-pose with no
// rest rotations, facing +Z (her right hand towards -X), so each keyframe is simply that bone's rotation.
const fs = require('fs');
const path = require('path');

const FPS = 30;
const LENGTH = 3.6;

// Quaternion helpers ([x, y, z, w]).
const axis = (ax, a) => { const s = Math.sin(a / 2); return [ax[0] * s, ax[1] * s, ax[2] * s, Math.cos(a / 2)]; };
const mul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]
];
const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1];
const smooth = (k) => { k = Math.min(1, Math.max(0, k)); return k * k * (3 - 2 * k); };
const mix = (a, b, k) => a + (b - a) * k;

// How far the arm is raised: 0 = hanging down, 1 = up and waving.
function raised(t) { return t < 0.7 ? smooth(t / 0.7) : t < 2.8 ? 1 : 1 - smooth((t - 2.8) / 0.8); }

function pose(t) {
  const r = raised(t);
  const wave = Math.sin((t - 0.7) * 2 * Math.PI * 1.6) * smooth((t - 0.6) / 0.3) * (1 - smooth((t - 2.6) / 0.3));
  return {
    // Upper arm: from hanging at her side (+1.25 about Z) to out to the side, a little above level and forward.
    rightUpperArm: mul(axis(Y, mix(0.1, 0.4, r)), axis(Z, mix(1.25, -0.15, r))),
    // Forearm: a slight bend when down, pointing up when raised, rocking side to side to wave.
    rightLowerArm: axis(Z, mix(0.15, -1.5, Math.pow(r, 0.7)) + 0.3 * wave * r),
    // Hand: follows the wave a touch behind, palm to the front.
    rightHand: mul(axis(Y, -0.25 * r), axis(Z, 0.22 * Math.sin((t - 0.85) * 2 * Math.PI * 1.6) * r)),
    rightShoulder: axis(Z, -0.06 * r)
  };
}

// Skeleton: name, parent, position relative to the parent (metres).
const SKELETON = [
  ['hips', null, [0, 0.9, 0]],
  ['spine', 'hips', [0, 0.1, 0]],
  ['chest', 'spine', [0, 0.15, 0]],
  ['neck', 'chest', [0, 0.25, 0]],
  ['head', 'neck', [0, 0.08, 0]],
  ['rightShoulder', 'chest', [-0.04, 0.2, 0]],
  ['rightUpperArm', 'rightShoulder', [-0.1, 0, 0]],
  ['rightLowerArm', 'rightUpperArm', [-0.24, 0, 0]],
  ['rightHand', 'rightLowerArm', [-0.22, 0, 0]],
  ['leftShoulder', 'chest', [0.04, 0.2, 0]],
  ['leftUpperArm', 'leftShoulder', [0.1, 0, 0]],
  ['leftLowerArm', 'leftUpperArm', [0.24, 0, 0]],
  ['leftHand', 'leftLowerArm', [0.22, 0, 0]],
  ['leftUpperLeg', 'hips', [0.08, -0.05, 0]],
  ['leftLowerLeg', 'leftUpperLeg', [0, -0.4, 0]],
  ['leftFoot', 'leftLowerLeg', [0, -0.4, 0]],
  ['rightUpperLeg', 'hips', [-0.08, -0.05, 0]],
  ['rightLowerLeg', 'rightUpperLeg', [0, -0.4, 0]],
  ['rightFoot', 'rightLowerLeg', [0, -0.4, 0]]
];
const ANIMATED = ['rightShoulder', 'rightUpperArm', 'rightLowerArm', 'rightHand'];

const index = Object.fromEntries(SKELETON.map(([name], i) => [name, i]));
const nodes = SKELETON.map(([name, , t]) => ({ name, translation: t }));
SKELETON.forEach(([name, parent]) => {
  if (parent) (nodes[index[parent]].children = nodes[index[parent]].children || []).push(index[name]);
});

// Keyframes.
const frames = Math.round(LENGTH * FPS) + 1;
const times = Array.from({ length: frames }, (_, i) => i / FPS);
const values = Object.fromEntries(ANIMATED.map((b) => [b, []]));
for (const t of times) {
  const p = pose(t);
  for (const b of ANIMATED) values[b].push(...p[b]);
}

// One binary buffer: the times, then each bone's rotations.
const chunks = [new Float32Array(times), ...ANIMATED.map((b) => new Float32Array(values[b]))];
const bufferViews = [], accessors = [];
let offset = 0;
chunks.forEach((arr, i) => {
  bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: arr.byteLength });
  const acc = { bufferView: i, componentType: 5126, count: frames, type: i === 0 ? 'SCALAR' : 'VEC4' };
  if (i === 0) { acc.min = [0]; acc.max = [times[times.length - 1]]; }
  accessors.push(acc);
  offset += arr.byteLength;
});
const bin = Buffer.concat(chunks.map((a) => Buffer.from(a.buffer)));

const json = {
  asset: { version: '2.0', generator: 'desk-assistant make-sample-clip.js' },
  extensionsUsed: ['VRMC_vrm_animation'],
  extensions: {
    VRMC_vrm_animation: {
      specVersion: '1.0',
      humanoid: { humanBones: Object.fromEntries(SKELETON.map(([name]) => [name, { node: index[name] }])) }
    }
  },
  scene: 0,
  scenes: [{ nodes: [index.hips] }],
  nodes,
  buffers: [{ byteLength: bin.length }],
  bufferViews,
  accessors,
  animations: [{
    name: 'wave',
    samplers: ANIMATED.map((_, i) => ({ input: 0, output: i + 1, interpolation: 'LINEAR' })),
    channels: ANIMATED.map((b, i) => ({ sampler: i, target: { node: index[b], path: 'rotation' } }))
  }]
};

// GLB container: header, JSON chunk (padded with spaces), BIN chunk (padded with zeros).
const pad = (buf, fill) => Buffer.concat([buf, Buffer.alloc((4 - (buf.length % 4)) % 4, fill)]);
const jsonBuf = pad(Buffer.from(JSON.stringify(json)), 0x20);
const binBuf = pad(bin, 0);
const header = Buffer.alloc(12);
header.writeUInt32LE(0x46546c67, 0);   // "glTF"
header.writeUInt32LE(2, 4);
header.writeUInt32LE(12 + 8 + jsonBuf.length + 8 + binBuf.length, 8);
const chunk = (type, data) => { const h = Buffer.alloc(8); h.writeUInt32LE(data.length, 0); h.writeUInt32LE(type, 4); return Buffer.concat([h, data]); };
const glb = Buffer.concat([header, chunk(0x4e4f534a, jsonBuf), chunk(0x004e4942, binBuf)]);

const out = path.join(__dirname, '..', 'models', 'animations', process.argv[2] === '--idle' ? 'idle' : '', 'wave.vrma');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, glb);
console.log('Wrote', out, `(${glb.length} bytes, ${LENGTH} s)`);
