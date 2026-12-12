import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as VRMNS from '@pixiv/three-vrm';
import { HAIR_TUNE, COAT_PAD, HIPS_HAND_PAD, SWING_BEAT, HAIR_PUSH, HAIR_PUSH_RANGE, HAND_PHYSICS,
  PACE_RANGE, PACE_HIP_SWING, PACE_STEP_RATE, LIVELINESS, DRINK_EVERY, DRINK_TUNE, CAN_LOOK, GRIP_CURL, MAX_FPS,
  INSPECT_EVERY, METER_TUNE, CHIN_TUNE } from './tuning.js';
import { ClipPlayer, clipName } from './clips.js';
import { ArmKeepOut } from './keepout.js';
import * as chrome from './chrome.js';
import { createListener } from './voice/listener.js';
import { createSendQueue } from './voice/queue.js';
import { parseReply, createTagStripper } from './mood/tags.js';
import { guessMood } from './mood/guess.js';
import { tuneGestures } from './mood/liveliness.js';
import { chooseVoice } from './speech/voice-choice.js';
import { createSectionSpeaker } from './mood/speaker.js';
import { createSpeechEngine } from './speech/engine.js';
import { createNaturalSynth } from './speech/natural.js';
import { createRouter } from './speech/router.js';
import { createAudio } from './speech/audio.js';
import { createMouth } from './speech/mouth.js';
import { createWindowsMouth } from './speech/windows-mouth.js';
import { createMoodDirector, holdAfterReading, HOLD_AFTER_SPEECH } from './mood/director.js';
import { faceValues, faceBlush, registerMoodExpressions } from './mood/faces.js';
import { createBlush } from './mood/blush.js';
import { MOOD_BODY, moodPosture, headMove } from './mood/body.js';
import { createBubble } from './reactions/bubble.js';
import { createNudge } from './reactions/nudge.js';
const { VRMLoaderPlugin, VRMUtils } = VRMNS;

const $ = (id) => document.getElementById(id);
const stage = $('stage');

let settings = await window.api.getSettings();
chrome.applyTheme(settings.theme);
let state = 'idle'; // 'idle' | 'thinking' | 'talking'
let look = { x: 0, y: 0 };            // where she is looking now (smoothed every frame)
const lookTarget = { x: 0, y: 0 };   // where the cursor says to look
let busy = false;
let drag = null;                       // set while she is being dragged
const hover = { x: 0, y: 0, dirty: false, overPanel: false };   // where the mouse is, for click-through
let clickThrough = null;               // are mouse clicks currently passing through the window?
const pickBuf = new Uint8Array(24 * 24 * 4);
const nudge = createNudge();           // a small hop or tilt when she is clicked or picked up

// ---------------------------------------------------------------- 3D scene
const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
renderer.setPixelRatio(window.devicePixelRatio);
renderer.outputColorSpace = THREE.SRGBColorSpace;
stage.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
scene.add(new THREE.HemisphereLight(0xffffff, 0x8a93aa, 1.7));
const key = new THREE.DirectionalLight(0xffffff, 2.2);
key.position.set(1.5, 2.5, 3);
scene.add(key);

const pivot = new THREE.Group();
scene.add(pivot);

let mixer = null;
let vrm = null;
let headBone = null;
let headBase = new THREE.Quaternion();
const morphs = { blink: [], mouth: [] };   // [influences array, index] pairs on a plain (non-VRM) model

// The window grows with the size setting, so the avatar area grows with it.
function applyScale(k) {
  document.documentElement.style.setProperty('--stage-h', Math.round(420 * k) + 'px');
}

function applyFraming() {
  if (settings.framing === 'upper') {
    camera.position.set(0, 0.55, 2.7);
    camera.lookAt(0, 0.55, 0);
  } else {
    camera.position.set(0, 0, 5);
    camera.lookAt(0, 0, 0);
  }
}

function resize() {
  const w = stage.clientWidth, h = stage.clientHeight;
  renderer.setPixelRatio(window.devicePixelRatio);   // monitors can have different scaling
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(stage);
// Moving to a monitor with different scaling changes devicePixelRatio without changing her size, so watch for it.
(function watchPixelRatio() {
  const mq = window.matchMedia('(resolution: ' + window.devicePixelRatio + 'dppx)');
  mq.addEventListener('change', () => { resize(); watchPixelRatio(); }, { once: true });
})();

function addFallback() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.SphereGeometry(0.7, 32, 24),
    new THREE.MeshStandardMaterial({ color: 0xd1505b, roughness: 0.5 })
  );
  g.add(body);
  const eyeGeo = new THREE.SphereGeometry(0.09, 16, 12);
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x151821 });
  for (const x of [-0.25, 0.25]) {
    const eye = new THREE.Mesh(eyeGeo, eyeMat);
    eye.position.set(x, 0.1, 0.62);
    g.add(eye);
  }
  pivot.add(g);
}

function setupModel(root, gltfClips) {
  if (vrm) VRMUtils.rotateVRM0(vrm); // VRM 0.x models face backwards by default
  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const s = 2 / (size.y || 1);
  root.scale.setScalar(s);
  modelScale = s;
  root.position.set(-center.x * s, -center.y * s, -center.z * s);
  pivot.add(root);

  if (vrm) {
    for (const b of VRMNS.VRMHumanBoneList) bones[b] = vrm.humanoid.getNormalizedBoneNode(b);   // looked up once, used every frame
    relaxPose(); setupLegs(); setupGestures(); setupHandColliders(); setupHairPush(); setupProp(); setupMeter(); if (vrm.lookAt) vrm.lookAt.target = gaze;
    blush = moodFaceNames.has('Fcl_EYE_Close') ? createBlush(vrm) : null;   // VRoid faces only: placed for their proportions
    clips = new ClipPlayer(vrm);
    keepOut = new ArmKeepOut(vrm);
    refreshClips();
  }
  root.traverse((o) => {
    if (!vrm && o.isBone && !headBone && /head/i.test(o.name) && !/end|top|tip/i.test(o.name)) {
      headBone = o;
      headBase.copy(o.quaternion);
    }
    if (!vrm && o.isMesh && o.morphTargetDictionary) {
      for (const [name, idx] of Object.entries(o.morphTargetDictionary)) {
        if (BLINK.test(name)) morphs.blink.push([o.morphTargetInfluences, idx]);
        if (MOUTH.test(name)) morphs.mouth.push([o.morphTargetInfluences, idx]);
      }
    }
  });

  if (!vrm && gltfClips && gltfClips.length) {   // a plain .glb/.gltf model plays its own first animation
    mixer = new THREE.AnimationMixer(root);
    mixer.clipAction(gltfClips[0]).play();
  }
}

// VRoid models are exported in a T-pose: lower the arms to a relaxed stance.
// The rotation direction differs between rigs, so test both and keep whichever lowers the hand.
function relaxPose() {
  const h = vrm.humanoid;
  const node = (n) => h.getNormalizedBoneNode(n);
  const handY = (n) => {
    pivot.updateMatrixWorld(true);
    return node(n).getWorldPosition(new THREE.Vector3()).y;
  };
  for (const side of ['left', 'right']) {
    const upper = node(side + 'UpperArm');
    const lower = node(side + 'LowerArm');
    if (!upper || !node(side + 'Hand')) continue;
    upper.rotation.set(0, 0, -1.3);
    const a = handY(side + 'Hand');
    upper.rotation.set(0, 0, 1.3);
    const b = handY(side + 'Hand');
    const sign = a < b ? -1 : 1;
    armPose[side] = { sign };
    upper.rotation.set(0, 0, sign * 1.3);
    if (lower) lower.rotation.set(0, 0, sign * 0.15);

    // Relaxed, slightly curled fingers (the per-frame animation takes over from here).
    for (const [finger, amounts] of Object.entries(FINGER_AMOUNTS)) {
      ['Proximal', 'Intermediate', 'Distal'].forEach((seg, i) => {
        const n = node(side + finger + seg);
        if (n) n.rotation.set(0, 0, sign * amounts[i]);
      });
    }
  }
}

// Measure the legs once so we can pose them naturally every frame.
function setupLegs() {
  const h = vrm.humanoid;
  const n = (b) => h.getNormalizedBoneNode(b);
  const hips = n('hips');
  if (hips) hipsBaseY = hips.position.y;
  for (const side of ['left', 'right']) {
    const upper = n(side + 'UpperLeg'), lower = n(side + 'LowerLeg'), foot = n(side + 'Foot');
    if (upper && lower && foot) {
      legRig[side] = { upper, lower, foot, thigh: lower.position.length(), shin: foot.position.length() };
    }
  }
}

// Poses for the gestures are solved from her own skeleton: for each pose we pick a target
// for the hand (hip, lower back, cheek...) and search for the arm angles that reach it.
// That way it works for any VRM model and does not depend on guessing rotation axes.
let rngSeed = 20260101;
const rnd = () => (rngSeed = (rngSeed * 1664525 + 1013904223) >>> 0) / 4294967296;

function optimize(cost, lim, start) {
  const keys = Object.keys(lim);
  const clampK = (k, v) => Math.min(lim[k][1], Math.max(lim[k][0], v));
  let best = null, bestC = Infinity;
  for (let r = 0; r < 8; r++) {
    let p = {};
    for (const k of keys) p[k] = r === 0 ? start[k] : lim[k][0] + rnd() * (lim[k][1] - lim[k][0]);
    let c = cost(p), step = 0.5;
    for (let it = 0; it < 160 && step > 0.008; it++) {
      let improved = false;
      for (const k of keys) {
        for (const d of [step, -step]) {
          const q = { ...p, [k]: clampK(k, p[k] + d) };
          const qc = cost(q);
          if (qc < c) { p = q; c = qc; improved = true; }
        }
      }
      if (!improved) step *= 0.6;
    }
    if (c < bestC) { best = p; bestC = c; }
  }
  return { p: best, cost: bestC };
}

// Second way for the hands to move the hair, independent of collisions: while a hand moves close to
// a hair strand, that strand is pushed in the direction the hand is travelling.
// (Strength and range are set in tuning.js.)
const hairJoints = [];
const handPush = { left: { pos: new THREE.Vector3(), vel: new THREE.Vector3(), ok: false },
                   right: { pos: new THREE.Vector3(), vel: new THREE.Vector3(), ok: false } };
let hairPushLogged = false;

function setupHairPush() {
  try {
    const mgr = vrm.springBoneManager;
    const joints = mgr && mgr.joints ? Array.from(mgr.joints) : [];
    for (const joint of joints) {
      const st = joint.settings;
      if (!st || !st.gravityDir) continue;
      hairJoints.push({ joint, power: st.gravityPower, dir: st.gravityDir.clone(), pushed: false });
    }
    const sample = hairJoints[0];
    console.log('[hair] push ready for', hairJoints.length, 'joints; sample settings:',
      sample ? JSON.stringify({ stiffness: sample.joint.settings.stiffness, gravityPower: sample.power,
        dragForce: sample.joint.settings.dragForce, hitRadius: sample.joint.settings.hitRadius }) : 'none');
  } catch (err) {
    console.error('[hair] push setup failed', err);
  }
}

// Positions come from the world matrices of the last frame drawn (one frame old is plenty here), which is far
// cheaper than getWorldPosition: that walks up the whole bone chain again for every one of the hair joints.
const _jp = new THREE.Vector3(), _hp = new THREE.Vector3(), _mp = new THREE.Vector3(), _dir = new THREE.Vector3();
function pushHair(dt) {
  if (!HAIR_PUSH || !hairJoints.length || dt <= 0) return;
  for (const side of ['left', 'right']) {
    const hand = bones[side + 'Hand'], knuckle = bones[side + 'MiddleProximal'];
    const hpush = handPush[side];
    if (!hand) { hpush.ok = false; continue; }
    _hp.setFromMatrixPosition(hand.matrixWorld);
    if (knuckle) { _mp.setFromMatrixPosition(knuckle.matrixWorld); _hp.add(_mp).multiplyScalar(0.5); }
    if (hpush.ok) {
      _dir.copy(_hp).sub(hpush.pos).divideScalar(dt);                 // velocity
      hpush.vel.lerp(_dir, 0.35);                                      // smoothed
    }
    hpush.pos.copy(_hp);
    hpush.ok = true;
  }
  let active = false;
  for (const h of hairJoints) {
    _jp.setFromMatrixPosition(h.joint.bone.matrixWorld);
    let best = 0, bestSide = null;
    for (const side of ['left', 'right']) {
      const hp = handPush[side];
      if (!hp.ok) continue;
      const infl = Math.max(0, 1 - _jp.distanceTo(hp.pos) / HAIR_PUSH_RANGE);
      if (infl > best) { best = infl; bestSide = side; }
    }
    const st = h.joint.settings;
    const speed = bestSide ? handPush[bestSide].vel.length() : 0;
    if (best > 0.02 && speed > 0.05) {
      _dir.copy(handPush[bestSide].vel).normalize();
      st.gravityDir.copy(_dir);
      st.gravityPower = h.power * (1 - best) + best * Math.min(speed, 1.5) * HAIR_PUSH;
      h.pushed = true;
      active = true;
    } else if (h.pushed) {
      st.gravityDir.copy(h.dir);
      st.gravityPower = h.power;
      h.pushed = false;
    }
  }
  if (active && !hairPushLogged) { hairPushLogged = true; console.log('[hair] a hand is pushing hair strands'); }
}

// Gives each hand a couple of invisible spheres that the hair physics collides with,
// so the hair is moved by the hand while she brushes it back.
function setupHandColliders() {
  if (!HAND_PHYSICS) return;
  try {
    const { VRMSpringBoneCollider, VRMSpringBoneColliderShapeSphere } = VRMNS;
    const mgr = vrm.springBoneManager;
    const joints = mgr && mgr.joints ? Array.from(mgr.joints) : [];
    if (!VRMSpringBoneCollider || !VRMSpringBoneColliderShapeSphere) {
      console.warn('[hair] this version of three-vrm has no spring bone colliders');
      return;
    }
    if (!joints.length) { console.warn('[hair] this model has no hair physics to push'); return; }
    const groups = [];
    for (const side of ['left', 'right']) {
      const hand = vrm.humanoid.getRawBoneNode(side + 'Hand');
      if (!hand) continue;
      const knuckle = vrm.humanoid.getRawBoneNode(side + 'MiddleProximal');
      const along = knuckle ? knuckle.position.clone() : new THREE.Vector3(0.05, 0, 0);
      const colliders = [];
      for (const [k, radius] of [[0.4, 0.045], [1.5, 0.035]]) {   // palm, then the fingers
        const shape = new VRMSpringBoneColliderShapeSphere({ radius, offset: along.clone().multiplyScalar(k) });
        const collider = new VRMSpringBoneCollider(shape);
        hand.add(collider);
        colliders.push(collider);
      }
      groups.push({ colliders, name: side + 'HandPush' });
    }
    for (const joint of joints) joint.colliderGroups = [...(joint.colliderGroups || []), ...groups];
    console.log('[hair] hands can now push', joints.length, 'hair/cloth physics joints');
  } catch (err) {
    console.error('[hair] could not add hand colliders', err);
  }
}

// How far each finger joint bends (radians) when she wraps her hand round the can: knuckle, middle joint, tip.
const GRIP_ANGLES = { Index: [0.95, 1.2, 0.8], Middle: [1.05, 1.25, 0.85], Ring: [1.1, 1.25, 0.85], Little: [1.15, 1.2, 0.8] };

const FINGER_AMOUNTS = {
  Index: [0.2, 0.3, 0.15],
  Middle: [0.25, 0.35, 0.2],
  Ring: [0.3, 0.4, 0.2],
  Little: [0.35, 0.4, 0.2]
};

function setupGestures() {
  const started = performance.now();
  try {
    const h = vrm.humanoid;
    const n = (b) => h.getNormalizedBoneNode(b);
    const V3 = THREE.Vector3;
    const wp = (b) => n(b).getWorldPosition(new V3());
    for (const side of ['left', 'right']) {
      if (!armPose[side] || !n(side + 'UpperArm') || !n(side + 'LowerArm') || !n(side + 'Hand')) {
        throw new Error('arm bones missing');
      }
    }

    // Where the can sits in her hand, so poses can aim the can's rim (not the wrist) at her lips.
    const grip = canGripFrame();
    gestureData.grip = grip;

    // Finger bones, for the curl and fidget animation.
    for (const side of ['left', 'right']) {
      fingerRig[side] = [];
      Object.entries(FINGER_AMOUNTS).forEach(([finger, amounts], idx) => {
        ['Proximal', 'Intermediate', 'Distal'].forEach((seg, i) => {
          const nd = n(side + finger + seg);
          if (nd) fingerRig[side].push({ nd, amt: amounts[i], idx, grip: GRIP_ANGLES[finger][i] });
        });
      });
    }

    // Body frame measured from the skeleton itself.
    const hipsP = wp('hips'), headP = wp('head');
    const lat = wp('leftUpperArm').sub(wp('rightUpperArm')); // points toward her left
    const halfSh = lat.length() / 2;
    lat.normalize();
    const U = new V3(0, 1, 0);
    const F = lat.clone().cross(U).normalize();               // her front
    const torso = Math.max(0.2, wp(n('chest') ? 'chest' : 'spine').y - hipsP.y);

    // Which way does the elbow bend forward? Try it and see where the hand goes.
    for (const side of ['left', 'right']) {
      const up = n(side + 'UpperArm'), lo = n(side + 'LowerArm'), hand = n(side + 'Hand');
      up.rotation.set(0, 0, armPose[side].sign * 1.3);
      lo.rotation.set(0, 0, 0);
      const p0 = hand.getWorldPosition(new V3());
      lo.rotation.set(0, 0.8, 0);
      const p1 = hand.getWorldPosition(new V3());
      gestureData.elbowSign[side] = p1.sub(p0).dot(F) > 0 ? 1 : -1;
      // Which way of turning the upper arm swings the hand forward (for the arm swing)?
      lo.rotation.set(0, 0, 0);
      up.rotation.set(0.3, 0, armPose[side].sign * 1.3);
      const p2 = hand.getWorldPosition(new V3());
      gestureData.fwdSign[side] = p2.sub(p0).dot(F) > 0 ? 1 : -1;
      up.rotation.set(0, 0, armPose[side].sign * 1.3);
      // Which way of turning the shoulder (collarbone) lifts it? Shoulders rise as an arm goes up.
      const sh = n(side + 'Shoulder');
      if (sh) {
        const y0 = wp(side + 'UpperArm').y;
        sh.rotation.set(0, 0, 0.1);
        gestureData.shrugSign[side] = wp(side + 'UpperArm').y > y0 ? 1 : -1;
        sh.rotation.set(0, 0, 0);
      }
    }

    // Which way lifts the toes? (for foot tapping)
    for (const side of ['left', 'right']) {
      const foot = legRig[side] && legRig[side].foot, toes = n(side + 'Toes');
      if (!foot || !toes) continue;
      foot.rotation.set(0, 0, 0);
      const y0 = toes.getWorldPosition(new V3()).y;
      foot.rotation.set(0.3, 0, 0);
      const y1 = toes.getWorldPosition(new V3()).y;
      gestureData.toeSign[side] = y1 > y0 ? 1 : -1;
      foot.rotation.set(0, 0, 0);
    }

    // Rough keep-out volumes so hands and forearms stay outside her coat and her head/hair.
    // Measure the jacket from her actual mesh (hip to waist height) so the keep-out zone matches it.
    const measureCoat = () => {
      const bandLo = hipsP.y, bandHi = hipsP.y + torso * 0.7;
      const v = new V3();
      let w = 0, dF = 0, dB = 0, count = 0;
      vrm.scene.updateMatrixWorld(true);
      vrm.scene.traverse((o) => {
        if (!o.isMesh || !o.geometry || !o.geometry.attributes.position) return;
        // Hair and face meshes would make the jacket look thicker than it is, so leave them out.
        const label = (o.name || '') + ' ' + [].concat(o.material || []).map((m) => m.name).join(' ');
        if (/hair|bang|face|eye|brow|lash|mouth|head/i.test(label)) return;
        const pos = o.geometry.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
          if (v.y < bandLo || v.y > bandHi) continue;
          v.sub(hipsP);
          const l = Math.abs(v.dot(lat)), f = v.dot(F);
          if (Math.abs(f) < 0.1 && l > w) w = l;     // widest point at the sides
          if (l < 0.06) { if (f > dF) dF = f; if (-f > dB) dB = -f; }   // front and back of the jacket
          count++;
        }
      });
      return count > 50 ? { w, dF, dB } : null;
    };
    const coat = measureCoat();
    const okCoat = coat && coat.w > 0.05 && coat.w < halfSh * 2.2 &&
      coat.dF > 0.04 && coat.dF < halfSh * 2 && coat.dB > 0.03 && coat.dB < halfSh * 1.6;
    const rw = okCoat ? coat.w + COAT_PAD : halfSh * 1.15;     // coat half-width
    const rdF = okCoat ? coat.dF + COAT_PAD : halfSh * 0.85;   // how far the coat sticks out at the front
    const rdB = okCoat ? coat.dB + COAT_PAD : halfSh * 0.7;    // ...and at the back
    console.log('[gestures] coat', okCoat ? 'measured' : 'estimated', 'half-width', rw.toFixed(3),
      'front', rdF.toFixed(3), 'back', rdB.toFixed(3));
    const yLo = hipsP.y - 0.55;
    const yHi = wp(n('chest') ? 'chest' : 'spine').y + 0.1;
    const headC = headP.clone().addScaledVector(U, 0.11);
    const q = new V3();
    const keepOut = (pt, pad = 1, head = true) => {
      let c = 0;
      q.copy(pt).sub(hipsP);
      if (pt.y > yLo && pt.y < yHi) {
        const fq = q.dot(F);
        const e = Math.hypot(q.dot(lat) / rw, fq / (fq >= 0 ? rdF : rdB));
        if (e < pad) c += (pad - e) ** 2;
      }
      if (head) {
        q.copy(pt).sub(headC);
        const d = Math.hypot(q.dot(lat) / 0.15, q.dot(F) / 0.13, q.dot(U) / 0.2); // head plus hair
        if (d < 1) c += (1 - d) ** 2;
      }
      return c;
    };

    // o.orient: which way the fingers and palm should face, o.wrist: allow the wrist to bend to get there,
    // o.elbowMin: smallest elbow bend, o.elbowMaxY: highest the elbow may go above the shoulder,
    // o.elbowDrop: how far the elbow must hang below the shoulder (as a fraction of the upper arm, 1 = straight down),
    // o.minElbowFront: how far behind her body the elbow may go.
    const solveArm = (side, target, o = {}) => {
      const s = armPose[side].sign, es = gestureData.elbowSign[side];
      const up = n(side + 'UpperArm'), lo = n(side + 'LowerArm'), hand = n(side + 'Hand');
      // Solve with the shoulder already lifted as it will be in the pose, so the hand still lands on target.
      const shB = n(side + 'Shoulder'), shrug = o.shrug || 0;
      if (shB) shB.rotation.set(0, 0, gestureData.shrugSign[side] * shrug);
      const tipNode = n(side + 'MiddleDistal') || n(side + 'MiddleIntermediate');
      const midP = n(side + 'MiddleProximal'), idxP = n(side + 'IndexProximal'), litP = n(side + 'LittleProximal');
      const shoulderY = wp(side + 'UpperArm').y;
      const upperLen = wp(side + 'UpperArm').distanceTo(wp(side + 'LowerArm'));
      const out = side === 'left' ? lat : lat.clone().negate();
      const lim = {
        fwd: [-1.1, 1.4], twist: [-1.9, 1.9], lower: [0.25, 1.5], elbow: [o.elbowMin || 0.1, 2.5],
        wx: o.wrist ? [-1.6, 1.6] : [0, 0], wy: o.wrist ? [-1.0, 1.0] : [0, 0], wz: o.wrist ? [-0.6, 0.6] : [0, 0]
      };
      const hp = new V3(), ep = new V3(), mid = new V3(), rimV = new V3();
      const mp = new V3(), ip = new V3(), lq = new V3(), dv = new V3(), av = new V3(), pn = new V3();
      const kp = new V3(), tq = new V3(), th = new V3();
      const thumbNode = n(side + 'ThumbDistal');
      // Hand frame: dv = direction the fingers point, pn = direction the palm faces.
      let palmSgn = 1;
      // Positions are read straight from the world matrices, which pose() brings up to date once per try:
      // getWorldPosition would walk the whole chain up to the scene again for every point.
      const at = (node, v) => v.setFromMatrixPosition(node.matrixWorld);
      up.parent.updateWorldMatrix(true, false);
      const pose = () => up.updateWorldMatrix(false, true);
      const handFrame = () => {
        at(midP, mp); at(idxP, ip); at(litP, lq);
        dv.copy(mp).sub(hp).normalize();
        av.copy(lq).sub(ip).normalize();
        pn.copy(dv).cross(av).normalize().multiplyScalar(palmSgn);
      };
      const useOrient = !!((o.orient || o.canUp) && midP && idxP && litP);
      const hk = o.headKeepOut !== false;     // sipping brings the hand right up to her face, so that pose switches the check off
      if (useOrient) {
        // With the arm hanging, her palm faces her thigh: use that to find which way the palm normal points.
        up.rotation.set(0, 0, s * 1.3); lo.rotation.set(0, 0, 0); hand.rotation.set(0, 0, 0);
        pose();
        at(hand, hp);
        handFrame();
        palmSgn = pn.dot(out) < 0 ? 1 : -1;
      }
      const cost = (p) => {
        up.rotation.set(p.fwd, p.twist, s * p.lower);
        lo.rotation.set(0, es * p.elbow, 0);
        hand.rotation.set(p.wx, p.wy, p.wz);
        pose();
        at(hand, hp);
        at(lo, ep);
        let c = hp.distanceToSquared(target) * 400 * (o.handWeight !== undefined ? o.handWeight : 1);
        if (o.rim && grip) { rimV.copy(grip.rim).applyMatrix4(hand.matrixWorld); c += 500 * rimV.distanceToSquared(o.rim); }   // the can's rim
        mid.copy(ep).add(hp).multiplyScalar(0.5);
        const pad = o.handPad !== undefined ? o.handPad : 1.06;   // how far outside the coat the hand must stay
        c += 300 * (keepOut(ep, 1, hk) + keepOut(mid, 1, hk) + keepOut(hp, pad, hk));
        // The palm and fingers have size too, so keep the knuckles and fingertips out of the body as well.
        if (midP && tipNode) {
          at(midP, kp);
          at(tipNode, tq);
          tq.sub(kp).multiplyScalar(1.5).add(kp);                    // estimated fingertip
          c += 300 * (keepOut(kp, pad, hk) + keepOut(tq, pad - 0.02, hk));
          if (thumbNode) { at(thumbNode, th); c += 300 * keepOut(th, pad - 0.02, hk); }
        }
        if (useOrient) {
          handFrame();
          if (o.orient) c += 4 * (1 - dv.dot(o.orient.dir)) + 3 * (1 - pn.dot(o.orient.palm));
          if (o.canUp) c += 5 * (1 - av.copy(ip).sub(lq).normalize().dot(o.canUp));   // which way the held can points
        }
        if (o.elbowMaxY !== undefined && ep.y > shoulderY + o.elbowMaxY) c += (ep.y - shoulderY - o.elbowMaxY) ** 2 * 400;
        if (o.elbowDrop !== undefined) {
          const limit = shoulderY - o.elbowDrop * upperLen;
          if (ep.y > limit) c += (ep.y - limit) ** 2 * 400;
        }
        ep.sub(hipsP);
        const eo = ep.dot(out);
        if (o.minElbowOut !== undefined && eo < o.minElbowOut) c += (o.minElbowOut - eo) ** 2 * 400;
        if (o.maxElbowOut !== undefined && eo > o.maxElbowOut) c += (eo - o.maxElbowOut) ** 2 * 400;
        if (o.maxElbowFront !== undefined) {
          const ef = ep.dot(F);
          if (ef > o.maxElbowFront) c += (ef - o.maxElbowFront) ** 2 * 400;
        }
        if (o.minElbowFront !== undefined) {
          const ef = ep.dot(F);
          if (ef < o.minElbowFront) c += (o.minElbowFront - ef) ** 2 * 400;
        }
        return c + 0.01 * p.twist * p.twist + 0.005 * p.fwd * p.fwd + 0.02 * (p.wx * p.wx + p.wy * p.wy + p.wz * p.wz);
      };
      const res = optimize(cost, lim, { fwd: 0, twist: 0, lower: 1.2, elbow: Math.max(0.8, o.elbowMin || 0), wx: 0, wy: 0, wz: 0 });
      up.rotation.set(0, 0, s * 1.3);
      lo.rotation.set(0, 0, 0);
      hand.rotation.set(0, 0, 0);
      if (shB) shB.rotation.set(0, 0, 0);
      res.p.shrug = shB ? shrug : 0;
      return res;
    };

    const poses = { rest: {}, hips: {}, back: {}, front: {}, chin: {}, chinHold: {}, hairA: {}, hairB: {}, hairC: {}, drinkPocket: {}, drinkHold: {}, drinkSipA: {}, drinkSipB: {} };
    const restMiss = {};
    const report = [];
    for (const side of ['left', 'right']) {
      const out = side === 'left' ? lat : lat.clone().negate();
      const at = (base, o, u, f) => base.clone().addScaledVector(out, o).addScaledVector(U, u).addScaledVector(F, f);
      const hipsT = at(hipsP, rw - COAT_PAD, torso * 0.30, rdF * 0.3);   // on the jacket surface, not floating beside it
      // Hair brush path, following the curve of her head: front of the temple -> over the side -> behind the ear.
      const hairAT = at(headP, HAIR_TUNE.side * 0.76, HAIR_TUNE.height + 0.01, HAIR_TUNE.front);
      const hairCT = at(headP, HAIR_TUNE.side * 1.03, HAIR_TUNE.height + 0.01, 0.03);
      const hairBT = at(headP, HAIR_TUNE.side, HAIR_TUNE.height - 0.01, -HAIR_TUNE.back);
      const mk = (fw, up, palmOut, palmF) => ({
        dir: F.clone().multiplyScalar(fw).addScaledVector(U, up).normalize(),
        palm: out.clone().multiplyScalar(palmOut).addScaledVector(F, palmF).normalize()
      });
      // Hands on hips: palm against the hip, fingers wrapping forward and down, thumb behind.
      const hipsOrient = {
        dir: F.clone().multiplyScalar(0.55).addScaledVector(U, -0.6).addScaledVector(out, -0.25).normalize(),
        palm: out.clone().negate().addScaledVector(F, -0.1).normalize()
      };
      // Clasped hands behind her: fingers hanging down and tilted in, palms toward her back.
      const backOrient = {
        dir: U.clone().multiplyScalar(-0.85).addScaledVector(out, -0.25).normalize(),
        palm: F.clone()
      };
      const hairBase = { minElbowOut: halfSh * 1.0, elbowMin: 1.4, elbowMaxY: 0.05, wrist: true, shrug: 0.13 };
      // Standing at rest: arms hanging close to the coat with soft elbows, fingers down and palms toward her thighs.
      const shoulderP = wp(side + 'UpperArm');
      const armLen = shoulderP.distanceTo(wp(side + 'LowerArm')) + wp(side + 'LowerArm').distanceTo(wp(side + 'Hand'));
      const restT = at(hipsP, rw + 0.015, shoulderP.y - armLen * 0.95 - hipsP.y, 0.015);
      const restOrient = {
        dir: U.clone().multiplyScalar(-0.97).addScaledVector(F, 0.12).normalize(),
        palm: out.clone().multiplyScalar(-0.9).addScaledVector(F, -0.3).normalize()
      };
      const jobs = {
        rest: [restT, { elbowMin: 0.12, elbowDrop: 0.85, wrist: true, handWeight: 0.5, handPad: 1.04, orient: restOrient }],
        hips: [hipsT, { minElbowOut: halfSh * 1.4, wrist: true, handPad: HIPS_HAND_PAD, orient: hipsOrient, shrug: 0.04 }],
        // Hands hanging low behind her, loosely together, with the arms relaxed: the elbows hang almost straight
        // down close to her sides (not out or up) and only a little behind her.
        back: [at(hipsP, 0.03, torso * 0.08, -(rdB + 0.015)), {
          minElbowOut: halfSh * 0.9, maxElbowOut: halfSh * 1.1, maxElbowFront: 0, minElbowFront: -0.07,
          elbowMin: 0.2, elbowDrop: 0.9, wrist: true, orient: backOrient, shrug: -0.03   // shoulders drawn down and back
        }],
        front: [at(hipsP, 0.085, torso * 0.65, rdF + 0.07), { minElbowOut: halfSh * 0.95, shrug: 0.02 }],
        // Thinking: one hand at her chin, fingers curled under it, the elbow resting on the other forearm,
        // which lies across her waist (chinHold).
        chin: [at(headP, 0.0, CHIN_TUNE.up, CHIN_TUNE.forward), {
          wrist: true, elbowMin: 1.7, headKeepOut: false, handWeight: 1, minElbowOut: halfSh * 0.35, maxElbowOut: halfSh * 1.0,
          orient: { dir: U.clone().multiplyScalar(0.9).addScaledVector(out, -0.3).addScaledVector(F, -0.1).normalize(),
            palm: F.clone().negate().addScaledVector(out, -0.35).normalize() }, shrug: 0.06 }],
        chinHold: [at(hipsP, -halfSh * 0.55, torso * 0.62, rdF + 0.05), {
          minElbowOut: halfSh * 0.9, maxElbowOut: halfSh * 1.25, elbowMin: 1.5, wrist: true,
          orient: { dir: out.clone().negate().addScaledVector(U, 0.1).normalize(), palm: U.clone().negate().addScaledVector(F, -0.5).normalize() } }],
        hairA: [hairAT, { ...hairBase, orient: mk(-0.3, 0.8, -0.5, -0.7) }],  // fingers up, palm turned back toward the hair
        hairC: [hairCT, { ...hairBase, orient: mk(-0.5, 0.6, -1, 0) }],
        hairB: [hairBT, { ...hairBase, orient: mk(-0.8, 0.4, -1, 0) }]        // fingers back, palm on the head
      };
      if (side === 'right') {
        // Pulling out and drinking from a can, all with the right hand. The can's axis runs along the knuckles,
        // so `canUp` says which way the top of the can should point.
        const mouth = at(headP, 0, DRINK_TUNE.mouthUp, DRINK_TUNE.mouthForward);
        const canA = U.clone().multiplyScalar(0.8).addScaledVector(F, -0.5).normalize();   // a gentle tip toward her lips
        const canB = U.clone().multiplyScalar(0.4).addScaledVector(F, -0.9).normalize();   // tipped right back to drink
        const sipOpts = { minElbowOut: halfSh * 0.9, maxElbowOut: halfSh * 1.3, elbowMin: 1.3, wrist: true, headKeepOut: false };
        jobs.drinkPocket = [at(hipsP, rw - COAT_PAD, torso * 0.16, rdF * 0.15),
          { minElbowOut: halfSh * 1.15, maxElbowOut: halfSh * 1.6, wrist: true, handPad: HIPS_HAND_PAD, canUp: U }];
        jobs.drinkHold = [at(hipsP, 0.06, torso * 0.82, rdF + 0.09),
          { minElbowOut: halfSh * 0.95, maxElbowOut: halfSh * 1.3, elbowMin: 1.0, elbowDrop: 0.5, wrist: true, canUp: U }];
        // With the grip known, the top of the can is aimed straight at her lips (and the hand only loosely guided).
        const sip = (can, extra) => grip
          ? [mouth, { ...sipOpts, ...extra, canUp: can, rim: mouth, handWeight: 0.05 }]
          : [mouth.clone().addScaledVector(can, -0.10).addScaledVector(out, 0.02), { ...sipOpts, ...extra, canUp: can }];
        jobs.drinkSipA = sip(canA, { elbowMaxY: -0.04, shrug: 0.05 });
        jobs.drinkSipB = sip(canB, { elbowMaxY: 0.02, shrug: 0.08 });
      }
      for (const [name, args] of Object.entries(jobs)) {
        const res = solveArm(side, args[0], args[1]);
        poses[name][side] = res.p;
        const miss = Math.sqrt(res.cost / 400);
        if (name === 'rest') restMiss[side] = miss;
        report.push(name + '/' + side + ' miss=' + miss.toFixed(3));
      }
    }
    // Holding the Divergence Meter in both hands, a hand on each end, at a few angles as she turns it over.
    // Each angle is solved right hand first; the meter is then placed where that hand actually ended up, and the
    // left hand reaches for the other end. Where the meter sits in her right hand is kept for each angle, and the
    // animation slides between them, which reads as her turning it in her fingers.
    gestureData.inspect = null;
    try {
      const M = METER_TUNE, half = M.length / 2;
      const palmLen = wp('rightHand').distanceTo(wp('rightMiddleProximal')) * 0.6;   // wrist to middle of the palm
      const left = lat, right = lat.clone().negate();
      // The meter's own axes: x along it (toward her right hand), y up out of the tubes, z out of the display.
      const meterQ = (yaw, tip, roll) => {
        const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, U, F.clone().negate()));
        const qTip = new THREE.Quaternion().setFromAxisAngle(lat, tip);       // the display tips up toward her eyes
        const qRoll = new THREE.Quaternion().setFromAxisAngle(F, roll);
        const qYaw = new THREE.Quaternion().setFromAxisAngle(U, yaw);
        return qYaw.multiply(qRoll).multiply(qTip).multiply(q);
      };
      const applyArm = (side, p) => {
        const s = armPose[side].sign, shB = n(side + 'Shoulder');
        if (shB) shB.rotation.set(0, 0, gestureData.shrugSign[side] * (p.shrug || 0));
        n(side + 'UpperArm').rotation.set(p.fwd, p.twist, s * p.lower);
        n(side + 'LowerArm').rotation.set(0, gestureData.elbowSign[side] * p.elbow, 0);
        n(side + 'Hand').rotation.set(p.wx, p.wy, p.wz);
        n(side + 'Hand').updateWorldMatrix(true, false);
      };
      const resetArm = (side) => applyArm(side, { fwd: 0, twist: 0, lower: 1.3, elbow: 0, wx: 0, wy: 0, wz: 0, shrug: 0 });
      // Wrist target for the hand holding one end: palm flat on the end, fingers reaching forward round it.
      const holdAt = (end, inward, ax) => {
        const dir = ax.z.clone().multiplyScalar(-0.85).addScaledVector(ax.y, 0.35).normalize();
        const target = end.clone().addScaledVector(inward, -0.018).addScaledVector(dir, -palmLen);
        return { target, opts: { orient: { dir, palm: inward }, wrist: true, elbowMin: 0.8, elbowDrop: 0.35,
          minElbowOut: halfSh * 0.85, handWeight: 1, shrug: 0.03 } };
      };
      // tip turns the meter over about its own length (between her hands), so she can see its top, bottom and back;
      // her hands keep a comfortable grip (gripTip) and the meter turns in her fingers past that.
      const angles = {
        A: { yaw: 0, tip: M.tipBack, roll: 0, shift: 0 },
        B: { yaw: M.turn, tip: M.tipBack * 0.5, roll: 0.1, shift: 0.04 },          // her right end turned away
        C: { yaw: -M.turn * 0.8, tip: M.tipBack + 0.3, roll: -0.12, shift: 0.04 }, // the other way, tipped up to peer in
        D: { yaw: 0.15, tip: M.tipBack + 1.1, roll: 0, shift: 0.02, gripTip: M.tipBack + 0.5 },        // tubes toward her: looking down into them
        E: { yaw: -0.1, tip: M.tipBack - 1.5, roll: 0.05, shift: 0.03, up: 0.06, gripTip: M.tipBack - 0.6 },   // turned forward and lifted: the underside
        F: { yaw: 0.1, tip: M.tipBack + Math.PI, roll: 0, shift: 0.02, gripTip: M.tipBack + 0.6 },     // turned right over: the back
        G: { yaw: M.endOn, tip: M.tipBack, roll: 0.15, shift: 0.07, up: 0.05 }                        // one end toward her eyes
      };
      const keys = {};
      for (const [key, a] of Object.entries(angles)) {
        const q = meterQ(a.yaw, a.tip, a.roll);
        const ax = { x: new V3(1, 0, 0).applyQuaternion(q), y: new V3(0, 1, 0).applyQuaternion(q), z: new V3(0, 0, 1).applyQuaternion(q) };
        const C = headP.clone().addScaledVector(U, M.up + (a.up || 0)).addScaledVector(F, M.forward + a.shift);
        const qg = a.gripTip !== undefined ? meterQ(a.yaw, a.gripTip, a.roll) : q;      // how her hands hold it
        const gx = { x: ax.x, y: new V3(0, 1, 0).applyQuaternion(qg), z: new V3(0, 0, 1).applyQuaternion(qg) };
        const hr = holdAt(C.clone().addScaledVector(ax.x, half), ax.x.clone().negate(), gx);
        const rres = solveArm('right', hr.target, hr.opts);
        applyArm('right', rres.p);
        const handR = n('rightHand');
        C.add(handR.getWorldPosition(new V3()).sub(hr.target));          // the meter goes where her right hand really is
        const hl = holdAt(C.clone().addScaledVector(ax.x, -half), ax.x.clone(), gx);
        const lres = solveArm('left', hl.target, hl.opts);
        // Where the meter sits in her right hand, in the hand's own space.
        const local = handR.matrixWorld.clone().invert().multiply(new THREE.Matrix4().compose(C, q, new V3(1, 1, 1)));
        const pos = new V3(), quat = new THREE.Quaternion(), scl = new V3();
        local.decompose(pos, quat, scl);
        keys[key] = { right: rres.p, left: lres.p, pos, quat, handScale: 1 / scl.x };
        resetArm('right');
        report.push('inspect' + key + ' miss=' + Math.sqrt(rres.cost / 400).toFixed(3) + '/' + Math.sqrt(lres.cost / 400).toFixed(3));
      }
      gestureData.inspect = keys;
    } catch (err) {
      console.warn('[meter] could not work out how she holds the meter', err);
    }
    // An odd model can leave the rest pose unreachable: fall back to the plain lowered arms then.
    for (const side of ['left', 'right']) if (!(restMiss[side] < 0.12)) delete poses.rest[side];
    gestureData.poses = poses;
    gestureData.ready = true;
    console.log('[gestures] ready in', Math.round(performance.now() - started), 'ms:', report.join(', '));
  } catch (err) {
    console.error('[gestures] setup failed, idle gestures disabled', err);
    gestureData.ready = false;
  }
}

async function loadModel() {
  const url = await window.api.findModel();
  if (!url) { addFallback(); return false; }
  return new Promise((resolve) => {
    const loader = new GLTFLoader();
    loader.register((parser) => new VRMLoaderPlugin(parser));
    loader.load(
      url,
      (gltf) => {
        vrm = gltf.userData.vrm || null;
        if (vrm) {
          VRMUtils.removeUnnecessaryVertices(gltf.scene);
          // One shared skeleton instead of one per mesh, and expressions merged into fewer morphs:
          // the same look, with much less work per frame.
          VRMUtils.combineSkeletons(gltf.scene);
          // Before combineMorphs, which drops morphs no expression uses.
          moodFaceNames = registerMoodExpressions(vrm, VRMNS, (mesh) => {
            const a = gltf.parser.associations.get(mesh);
            const m = a && gltf.parser.json.meshes[a.meshes];
            return m && ((m.extras && m.extras.targetNames) || (m.primitives[0].extras && m.primitives[0].extras.targetNames)) || null;
          });
          // VRM 0.x models may name a preset in their own case ("Surprised"): look names up case-blind.
          exprAlias = {};
          for (const n of moodFaceNames) exprAlias[n.toLowerCase()] = n;
          for (const n of Object.keys(exprAlias)) moodFaceNames.add(n);
          VRMUtils.combineMorphs(vrm);
        }
        setupModel(vrm ? vrm.scene : gltf.scene, gltf.animations);
        window.api.modelLoaded({ humanoid: !!vrm });   // so her menu only offers clips and gestures this model can play
        resolve(true);
      },
      undefined,
      (err) => { console.error('Model failed to load', err); addFallback(); resolve(false); }
    );
  });
}

// Morph targets (blink / mouth) are optional: only used if the model has them.
function setMorph(list, value) {
  for (const [infl, idx] of list) infl[idx] = value;
}
const BLINK = /blink|まばたき/i;
const MOUTH = /^(aa?|mouth_?open|jaw_?open|あ|v_aa)$/i;
let nextBlink = 2, blinkEnd = 0, blinkStart = -1, blinkLen = 0.18;
const bones = {};   // her normalized humanoid bones by name (hips, leftHand...), filled in when the model loads
const armPose = {}; // per-side direction found in relaxPose
const legRig = {};  // leg bones and lengths, set up once the model loads
let hipsBaseY = 0;
const gaze = new THREE.Object3D(); // where her eyes look
scene.add(gaze);

// ---- idle gestures: hands on hips, brushing hair, fidgeting, foot tapping...
const gestureData = { ready: false, poses: {}, elbowSign: { left: 1, right: 1 }, toeSign: { left: 1, right: 1 },
  fwdSign: { left: 1, right: 1 }, shrugSign: { left: 0, right: 0 } };
const fingerRig = { left: [], right: [] };
const armCur = {};                                   // smoothed arm pose per side
const NEUTRAL = { fwd: 0, twist: 0, lower: 1.3, elbow: 0.18, curl: 1, grip: 0, wx: 0, wy: 0, wz: 0, shrug: 0 };
const PKEYS = ['fwd', 'twist', 'lower', 'elbow', 'curl', 'grip', 'wx', 'wy', 'wz', 'shrug'];

// Her relaxed standing pose for one arm: solved from her skeleton when possible (see setupGestures).
function restPose(side) {
  const p = gestureData.poses.rest && gestureData.poses.rest[side];
  return { ...NEUTRAL, ...p, curl: 1, grip: 0 };
}
const armCh = { name: 'none', until: 0, t0: 0, side: 'left', manual: false };
const legCh = { name: 'none', until: 0, t0: 0, side: 'left', manual: false };
let legW = 0, shiftEff = 0, wigAmp = 0.06, swingAmp = 0;
let modelScale = 1;   // how much the model was scaled to fit the window

const clock = new THREE.Clock();
const tmpQ = new THREE.Quaternion();
const tmpE = new THREE.Euler();
const _meterPos = new THREE.Vector3();
let tilt = 0;

const lerpP = (a, b, k) => {
  const o = {};
  for (const key of PKEYS) o[key] = a[key] + (b[key] - a[key]) * k;
  return o;
};
const ease = (k) => { k = Math.min(1, Math.max(0, k)); return k * k * (3 - 2 * k); };   // smooth 0..1, clamped

function pickWeighted(list, prev) {
  const items = list.filter(([k]) => k !== prev || k === 'none');
  let x = Math.random() * items.reduce((s, [, w]) => s + w, 0);
  for (const [k, w] of items) { if ((x -= w) <= 0) return k; }
  return items[0][0];
}
const between = (a, b) => a + Math.random() * (b - a);

// <prop>
// The can she drinks from. It is loaded from models/props (or a plain can is built if there is none),
// sized like a real can, and fixed in her right hand with its axis along her knuckles.
let propRoot = null;          // the can, parented to her right hand
let propBaseScale = 1;        // its full-size scale
let propVis = 0;              // 0 = hidden, 1 = fully shown (eases between)
let drinkHead = 0, drinkEyes = 0, drinkSmile = 0, drinkTurn = 0, drinkTilt = 0;
let lastDrinkAt = 0;
let drinkNow = null;          // this frame's point in the drink timeline (worked out once per frame)

// How far one finger joint bends: loosely curled normally, and wrapped round the can as `gripAmount` goes to 1.
function fingerAngle(loose, wrap, gripAmount) {
  return loose + (wrap * GRIP_CURL - loose) * gripAmount;
}

// Which way a model has to be turned so that its longest side points up.
function uprightRotation(size) {
  if (size.x >= size.y && size.x >= size.z) return { x: 0, z: Math.PI / 2 };
  if (size.z >= size.y && size.z >= size.x) return { x: -Math.PI / 2, z: 0 };
  return { x: 0, z: 0 };
}

// A plain, unbranded can, used when there is no model in models/props.
function makeFallbackCan() {
  const g = new THREE.Group();
  const body = new THREE.MeshStandardMaterial({ color: 0x6d1022, metalness: 0.55, roughness: 0.4 });
  const metal = new THREE.MeshStandardMaterial({ color: 0xcfd2d8, metalness: 0.9, roughness: 0.28 });
  const R = 0.27;
  const mid = new THREE.Mesh(new THREE.CylinderGeometry(R, R, 0.86, 32), body);
  const top = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.86, R, 0.07, 32), metal);
  const lid = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.82, R * 0.86, 0.02, 32), metal);
  const bottom = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.86, R, 0.07, 32), metal);
  top.position.y = 0.465; lid.position.y = 0.51; bottom.position.y = -0.465; bottom.rotation.x = Math.PI;
  g.add(mid, top, lid, bottom);
  return g;
}

// Metal needs something to reflect, otherwise it renders almost black. Give the can its own soft studio to
// reflect, and keep it from being too mirror-like or too dark. Only the can is changed, never her.
function makePropEnvironment() {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  return env;
}

function tuneCanMaterials(root, env, look) {
  const seen = new Set();
  let tuned = 0;
  root.traverse((o) => {
    if (!o.isMesh) return;
    for (const mat of [].concat(o.material || [])) {
      if (!mat || seen.has(mat)) continue;
      seen.add(mat);
      if (!mat.isMeshStandardMaterial) continue;       // also covers MeshPhysicalMaterial
      tuned++;
      mat.envMap = env;
      mat.envMapIntensity = look.envIntensity;
      mat.metalness = Math.min(mat.metalness, look.maxMetalness);
      mat.roughness = Math.max(mat.roughness, look.minRoughness);
      mat.color.multiplyScalar(look.brightness);
      mat.needsUpdate = true;
    }
  });
  return tuned;
}

// Where the can sits in her right hand, in the hand's own space: its axis runs along her knuckles (little
// finger to index finger = bottom to top), a little way into the palm. Bone positions there are plain offsets,
// so there is no guessing about axes; the palm side is found from how the palm faces with her arm hanging.
// `rim` is the middle of the can's open end, which is what has to meet her lips.
function canGripFrame() {
  const n = (b) => vrm.humanoid.getNormalizedBoneNode(b);
  const hand = n('rightHand'), idx = n('rightIndexProximal'), lit = n('rightLittleProximal'), mid = n('rightMiddleProximal');
  if (!hand || !idx || !lit || !mid) return null;
  const axis = idx.position.clone().sub(lit.position).normalize();
  const finger = mid.position.clone().normalize();
  const palm = finger.clone().cross(axis).normalize();
  pivot.updateMatrixWorld(true);
  const world = (b) => n(b).getWorldPosition(new THREE.Vector3());
  const toLeft = world('leftUpperArm').sub(world('rightUpperArm')).normalize();   // from her right side to her left
  const palmWorld = palm.clone().applyQuaternion(hand.getWorldQuaternion(new THREE.Quaternion()));
  if (palmWorld.dot(toLeft) < 0) palm.negate();       // with the arm hanging, her right palm faces toward her left
  const D = DRINK_TUNE;
  const center = new THREE.Vector3()
    .addScaledVector(finger, D.gripAlong).addScaledVector(palm, D.gripPalm).addScaledVector(axis, D.gripAxis)
    .divideScalar(modelScale);                         // hand space is scaled along with the model
  const rim = center.clone().addScaledVector(axis, D.canHeight / 2 / modelScale);
  return { hand, axis, center, rim };
}

// Props made of many small parts (the meter has about 300) are joined into one mesh per material: the same
// look, but a handful of draw calls instead of hundreds, and far fewer objects to update every frame.
function mergeByMaterial(root) {
  root.updateMatrixWorld(true);
  const rootInv = root.matrixWorld.clone().invert();
  const groups = new Map();
  root.traverse((o) => {
    if (!o.isMesh || o.isSkinnedMesh || Array.isArray(o.material) || o.morphTargetInfluences) return;
    const m = new THREE.Matrix4().multiplyMatrices(rootInv, o.matrixWorld);
    if (m.determinant() <= 0) return;                 // mirrored parts would turn inside out
    const g = o.geometry;
    const sig = o.material.uuid + '|' + Object.keys(g.attributes).sort().map((k) => k + g.attributes[k].itemSize).join(',');
    (groups.get(sig) || groups.set(sig, []).get(sig)).push({ o, m });
  });
  let before = 0, after = 0;
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const indexed = list.every(({ o }) => o.geometry.index);
    const geos = list.map(({ o, m }) => { const g = indexed ? o.geometry.clone() : o.geometry.toNonIndexed(); return g.applyMatrix4(m); });
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, list[0].o.material);
    mesh.name = list[0].o.material.name || 'merged';
    root.add(mesh);
    for (const { o } of list) { o.removeFromParent(); o.geometry.dispose(); }
    before += list.length; after++;
  }
  // Drop the empty groups the parts leave behind.
  const empty = [];
  root.traverse((o) => { if (o !== root && !o.isMesh && !o.children.length) empty.push(o); });
  empty.forEach((o) => o.removeFromParent());
  return { before, after };
}

function loadPropModel() {
  return window.api.findProp().then((url) => {
    if (!url) return null;
    return new Promise((resolve) => {
      new GLTFLoader().load(url, (gltf) => resolve(gltf.scene), undefined,
        (err) => { console.warn('[can] could not load the can model, using a plain can instead', err); resolve(null); });
    });
  });
}

async function setupProp() {
  try {
    if (!vrm || !gestureData.ready) return;
    const grip = gestureData.grip || canGripFrame();
    if (!grip) return;

    const inner = (await loadPropModel()) || makeFallbackCan();
    try {
      const count = tuneCanMaterials(inner, makePropEnvironment(), CAN_LOOK);
      console.log('[can] lit with its own reflections,', count, 'materials');
    } catch (err) {
      console.warn('[can] could not set up the can lighting', err);
    }
    const box = new THREE.Box3().setFromObject(inner);
    const size = box.getSize(new THREE.Vector3());
    inner.position.sub(box.getCenter(new THREE.Vector3()));
    const upright = new THREE.Group();                 // turns the can so that its long side points up
    upright.add(inner);
    const turn = uprightRotation(size);
    upright.rotation.set(turn.x, 0, turn.z);

    const D = DRINK_TUNE;
    propBaseScale = D.canHeight / Math.max(size.x, size.y, size.z, 1e-6) / modelScale;
    propRoot = new THREE.Group();
    propRoot.add(upright);
    propRoot.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), grip.axis);
    propRoot.position.copy(grip.center);
    propRoot.visible = false;
    propRoot.scale.setScalar(0.0001);
    grip.hand.add(propRoot);
    console.log('[can] ready (' + (inner.name || 'model') + ')');
  } catch (err) {
    console.error('[can] could not set up the can', err);
    propRoot = null;
  }
}

// Shows the can while the drink gesture says it is out, and hides it again.
function updateProp(dt, dr) {
  propVis += ((dr ? dr.canVis : 0) - propVis) * (1 - Math.exp(-dt * 14));
  if (!propRoot) return;
  const s = ease(propVis);
  propRoot.visible = s > 0.02;
  propRoot.scale.setScalar(Math.max(propBaseScale * s, 1e-4));
}

// The drink, as a timeline: [time in seconds, arm pose, can shown, head tilts back, eyes closed, smile,
// head turn, head tilt]. The last two run from 0 (none) to 1 (as much as DRINK_TUNE allows).
const DRINK_KEYS = [
  [0.0, 'neutral', 0, 0, 0, 0, 0, 0],
  [0.9, 'Pocket', 0, 0, 0, 0, 0, 0],          // reach for her hip
  [1.2, 'Pocket', 1, -0.05, 0, 0, 0, 0],      // ...and pull the can out
  [2.1, 'Hold', 1, -0.12, 0, 0, 0, 0],        // bring it up in front of her, looking at it
  [2.7, 'Hold', 1, -0.10, 0, 0, 0, 0],
  [3.5, 'SipA', 1, 0.10, 0.3, 0, 0.5, 0.5],   // lift it to her lips, head starting to turn and tip
  [3.8, 'SipA', 1, 0.12, 0.4, 0, 0.6, 0.6],
  [4.6, 'SipB', 1, 0.28, 0.7, 0, 1, 1],       // tip it back and drink
  [6.4, 'SipB', 1, 0.28, 0.7, 0, 1, 1],
  [7.2, 'SipA', 1, 0.12, 0.3, 0, 0.5, 0.5],   // lower it
  [8.0, 'Hold', 1, -0.05, 0, 0.8, 0.1, 0.1],  // a satisfied "ahh"
  [9.0, 'Hold', 1, -0.10, 0, 0.5, 0, 0],
  [9.9, 'Pocket', 1, -0.05, 0, 0, 0, 0],      // put it away
  [10.2, 'Pocket', 0, 0, 0, 0, 0, 0],
  [11.0, 'neutral', 0, 0, 0, 0, 0, 0]
];
const DRINK_LENGTH = DRINK_KEYS[DRINK_KEYS.length - 1][0];
const DRINK_CURL = { Pocket: 1.8, Hold: 2.2, SipA: 2.2, SipB: 2.2 };   // loose curl, before the grip takes over
const DRINK_GRIP = { Pocket: 0.6, Hold: 1, SipA: 1, SipB: 1 };          // how fully her fingers wrap round the can

function drinkPose(name) {
  if (name === 'neutral') return restPose('right');
  const p = gestureData.poses['drink' + name];
  return { ...NEUTRAL, ...(p && p.right), curl: DRINK_CURL[name], grip: DRINK_GRIP[name] };
}

function drinkTimeline(k) {
  let i = 0;
  while (i < DRINK_KEYS.length - 2 && k >= DRINK_KEYS[i + 1][0]) i++;
  const a = DRINK_KEYS[i], b = DRINK_KEYS[i + 1];
  const u = ease((k - a[0]) / (b[0] - a[0]));
  const mix = (x, y) => x + (y - x) * u;
  const info = { pose: lerpP(drinkPose(a[1]), drinkPose(b[1]), u), canVis: mix(a[2], b[2]), head: mix(a[3], b[3]), eyes: mix(a[4], b[4]), smile: mix(a[5], b[5]), turn: mix(a[6], b[6]), tilt: mix(a[7], b[7]) };
  if (a[1] === 'SipB' && b[1] === 'SipB') info.head += 0.04 * Math.max(0, Math.sin(k * 5.5));   // a gulp
  return info;
}
// </prop>

// <meter>
// The Divergence Meter: she takes it out of her coat pocket, holds it in both hands and turns it over, puzzled,
// then puts it away. It is loaded from models/props (a file named like "divergence_meter.glb") and rides in her
// right hand; the left hand holds the other end (both hand poses are solved in setupGestures).
let meterRoot = null;         // the meter, parented to her right hand
let meterScale = 1;           // its full-size scale in hand space
let meterVis = 0;
let lastInspectAt = 0;
let inspectNow = null;        // this frame's point in the inspect timeline
let inspW = 0, inspHead = 0, inspTilt = 0, inspTurn = 0, inspPuzzle = 0, inspSurprise = 0;

async function setupMeter() {
  try {
    if (!vrm || !gestureData.ready || !gestureData.inspect) return;
    const url = await window.api.findMeter();
    if (!url) { console.log('[meter] no Divergence Meter model in models/props'); return; }
    const inner = await new Promise((resolve) => new GLTFLoader().load(url, (g) => resolve(g.scene), undefined,
      (err) => { console.warn('[meter] could not load the meter model', err); resolve(null); }));
    if (!inner) return;
    const merged = mergeByMaterial(inner);
    if (merged.before) console.log('[meter] joined', merged.before, 'parts into', merged.after, 'meshes');
    const env = makePropEnvironment();
    inner.traverse((o) => {
      if (!o.isMesh) return;
      for (const mat of [].concat(o.material || [])) {
        if (!mat || !mat.isMeshStandardMaterial) continue;
        mat.envMap = env;
        mat.envMapIntensity = 0.9;
        mat.roughness = Math.max(mat.roughness, 0.25);
        mat.needsUpdate = true;
      }
    });
    // Centre it, and turn it so its longest side runs along x (the model already faces its display toward +z).
    const box = new THREE.Box3().setFromObject(inner);
    const size = box.getSize(new THREE.Vector3());
    inner.position.sub(box.getCenter(new THREE.Vector3()));
    const turned = new THREE.Group();
    turned.add(inner);
    if (size.z > size.x && size.z >= size.y) { turned.rotation.y = Math.PI / 2; [size.x, size.z] = [size.z, size.x]; }
    const k = gestureData.inspect.A;
    meterScale = METER_TUNE.length / Math.max(size.x, 1e-6) / k.handScale;
    meterRoot = new THREE.Group();
    meterRoot.add(turned);
    meterRoot.position.copy(k.pos);
    meterRoot.quaternion.copy(k.quat);
    meterRoot.visible = false;
    meterRoot.scale.setScalar(1e-4);
    vrm.humanoid.getNormalizedBoneNode('rightHand').add(meterRoot);
    console.log('[meter] ready, size', size.toArray().map((v) => v.toFixed(2)).join(' x '));
  } catch (err) {
    console.error('[meter] could not set up the meter', err);
    meterRoot = null;
  }
}

// The look-over, as a timeline: [time in seconds, right hand, left hand, where the meter sits in her hand,
// meter shown, head down, puzzled head tilt, head turn, puzzled face, surprise].
// Hands: 'neutral' = at rest, 'Pocket' = at her coat pocket, A/B/C = holding the meter at one of its angles.
const INSPECT_KEYS = [
  [0.0, 'neutral', 'neutral', 'A', 0, 0, 0, 0, 0, 0],
  [0.9, 'Pocket', 'neutral', 'A', 0, 0, 0, 0, 0, 0],       // reach into her pocket
  [1.2, 'Pocket', 'neutral', 'A', 1, -0.05, 0, 0, 0, 0],   // ...and take it out
  [2.3, 'A', 'A', 'A', 1, -0.22, 0.2, 0, 0.3, 0],          // bring it up into both hands
  [3.3, 'A', 'A', 'A', 1, -0.26, 0.7, 0, 0.8, 0],          // hm?
  [4.5, 'B', 'B', 'B', 1, -0.22, 0.5, -0.4, 0.6, 0],       // turn it to look at one end
  [5.4, 'B', 'B', 'B', 1, -0.24, 0.6, -0.5, 0.8, 0],
  [6.6, 'D', 'D', 'D', 1, -0.34, 0.3, 0, 0.6, 0],          // tip the tubes toward her and look down into them
  [7.5, 'D', 'D', 'D', 1, -0.36, 0.5, 0.1, 0.8, 0],
  [8.9, 'E', 'E', 'E', 1, -0.08, 0.4, 0, 0.5, 0.4],        // turn it forward and lift it to look underneath
  [9.9, 'E', 'E', 'E', 1, -0.06, 0.7, -0.1, 0.9, 0.1],
  [11.3, 'F', 'F', 'F', 1, -0.24, 0.3, 0, 0.6, 0.3],       // turn it right over to see the back
  [12.3, 'F', 'F', 'F', 1, -0.26, 0.8, 0.1, 1, 0],
  [13.7, 'C', 'C', 'C', 1, -0.30, 0.3, 0.45, 0.5, 0.5],    // the right way up again, the other end, peering in
  [14.6, 'C', 'C', 'C', 1, -0.32, 0.8, 0.5, 0.9, 0.2],
  [15.8, 'G', 'G', 'G', 1, -0.14, 0.4, -0.55, 0.7, 0],     // one end up to her eye, looking along it
  [16.8, 'G', 'G', 'G', 1, -0.14, 0.6, -0.6, 0.9, 0],
  [18.0, 'A', 'A', 'A', 1, -0.24, 1, 0, 1, 0],             // back to the front: a long, puzzled look
  [19.2, 'A', 'A', 'A', 1, -0.22, 0.6, 0, 0.6, 0],
  [20.3, 'Pocket', 'neutral', 'A', 1, -0.05, 0.1, 0, 0.2, 0],   // put it away
  [20.6, 'Pocket', 'neutral', 'A', 0, 0, 0, 0, 0, 0],
  [21.4, 'neutral', 'neutral', 'A', 0, 0, 0, 0, 0, 0]
];
const INSPECT_LENGTH = INSPECT_KEYS[INSPECT_KEYS.length - 1][0];

function inspectPose(side, name) {
  if (name === 'neutral') return restPose(side);
  if (name === 'Pocket') {
    const p = gestureData.poses.drinkPocket;
    return { ...NEUTRAL, ...(p && p[side]), curl: 1.8, grip: 0.5 };
  }
  const k = gestureData.inspect[name];
  return { ...NEUTRAL, ...k[side], curl: 1.7, grip: 0.45 };
}

function inspectTimeline(k) {
  let i = 0;
  while (i < INSPECT_KEYS.length - 2 && k >= INSPECT_KEYS[i + 1][0]) i++;
  const a = INSPECT_KEYS[i], b = INSPECT_KEYS[i + 1];
  const u = ease((k - a[0]) / (b[0] - a[0]));
  const mix = (x, y) => x + (y - x) * u;
  const ka = gestureData.inspect[a[3]], kb = gestureData.inspect[b[3]];
  const fidget = 0.04 * Math.sin(k * 1.7) * Math.min(a[4], b[4]);   // her fingers never hold it perfectly still
  const pose = { right: lerpP(inspectPose('right', a[1]), inspectPose('right', b[1]), u),
    left: lerpP(inspectPose('left', a[2]), inspectPose('left', b[2]), u) };
  pose.right.wy += fidget;
  pose.left.wy += fidget;
  return {
    pose,
    pos: ka.pos.clone().lerp(kb.pos, u),
    quat: ka.quat.clone().slerp(kb.quat, u),
    vis: mix(a[4], b[4]), head: mix(a[5], b[5]), tilt: mix(a[6], b[6]), turn: mix(a[7], b[7]),
    puzzle: mix(a[8], b[8]), surprise: mix(a[9], b[9]),
    holding: a[1] !== 'neutral' || b[1] !== 'neutral' ? 1 : 0
  };
}

function updateMeter(dt, ins) {
  const f = (rate) => 1 - Math.exp(-dt * rate);
  meterVis += ((ins ? ins.vis : 0) - meterVis) * f(14);
  inspW += ((ins ? ins.holding : 0) - inspW) * f(4);
  inspHead += ((ins ? ins.head : 0) - inspHead) * f(5);
  inspTilt += ((ins ? ins.tilt : 0) - inspTilt) * f(3);
  inspTurn += ((ins ? ins.turn : 0) - inspTurn) * f(4);
  inspPuzzle += ((ins ? ins.puzzle : 0) - inspPuzzle) * f(4);
  inspSurprise += ((ins ? ins.surprise : 0) - inspSurprise) * f(6);
  if (!meterRoot) return;
  if (ins) { meterRoot.position.copy(ins.pos); meterRoot.quaternion.copy(ins.quat); }
  const s = ease(meterVis);
  meterRoot.visible = s > 0.02;
  meterRoot.scale.setScalar(Math.max(meterScale * s, 1e-4));
}
// </meter>

function pickArm(t) {
  const options = [['none', 0.25], ['hips', 0.2], ['back', 0.2], ['front', 0.16], ['hair', 0.12], ['armswing', 0.1], ['pace', 0.1]];
  if (propRoot && t - lastDrinkAt >= DRINK_EVERY) options.push(['drink', 0.15]);   // only now and then
  if (meterRoot && t - lastInspectAt >= INSPECT_EVERY) options.push(['inspect', 0.12]);
  const idleClips = clipList.filter((c) => c.idle);
  refreshClips();                                                                 // picks up newly added clips for next time
  if (clips && idleClips.length) options.push(['clip', 0.15]);                    // a clip from animations\idle
  const name = pickWeighted(tuneGestures(options, settings.active.gestures), armCh.name);
  if (name === 'clip') { startClip(idleClips[Math.floor(Math.random() * idleClips.length)].url, false, false); return; }
  const dur = { none: [4, 8], hips: [7, 11], back: [8, 13], front: [7, 11], hair: [4.4, 4.4], armswing: [5, 8], pace: [1, 1], drink: [DRINK_LENGTH + 0.2, DRINK_LENGTH + 0.2], inspect: [INSPECT_LENGTH + 0.2, INSPECT_LENGTH + 0.2] }[name];
  Object.assign(armCh, { name, t0: t, until: t + between(dur[0], dur[1]), side: Math.random() < 0.5 ? 'left' : 'right' });
  if (name === 'pace') startPace(t);
  if (name === 'drink') lastDrinkAt = t;
  if (name === 'inspect') lastInspectAt = t;
}
function pickLeg(t) {
  const name = pickWeighted(tuneGestures([['none', 0.35], ['tap', 0.35], ['legswing', 0.3]], settings.active.gestures), legCh.name);
  const dur = { none: [5, 9], tap: [4, 6.5], legswing: [5, 8] }[name];
  Object.assign(legCh, { name, t0: t, until: t + between(dur[0], dur[1]), side: Math.random() < 0.5 ? 'left' : 'right' });
}

// <natural>
// Helpers that keep her from moving like a machine: wobble instead of perfect sine waves, springy chasing
// instead of linear easing, posture that changes at random moments, and attention that wanders.

// Smooth wobble in [-1, 1]: five sines at unrelated speeds, so the pattern does not visibly repeat
// (the nearest near-repeat is more than five minutes apart).
const WOBBLE_SPEEDS = [0.61, 0.97, 1.51, 2.39, 3.71];
const WOBBLE_WEIGHTS = [1, 0.8, 0.6, 0.4, 0.2];
const WOBBLE_PHASES = [7.1, 3.3, 5.9, 2.7, 4.3];
const wobble = (t, seed = 0) => {
  let sum = 0;
  for (let i = 0; i < 5; i++) sum += WOBBLE_WEIGHTS[i] * Math.sin(t * WOBBLE_SPEEDS[i] + seed * WOBBLE_PHASES[i]);
  return (sum / 3) * LIVELINESS;
};

// Chase a target like a real limb: a slightly springy approach that may overshoot a touch and settle.
function springStep(s, target, dt, omega, zeta) {
  const n = Math.max(1, Math.ceil(dt / 0.016));      // small sub-steps keep it stable even after a slow frame
  const h = dt / n;
  for (let i = 0; i < n; i++) {
    s.v += (omega * omega * (target - s.x) - 2 * zeta * omega * s.v) * h;
    s.x += s.v * h;
  }
  return s.x;
}

// Shoulders lead, elbows follow, wrists and fingers trail behind.
const ARM_OMEGA = { fwd: 5, twist: 4.5, lower: 5, elbow: 6, curl: 3.5, grip: 5, wx: 3.5, wy: 3.5, wz: 3.5, shrug: 4 };
const ARM_DAMPING = 0.82;   // below 1 the arms overshoot a touch and settle; much lower and they wobble like rubber
const armSpr = {};
const headSpr = { x: { x: 0, v: 0 }, y: { x: 0, v: 0 } };
const shiftSpr = { x: 0, v: 0 };
let breathPhase = 0;
let mouthAmp = 0;
let talkHeld = false;   // a test holds her mouth moving (window.__makise.talk)
const VOWELS = ['aa', 'ih', 'ou', 'ee', 'oh'];
const mouth = createMouth();
const windowsMouth = createWindowsMouth({ mouth, now: () => performance.now() / 1000 });
const speechAudio = createAudio();
// Her mouth this frame: { aa, ih, ou, ee, oh, level }. It follows the sounds (speech/mouth.js), or, when a
// Windows voice does not say where its words are, moves in made-up syllables at a slightly varying speed.
function lipShapes(t, dt) {
  const lips = mouth.sample(dt, windowsMouth.speaking ? 1 : speechAudio.loudness());   // Windows' sound cannot be heard here
  if (!talkHeld && !windowsMouth.blind()) return lips;
  const syll = Math.pow(Math.abs(Math.sin(t * 8.7 + 1.5 * wobble(t * 2, 31))), 0.8) * mouthAmp;
  const vowel = (seed) => 0.5 + 0.5 * wobble(t * 1.4, seed);
  return { aa: syll * 0.5 * vowel(32), oh: syll * 0.25 * vowel(33), ee: syll * 0.2 * vowel(34), ih: syll * 0.15 * vowel(35), ou: syll * 0.15 * vowel(36), level: syll * 0.8 };
}

// Her mood (mood/director.js): set by mood tags in her replies, or from the right-click menu.
const mood = createMoodDirector();
let moodWeights = {};
let moodFaceNames = new Set();   // expressions her model has, incl. the VRoid brow/eye/mouth shapes
const moodFaceUsed = new Set();  // expressions the face code has set, so a faded mood is reset to 0
let moodGazeSide = 1;            // which side she looks away to
const _moodGaze = new THREE.Vector3();
let blush = null;               // drawn blush (mood/blush.js), when her face can have one
let exprAlias = {};              // lower-case name -> the model's own spelling
function setMood(name, t = clock.elapsedTime) {
  if (name === mood.current) { mood.set(name, t); return; }   // keeps it (cancels a pending release)
  mood.set(name, t);
  const b = MOOD_BODY[name] || {};
  if (b.head) moodHead = { kind: b.head, t0: t };
  moodGazeSide = Math.random() < 0.5 ? -1 : 1;
  strikeMoodGesture(t);
}
// Read-only peek for testing over the DevTools protocol (see CLAUDE.md "Testing").
window.__makise = { get mood() { return mood.current; }, get weights() { return { ...moodWeights }; }, get state() { return state; }, get vrm() { return vrm; }, get arm() { return armCh.name; }, get speech() { return { engine: speechEngine, audio: speechAudio, mouth }; },
  set talk(v) { talkHeld = !!v; state = v ? 'talking' : 'idle'; } };   // `talk` lets a test hold her mouth moving
window.api.on('ui:mood', (name) => {
  const t = clock.elapsedTime;
  setMood(name, t);
  mood.release(t, 6);      // a preview: hold it a few seconds, then back to neutral
});

// Her whole body takes part in a gesture, not just the arm: chest up with hands on hips, chest out and chin up
// with hands behind her back, a slight forward curl and a glance down at clasped hands, the head tipping into
// the hand that brushes her hair. Values in radians; positive lean = chest up and back, positive headX = chin up,
// positive headZ = head towards her left shoulder, positive headY = turned to her left.
const posture = { lean: { x: 0, v: 0 }, headX: { x: 0, v: 0 }, headZ: { x: 0, v: 0 }, headY: { x: 0, v: 0 } };
const smoothstep = (a, b, x) => ease((x - a) / (b - a));
function postureTarget(t) {
  const o = { lean: 0, headX: 0, headZ: 0, headY: 0 };
  const toHand = armCh.side === 'left' ? 1 : -1;        // head tilt / turn towards the side doing the gesture
  switch (armCh.name) {
    case 'hips': o.lean = 0.05; o.headZ = 0.035 * Math.sign(stance.target || 1); break;   // tilted against the cocked hip
    case 'back': o.lean = 0.06; o.headX = 0.03; break;
    case 'front': o.lean = -0.035; o.headX = -0.06; break;
    case 'hair': {
      const k = t - armCh.t0;
      const on = smoothstep(0.5, 1.3, k) * (1 - smoothstep(2.5, 3.6, k));
      o.headZ = 0.09 * toHand * on;          // tips into the hand...
      o.headY = -0.05 * toHand * on;         // ...turning slightly away, to let the hair fall back
      o.headX = 0.04 * on;
      o.lean = 0.02 * on;
      break;
    }
  }
  const m = moodPosture(moodWeights);     // her mood: chin up when smug, head down when sad...
  for (const k of Object.keys(o)) o[k] += m[k];
  return o;
}

// She holds a stance for a while, then shifts her weight, instead of swaying non-stop.
const stance = { target: 0, next: 0 };
function nextStance(t) {
  const side = Math.sign(stance.target) || 1;
  stance.target = (Math.random() < 0.8 ? -side : side) * between(0.45, 1);
  stance.next = t + between(5, 12);
}

// She watches the cursor while it moves; when it stops she looks around now and then.
const attention = { lastCursorAt: -10, wx: 0, wy: 0, next: 0 };
const eye = { x: 0, y: 0, tx: 0, ty: 0, next: 0 };
function updateAttention(t, dt) {
  const following = t - attention.lastCursorAt < 4;
  if (!following && t > attention.next) {
    const atYou = Math.random() < 0.3;               // now and then she looks straight at you
    const wx = atYou ? 0 : between(-0.5, 0.5), wy = atYou ? 0.05 : between(-0.25, 0.2);
    // People usually blink as their gaze jumps somewhere new, so a big glance often comes with a blink.
    const jump = Math.hypot(wx - attention.wx, wy - attention.wy);
    if (jump > 0.35 && Math.random() < 0.7 && t - blinkStart > 0.6) nextBlink = Math.min(nextBlink, t + 0.03);
    attention.wx = wx;
    attention.wy = wy;
    attention.next = t + between(1.5, 4);
  }
  const aimX = following ? lookTarget.x : attention.wx;
  const aimY = following ? lookTarget.y : attention.wy;
  look.x = springStep(headSpr.x, aimX, dt, 5, 0.8);  // the head is slow and a little springy...
  look.y = springStep(headSpr.y, aimY, dt, 5, 0.8);
  if (t > eye.next) {                                // ...the eyes get there first, with tiny jumps
    eye.tx = between(-0.1, 0.1);
    eye.ty = between(-0.06, 0.06);
    eye.next = t + between(0.5, 2.8);
  }
  const k = 1 - Math.exp(-dt * 22);
  eye.x += (aimX + eye.tx - eye.x) * k;
  eye.y += (aimY + eye.ty - eye.y) * k;
}
// </natural>

// <pace>
// Pacing: she walks back and forth across the window with her hands behind her back, turning at each end.
// While it plays, `pace` drives her position, which way she faces and her walk cycle.
const pace = { on: false, state: 'idle', x: 0, dir: 1, yaw: 0, timer: 0, phase: 0, amp: 0, ampTarget: 0, until: 0 };
let paceW = 0;   // 0..1, how much of the pacing is blended in (eases in and out)

// How far she may walk to each side while staying inside the window.
function paceRange() {
  const halfW = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.position.z * camera.aspect;
  return Math.max(0.1, Math.min(PACE_RANGE, halfW - 0.32));
}

function startPace(t) {
  Object.assign(pace, {
    on: true, state: 'turnin', x: 0, yaw: 0, timer: 0, ampTarget: 0.3,
    dir: Math.random() < 0.5 ? 1 : -1, until: t + between(14, 22)
  });
  armCh.until = Infinity;   // updatePace ends the gesture itself, once she is back in the middle
}

function updatePace(dt, t) {
  const usable = !!(vrm && gestureData.ready && legRig.left && legRig.right);
  // Cancelled (she started talking, another gesture was picked...): stop walking and glide back to the middle.
  if (pace.on && (armCh.name !== 'pace' || !usable)) pace.on = false;
  if (armCh.name === 'pace' && !pace.on) { armCh.name = 'none'; armCh.manual = false; armCh.until = t + 3; }

  paceW += ((pace.on ? 1 : 0) - paceW) * (1 - Math.exp(-dt * 2.5));
  if (!pace.on) pace.ampTarget = 0;
  if (paceW < 0.002 && !pace.on) { paceW = 0; pace.amp = 0; return; }

  if (pace.on) {
    pace.timer += dt;
    const R = paceRange();
    if (pace.state === 'turnin') {                      // turn from facing you to facing along the walk
      const k = Math.min(1, pace.timer / 0.9);
      pace.yaw = pace.dir * (Math.PI / 2) * ease(k);
      pace.ampTarget = 0.3;
      if (k >= 1) { pace.state = 'walk'; pace.timer = 0; }
    } else if (pace.state === 'walk') {
      const toEnd = R - pace.dir * pace.x;              // distance left before the end of the walk
      pace.ampTarget = Math.min(1, Math.max(0.25, toEnd / 0.2));   // slow down into the turn
      if (toEnd <= 0.01) {
        pace.state = 'turn'; pace.timer = 0;
      } else if (t >= pace.until && pace.dir * pace.x < 0 && Math.abs(pace.x) < 0.05) {
        pace.state = 'turnout'; pace.timer = 0;         // time to stop, and she is crossing the middle
      }
    } else if (pace.state === 'turn') {                 // turn round to face you, then back the other way
      const k = Math.min(1, pace.timer / 1.3);
      pace.yaw = pace.dir * (Math.PI / 2) * Math.cos(Math.PI * ease(k));
      pace.ampTarget = 0.25;
      if (k >= 1) { pace.dir = -pace.dir; pace.state = 'walk'; pace.timer = 0; }
    } else if (pace.state === 'turnout') {              // face you again and stand still
      const k = Math.min(1, pace.timer / 0.9);
      pace.yaw = pace.dir * (Math.PI / 2) * (1 - ease(k));
      pace.ampTarget = 0.3 * (1 - k);
      pace.x += (0 - pace.x) * (1 - Math.exp(-dt * 5));   // drift the last few centimetres to the exact middle
      if (k >= 1) {
        pace.on = false; pace.x = 0; pace.yaw = 0;
        armCh.name = 'none'; armCh.manual = false; armCh.until = t + between(3, 6);
      }
    }
  }

  // Walk cycle. Her speed comes from the stride and step rate, so her feet do not slide on the floor.
  pace.amp += (pace.ampTarget - pace.amp) * (1 - Math.exp(-dt * 4));
  const swing = PACE_HIP_SWING * pace.amp;
  const rate = PACE_STEP_RATE * (0.4 + 0.6 * pace.amp);
  pace.phase += rate * dt;
  if (pace.on && pace.state === 'walk') {
    const legLen = (legRig.left.thigh + legRig.left.shin) * modelScale;
    pace.x += pace.dir * (2 * legLen * Math.sin(swing) * rate / Math.PI) * dt;
  }
}
// </pace>

// Mood gestures (mood/body.js): when her mood changes she strikes its gesture once, for that gesture's
// usual length, then her arms relax while her face and posture keep the mood. A long mood strikes again
// now and then. Only with "Idle animations" on; a gesture started by hand, a clip she was asked to play,
// or a can or meter in her hands is never interrupted. A channel belongs to a mood while ch.mood === ch.t0.
const MOOD_GESTURE_LENGTH = { hips: 7, back: 8, front: 7, hair: 4.4, armswing: 5, chin: 7, tap: 4.5 };
let moodStrikeAt = Infinity, moodHead = null;
const moodOwns = (ch) => ch.mood === ch.t0;
function strikeMoodGesture(t) {
  moodStrikeAt = Infinity;
  const calm = settings.active.gestures === 'calm';   // a calm mode: no foot tapping, and each gesture once
  const b = { ...MOOD_BODY[mood.current], ...(calm ? { leg: undefined } : {}) };
  if (!vrm || !gestureData.ready || settings.idleGestures === false) return;
  let len = 0;
  // The last mood's gesture ends with it: a mood without one relaxes her arms (or leg).
  for (const [ch, key] of [[armCh, 'arm'], [legCh, 'leg']]) {
    if (moodOwns(ch) && ch.name !== b[key]) { ch.mood = null; ch.name = 'none'; ch.until = t + 3; }
  }
  const armBusy = armCh.manual || ['drink', 'inspect'].includes(armCh.name);
  if (b.arm && !armBusy && (b.arm !== 'chin' || gestureData.poses.chin.left)) {
    len = MOOD_GESTURE_LENGTH[b.arm];
    Object.assign(armCh, { name: b.arm, t0: t, mood: t, until: t + len, side: Math.random() < 0.5 ? 'left' : 'right' });
  }
  if (b.leg && !legCh.manual && !['pace', 'clip'].includes(armCh.name)) {
    len = Math.max(len, MOOD_GESTURE_LENGTH[b.leg]);
    Object.assign(legCh, { name: b.leg, t0: t, mood: t, until: t + MOOD_GESTURE_LENGTH[b.leg], side: Math.random() < 0.5 ? 'left' : 'right' });
  }
  if (len && !calm) moodStrikeAt = t + len + between(8, 12);
}

// Moods switched off: back to neutral, and the gestures and head moves a mood started end now.
function stopMoods(t = clock.elapsedTime) {
  mood.clear();
  moodStrikeAt = Infinity;
  moodHead = null;
  for (const ch of [armCh, legCh]) if (moodOwns(ch)) { ch.mood = null; ch.name = 'none'; ch.until = t + 3; }
}

function runGestures(t) {
  if (!gestureData.ready) { armCh.name = 'none'; legCh.name = 'none'; return; }
  const auto = settings.idleGestures !== false && state === 'idle' && mood.current === 'neutral';
  if (mood.current !== 'neutral' && t > moodStrikeAt) strikeMoodGesture(t);
  if (armCh.name === 'pace' || armCh.name === 'clip') { legCh.name = 'none'; legCh.manual = false; legCh.until = Math.max(legCh.until, t + 3); }
  for (const [ch, pick] of [[armCh, pickArm], [legCh, pickLeg]]) {
    if (ch.manual) {
      if (t > ch.until) { ch.manual = false; ch.name = 'none'; ch.until = t + 4; }
      continue;
    }
    if (moodOwns(ch)) {     // a mood gesture: plays out, then relaxes (stopped at once if idle animations go off)
      if (t > ch.until || settings.idleGestures === false) { ch.mood = null; ch.name = 'none'; ch.until = t + 3; }
      continue;
    }
    if (!auto) { ch.name = 'none'; ch.until = Math.max(ch.until, t + 3); continue; }
    if (t > ch.until) pick(t);
  }
}

// Called from the right-click menu so each gesture can be previewed on demand.
function playGesture(name) {
  const t = clock.elapsedTime;
  const side = Math.random() < 0.5 ? 'left' : 'right';
  if (name === 'reset') {
    Object.assign(armCh, { name: 'none', manual: true, until: t + 8 });
    Object.assign(legCh, { name: 'none', manual: true, until: t + 8 });
  } else if (name === 'drink' && !propRoot) {
    console.warn('[can] no can is ready, so there is nothing to drink from');
  } else if (name === 'inspect' && !meterRoot) {
    console.warn('[meter] no Divergence Meter is ready (put divergence_meter.glb in models/props)');
  } else if (['hips', 'back', 'front', 'chin', 'hair', 'armswing', 'pace', 'drink', 'inspect'].includes(name)) {
    const len = name === 'hair' ? 4.4 : name === 'drink' ? DRINK_LENGTH + 0.2 : name === 'inspect' ? INSPECT_LENGTH + 0.2 : 10;
    Object.assign(armCh, { name, t0: t, side, manual: true, until: t + len });
    if (name === 'pace') startPace(t);
    if (name === 'drink') lastDrinkAt = t;
    if (name === 'inspect') lastInspectAt = t;
  } else if (['tap', 'legswing'].includes(name)) {
    Object.assign(legCh, { name, t0: t, side, manual: true, until: t + 9 });
  }
}
window.api.on('ui:gesture', playGesture);

// Animation clips (.vrma, see clips.js). A clip takes the arm channel, so no gesture starts while it plays.
let clips = null;        // the clip player, once her model has loaded
let keepOut = null;      // keeps her arms out of her body (keepout.js)
let clipList = [];       // [{ name, url, idle }] from her animations folder
async function refreshClips() {
  try { clipList = await window.api.listClips(); } catch { clipList = []; }
}
async function startClip(url, loop, manual) {
  if (!clips) { console.warn('[clips] clips need a VRM model'); return; }
  const t = clock.elapsedTime;
  Object.assign(armCh, { name: 'clip', t0: t, manual, until: Infinity, side: 'left' });   // held until it has loaded
  try {
    const length = await clips.play(url, { loop });
    if (armCh.name === 'clip') armCh.until = loop ? Infinity : clock.elapsedTime + length;
    console.log('[clips] playing', clipName(url), loop ? '(looping)' : `(${length.toFixed(1)} s)`);
  } catch (err) {
    console.error('[clips] could not play', clipName(url) + ':', err.message || err);
    if (armCh.name === 'clip') Object.assign(armCh, { name: 'none', manual: false, until: clock.elapsedTime + 2 });
  }
}
window.api.on('ui:clip', (msg) => {
  if (msg && msg.url) { startClip(msg.url, !!msg.loop, true); return; }
  if (clips) clips.stop();
  if (armCh.name === 'clip') Object.assign(armCh, { name: 'none', manual: false, until: clock.elapsedTime + 3 });
});

function armTarget(side, t) {
  if (!gestureData.ready) return { ...NEUTRAL, elbow: 0 };
  const base = restPose(side);
  const P = gestureData.poses;
  const ph = side === 'left' ? 0 : Math.PI;
  switch (armCh.name) {
    case 'hips': return { ...NEUTRAL, ...P.hips[side], curl: 1.2 };
    case 'back':
    case 'pace': {   // pacing reuses the hands-behind-back pose, with a slight bob in time with her steps
      const p = { ...NEUTRAL, ...P.back[side], curl: 1.3 };
      p.twist += Math.sin(t * 0.8 + ph) * 0.04;
      // Clasped hands move together: a lazy, playful rock while standing, a little bounce with each step when pacing.
      p.fwd += armCh.name === 'pace' ? 0.05 * Math.sin(2 * pace.phase + 0.5) : 0.05 * Math.sin(t * 1.1);
      return p;
    }
    case 'front': {
      const p = { ...NEUTRAL, ...P.front[side], curl: 1 };
      p.twist += Math.sin(t * 1.3 + ph) * 0.08;
      p.elbow += Math.sin(t * 1.7 + ph) * 0.05;
      return p;
    }
    case 'chin': {   // thinking: hand to chin, the other arm across her waist; a slow tap of the fingers
      if (side !== armCh.side) return { ...NEUTRAL, ...P.chinHold[side], curl: 0.9 };
      const p = { ...NEUTRAL, ...P.chin[side], curl: 1.25 + 0.12 * Math.sin(t * 2.2) };
      p.wx += 0.03 * Math.sin(t * 0.9);
      return p;
    }
    case 'drink':
      return side === 'right' && drinkNow ? drinkNow.pose : base;   // the right hand does the drinking
    case 'inspect':
      return inspectNow ? inspectNow.pose[side] : base;
    case 'armswing': {
      // Playful, kid-like swing: both arms swing together from her relaxed pose, forward and back close to
      // her sides (further forward than back, so the hands clear the coat), the elbows bend on the way up,
      // the shoulders lift a touch at the top, and the wrists flop loosely behind.
      const lag = side === 'left' ? 0 : 0.35;                  // the right arm trails a touch
      const beat = t * SWING_BEAT - lag;
      const swing = Math.sin(beat) + 0.25 * Math.sin(beat * 2 + 0.6);
      const ahead = Math.max(0, swing);
      base.fwd += gestureData.fwdSign[side] * (swing > 0 ? 0.5 : 0.28) * swing * swingAmp;
      base.lower -= 0.05 * ahead * swingAmp;
      base.elbow += 0.3 * ahead * swingAmp;
      base.wy += 0.35 * Math.sin(beat - 1.0) * swingAmp;
      base.shrug += 0.04 * ahead * swingAmp;
      base.curl = 0.75;
      return base;
    }
    case 'hair': {
      if (side !== armCh.side) return base;
      const A = { ...NEUTRAL, ...P.hairA[side], curl: 0.35 };
      const C = { ...NEUTRAL, ...P.hairC[side], curl: 0.35 };
      const B = { ...NEUTRAL, ...P.hairB[side], curl: 0.35 };
      const k = t - armCh.t0;
      if (k < 1.0) return lerpP(base, A, ease(k));            // raise the hand to the front of the temple
      if (k < 1.3) return A;
      if (k < 2.3) {
        // One smooth, curved sweep back over the side of the head and past the ear (a curve through A, C
        // and B), slow at the start and end and quickest in the middle, rather than three straight pieces.
        const u = ease((k - 1.3) / 1.0);
        return lerpP(lerpP(A, C, u), lerpP(C, B, u), u);
      }
      if (k < 2.6) return B;                                  // the hand lingers behind the ear...
      if (k < 3.9) return lerpP(B, base, ease((k - 2.6) / 1.3));   // ...then drops back down
      return base;
    }
    default: return base;
  }
}

// <hover>
// Click-through: the mouse only interacts with her (and the chat panel), not with the
// transparent space around her. Each frame, after drawing, we look at the pixels under the cursor.
function setThrough(through) {
  if (through === clickThrough) return;
  clickThrough = through;
  window.api.setClickThrough(through);
}

function overModel(cx, cy) {
  const canvas = renderer.domElement;
  const rect = canvas.getBoundingClientRect();
  if (cx < rect.left || cx > rect.right || cy < rect.top || cy > rect.bottom) return false;
  const px = Math.round((cx - rect.left) * (canvas.width / rect.width));
  const py = Math.round((rect.bottom - cy) * (canvas.height / rect.height));
  const r = Math.min(9, Math.round(3 * window.devicePixelRatio));   // a small area, so thin hair strands are easy to hit
  const x0 = Math.max(0, px - r), y0 = Math.max(0, py - r);
  const w = Math.min(canvas.width - x0, 2 * r + 1), h = Math.min(canvas.height - y0, 2 * r + 1);
  if (w <= 0 || h <= 0) return false;
  const gl = renderer.getContext();
  gl.readPixels(x0, y0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pickBuf);
  for (let i = 3; i < w * h * 4; i += 4) if (pickBuf[i] > 16) return true;   // anything drawn here?
  return false;
}

// Must run right after renderer.render(), while the drawn pixels can still be read.
function updateHover() {
  if (settings.clickThrough === false || drag) { setThrough(false); return; }
  if (clickThrough === null) setThrough(true);          // start out letting clicks through
  if (!hover.dirty) return;
  hover.dirty = false;
  setThrough(hover.overPanel ? false : !overModel(hover.x, hover.y));
}

document.addEventListener('mousemove', (e) => {
  hover.x = e.clientX;
  hover.y = e.clientY;
  hover.overPanel = !!(e.target.closest && e.target.closest('#chat, #bubble'));
  hover.dirty = true;
});
document.documentElement.addEventListener('mouseleave', () => { hover.dirty = false; setThrough(settings.clickThrough !== false); });
// </hover>

// Frame cap (MAX_FPS in tuning.js). Drawing every Nth screen refresh keeps the motion evenly spaced, which
// looks smoother than skipping refreshes irregularly. The refresh rate is measured, since monitors differ.
let rafLast = 0, rafCount = 0, rafInterval = 1000 / 60;

function frame(now = 0) {
  requestAnimationFrame(frame);
  const gap = now - rafLast;
  rafLast = now;
  if (gap > 0 && gap < 50) rafInterval += (gap - rafInterval) * 0.05;
  const every = Math.max(1, Math.round(1000 / MAX_FPS / rafInterval));
  if (++rafCount % every) return;

  const dt = Math.min(clock.getDelta(), 0.1);   // cap, so a stalled frame can never blow up the physics
  const t = clock.elapsedTime;
  moodWeights = mood.update(t, dt);
  updateAttention(t, dt);
  updatePace(dt, t);
  if (mixer) mixer.update(dt);

  const talking = state === 'talking';
  mouthAmp += ((talking ? 1 : 0) - mouthAmp) * (1 - Math.exp(-dt * 14));   // eases into and out of speaking
  const lips = lipShapes(t, dt);
  // A static model (a .glb/.gltf with no VRM skeleton) floats: a slow, uneven rise and fall with a gentle sway.
  const bob = vrm ? 0 : Math.sin(t * 1.1) * 0.06 + 0.015 * wobble(t * 0.4, 60) + (talking ? Math.abs(Math.sin(t * 9)) * 0.025 : 0);
  const shove = nudge.update(dt);
  pivot.position.y = bob + shove.y;
  pivot.rotation.x = vrm ? 0 : Math.sin(t * 1.1 - 0.9) * 0.025;   // tips a little as she rises and sinks
  pivot.position.x = pace.x * paceW;
  pivot.rotation.y = THREE.MathUtils.degToRad(settings.modelRotation || 0)
    + (vrm ? look.x * 0.06 : Math.sin(t * 0.7) * 0.05 + look.x * 0.2)
    + pace.yaw * paceW;
  tilt += ((state === 'thinking' ? 0.07 : 0) - tilt) * (1 - Math.exp(-dt * 6));
  pivot.rotation.z = tilt + shove.tilt + (vrm ? 0 : Math.sin(t * 0.55) * 0.03);

  if (vrm) {
    breathPhase += dt * (1.45 + 0.25 * wobble(t * 0.3, 20));      // breathing is never perfectly regular
    const breath = Math.sin(breathPhase) * (1 + 0.3 * wobble(t * 0.2, 21));
    runGestures(t);
    const dr = drinkNow = armCh.name === 'drink' && gestureData.ready ? drinkTimeline(t - armCh.t0) : null;
    drinkHead += ((dr ? dr.head : 0) - drinkHead) * (1 - Math.exp(-dt * 6));
    drinkEyes += ((dr ? dr.eyes : 0) - drinkEyes) * (1 - Math.exp(-dt * 8));
    drinkSmile += ((dr ? dr.smile : 0) - drinkSmile) * (1 - Math.exp(-dt * 5));
    drinkTurn += ((dr ? dr.turn : 0) - drinkTurn) * (1 - Math.exp(-dt * 6));
    drinkTilt += ((dr ? dr.tilt : 0) - drinkTilt) * (1 - Math.exp(-dt * 6));
    updateProp(dt, dr);
    const ins = inspectNow = armCh.name === 'inspect' && gestureData.inspect ? inspectTimeline(t - armCh.t0) : null;
    updateMeter(dt, ins);
    const paceAmpW = pace.amp * paceW;       // how much walking is going on right now
    const lw = (1 - 0.85 * paceW) * (1 - 0.9 * inspW);   // she looks ahead while pacing, and at the meter while holding it
    swingAmp += ((armCh.name === 'armswing' ? 1 : 0) - swingAmp) * (1 - Math.exp(-dt * 3));
    const sway = Math.sin(t * SWING_BEAT * 0.5) * swingAmp;        // hips and shoulders rock side to side
    // Weight shift: she holds a stance, then shifts at a random moment; locked to one side during a leg gesture.
    legW += ((legCh.name !== 'none' ? 1 : 0) - legW) * (1 - Math.exp(-dt * 2));
    if (t > stance.next && armCh.name !== 'hips') nextStance(t);
    // With hands on hips she settles fully onto one leg, cocking the other hip.
    const shiftTarget = legCh.name !== 'none' ? (legCh.side === 'left' ? -1 : 1)
      : armCh.name === 'hips' ? Math.sign(stance.target || 1) : stance.target;
    shiftEff = springStep(shiftSpr, shiftTarget, dt, 2.4, 0.9);
    const shift = shiftEff;
    const pt = postureTarget(t);
    const lean = springStep(posture.lean, pt.lean, dt, 3, 0.9);
    const postHX = springStep(posture.headX, pt.headX, dt, 3.5, 0.85);
    const postHZ = springStep(posture.headZ, pt.headZ, dt, 3.5, 0.85);
    const postHY = springStep(posture.headY, pt.headY, dt, 3.5, 0.85);
    const nod = mouthAmp * wobble(t * 2.3, 40) * 0.05;
    const hm = moodHead ? headMove(moodHead.kind, t - moodHead.t0) : { x: 0, y: 0, z: 0 };   // a shake, nod or tilt

    // Torso: breathing plus a gentle weight shift, so she is never perfectly symmetrical.
    const { hips, spine, chest, neck, head } = bones;
    const hipsYaw = shift * 0.02 + sway * 0.07 - 0.08 * paceAmpW * Math.sin(pace.phase) + wobble(t * 0.4, 5) * 0.012;
    const hipsRoll = -shift * 0.025 + sway * 0.035 + 0.035 * paceAmpW * Math.cos(pace.phase) + wobble(t * 0.45, 6) * 0.008;
    if (hips) hips.rotation.set(0, hipsYaw, hipsRoll);
    if (spine) {
      spine.rotation.set(
        breath * 0.01 - 0.07 * paceW + lean * 0.6 + wobble(t * 0.6, 7) * 0.008,
        -shift * 0.015 + 0.06 * paceAmpW * Math.sin(pace.phase) + wobble(t * 0.5, 8) * 0.01,
        shift * 0.02 + wobble(t * 0.55, 9) * 0.008
      );
    }
    if (chest) chest.rotation.set(breath * 0.015 + lean * 0.5 + wobble(t * 0.65, 10) * 0.008, 0, shift * 0.01 + wobble(t * 0.7, 14) * 0.006);

    // Legs: a relaxed stance instead of two straight pillars. One leg carries the weight
    // (nearly straight) while the other rests with a soft knee, and they swap slowly.
    let minDrop = Infinity;
    const bounce = swingAmp * (0.5 - 0.5 * Math.cos(t * SWING_BEAT * 2)); // little knee bounce on the beat
    for (const side of ['left', 'right']) {
      const L = legRig[side];
      if (!L) continue;
      const s = side === 'left' ? 1 : -1;
      const relax = side === 'left' ? 0.5 * (1 - shift) : 0.5 * (1 + shift); // 0 = bearing weight, 1 = resting
      let a = 0.03 + 0.09 * relax;      // thigh swings forward
      let b = 0.06 + 0.16 * relax;      // knee bends
      const abd = 0.035 + 0.03 * relax; // feet a little apart
      a += 0.03 * bounce;
      b += 0.06 * bounce;
      let tap = 0;
      if (legCh.name !== 'none' && side === legCh.side) {
        const k = t - legCh.t0;
        if (legCh.name === 'tap') {
          const burst = Math.min(1, Math.max(0, (Math.sin(k * 0.8) + 0.3) * 3)); // taps come in little bursts
          tap = legW * gestureData.toeSign[side] * 0.32 * Math.max(0, Math.sin(k * 7.5)) * burst;
        } else if (legCh.name === 'legswing') {
          const sw = Math.sin(k * 2.0);
          a += legW * 0.2 * sw;
          b += legW * 0.2 * (0.5 - 0.5 * sw);
        }
      }
      let abdUse = abd;
      if (paceW > 0.002) {       // walking: swing each leg, bending the knee as it passes under her
        const ph = pace.phase + (side === 'left' ? 0 : Math.PI);
        const walkA = 0.02 + PACE_HIP_SWING * pace.amp * Math.sin(ph);
        const walkB = 0.06 + 0.7 * pace.amp * Math.pow(Math.max(0, Math.cos(ph)), 1.3);
        a += (walkA - a) * paceW;
        b += (walkB - b) * paceW;
        tap += paceW * pace.amp * gestureData.toeSign[side] * (0.3 * Math.max(0, Math.sin(ph)) - 0.45 * Math.max(0, -Math.sin(ph)));
        abdUse = abd * (1 - 0.6 * paceW);
      }
      // (VRM 0.x bones face -Z, with the model's left side on -X, so the signs below are mirrored.)
      L.upper.rotation.set(a, s * 0.07 - hipsYaw, -s * abdUse - hipsRoll); // slight toe-out, cancels hip sway
      L.lower.rotation.set(-b, 0, 0);
      L.foot.rotation.set(b - a + tap, 0, s * abdUse);                      // keeps each foot flat
      minDrop = Math.min(minDrop, L.thigh * (1 - Math.cos(a)) + L.shin * (1 - Math.cos(b - a)));
    }
    if (hips && Number.isFinite(minDrop)) hips.position.y = hipsBaseY - minDrop; // keep her on the ground

    // Head and neck: cursor tracking layered over slow, uneven drift.
    if (neck) neck.rotation.set(-look.y * 0.1 * lw + wobble(t * 0.9, 11) * 0.015, look.x * 0.15 * lw, wobble(t * 0.8, 12) * 0.012);
    if (head) {
      head.rotation.set(
        -look.y * 0.15 * lw - 0.12 * paceW + drinkHead + inspHead + postHX + hm.x + wobble(t * 0.9, 1) * 0.025 + nod + 0.02 * paceAmpW * Math.sin(2 * pace.phase),   // dips a little while pacing
        look.x * 0.25 * lw + postHY + hm.y + wobble(t * 0.8, 2) * 0.04 - drinkTurn * DRINK_TUNE.headTurn + inspTurn * 0.18,   // turns towards her right to drink
        wobble(t * 0.7, 3) * 0.03 + (state === 'thinking' ? 0.08 : 0) + sway * 0.08 + postHZ + hm.z - drinkTilt * DRINK_TUNE.headTilt + inspTilt * METER_TUNE.headTilt // head tilts with the sway; towards her right shoulder to drink
      );
    }

    // Shoulders up when surprised: a quick lift as the mood arrives, settling to a little.
    let moodShrug = 0;
    for (const [m, w] of Object.entries(moodWeights)) {
      const amt = (MOOD_BODY[m] && MOOD_BODY[m].shrug) || 0;
      if (amt) moodShrug += w * amt * 0.14 * (0.4 + 0.6 * Math.exp(-2 * Math.max(0, t - mood.changedAt)));
    }

    // Arms: smoothly follow whichever gesture is playing (or the relaxed neutral pose),
    // with a tiny sway from the breathing on top.
    wigAmp += ((armCh.name === 'front' ? 0.2 : 0.06) - wigAmp) * (1 - Math.exp(-dt * 3));
    for (const side of ['left', 'right']) {
      const pose = armPose[side];
      if (!pose) continue;
      const s = pose.sign;
      const es = gestureData.elbowSign[side];
      const ph = side === 'left' ? 0 : 1.2;
      const sh = bones[side + 'Shoulder'], up = bones[side + 'UpperArm'], lo = bones[side + 'LowerArm'];
      const sd = side === 'left' ? 0 : 5;
      const cur = armCur[side] || (armCur[side] = { ...NEUTRAL });
      const sp = armSpr[side] || (armSpr[side] = Object.fromEntries(PKEYS.map((key) => [key, { x: NEUTRAL[key], v: 0 }])));
      const tgt = armTarget(side, t);
      const quick = armCh.name === 'hair' ? 2.2 : armCh.name === 'armswing' ? 3 : armCh.name === 'drink' || armCh.name === 'inspect' ? 2 : 1;   // keyframed gestures chase faster
      for (const key of PKEYS) cur[key] = springStep(sp[key], tgt[key] ?? cur[key], dt, ARM_OMEGA[key] * quick, ARM_DAMPING);
      if (sh) sh.rotation.z = (gestureData.shrugSign[side] || -s) * (cur.shrug + moodShrug + (0.5 + 0.5 * breath) * 0.012);   // lifts with the arm, and a little on each breath in
      if (up) up.rotation.set(cur.fwd + wobble(t * 0.8, 13 + sd) * 0.02, cur.twist, s * cur.lower + s * (Math.sin(breathPhase + ph) * 0.012 + shift * 0.01 + wobble(t * 0.7, 15 + sd) * 0.015));
      if (lo) lo.rotation.set(0, es * (cur.elbow + wobble(t * 0.9, 16 + sd) * 0.03), 0);
      const hd = bones[side + 'Hand'];
      if (hd) hd.rotation.set(cur.wx, cur.wy, cur.wz);
      for (const f of fingerRig[side]) {
        const wiggle = wigAmp * Math.sin(t * 2.5 + f.idx * 0.9 + ph) + 0.05 * wobble(t * 0.8, 20 + f.idx + sd);   // fingers are never quite still
        f.nd.rotation.set(0, 0, s * fingerAngle(f.amt * (cur.curl + wiggle), f.grip, cur.grip));
      }
    }

    // Eyes follow whatever has her attention, a beat ahead of the head.
    const faceX = Math.sin(pace.yaw);         // which way she faces on screen while pacing
    gaze.position.set(
      eye.x * 1.5 * lw + paceW * (pivot.position.x + faceX * 1.5),
      0.8 - eye.y * 0.9 * lw - 0.12 * paceW,
      3 * (1 - paceW * Math.abs(faceX))
    );
    // A mood can steer her eyes: away (flustered, to the side and down) or up (thinking).
    for (const [m, w] of Object.entries(moodWeights)) {
      const g = MOOD_BODY[m] && MOOD_BODY[m].gaze;
      if (g === 'away') gaze.position.add(_moodGaze.set(1.4 * moodGazeSide, -0.5, 0).multiplyScalar(w));
      if (g === 'up') gaze.position.add(_moodGaze.set(0.7 * moodGazeSide, 0.9, 0).multiplyScalar(w));
    }
    if (meterRoot && inspW > 0.01) {          // her eyes on the meter while she holds it
      gaze.position.lerp(meterRoot.getWorldPosition(_meterPos), Math.min(1, inspW * meterVis));
    }

    const em = vrm.expressionManager;
    if (em) {
      // Smooth blinks, with the occasional double blink.
      if (t > nextBlink) {
        blinkStart = t;
        blinkLen = between(0.14, 0.22);
        nextBlink = t + (Math.random() < 0.2 ? 0.35 : 2.5 + Math.random() * 3.5);
      }
      const p = (t - blinkStart) / blinkLen;
      em.setValue('blink', Math.max(p >= 0 && p <= 1 ? Math.sin(p * Math.PI) : 0, drinkEyes));   // eyes half shut while she drinks
      for (const k of VOWELS) em.setValue(k, lips[k]);
      // Her own resting expressions, faded out as a mood takes over her face (mood/faces.js).
      const P = METER_TUNE.puzzled;
      const moodTotal = Math.min(1, Object.values(moodWeights).reduce((a, b) => a + b, 0));
      const own = 1 - moodTotal;
      const face = {
        happy: own * (Math.max(0.35 * swingAmp, 0.15 * paceW, 0.5 * drinkSmile) + 0.06 * Math.max(0, wobble(t * 0.1, 51))),
        relaxed: own * (0.12 + 0.08 * wobble(t * 0.15, 50)) * (1 - inspPuzzle),   // a faint, slowly drifting expression
        // Puzzled: a slight frown (brows drawn down) and, as she peers in, a flicker of surprise.
        angry: own * 0.35 * P * inspPuzzle * (0.85 + 0.15 * wobble(t * 0.5, 52)),
        surprised: own * 0.5 * P * inspSurprise
      };
      for (const [k, v] of Object.entries(faceValues(moodWeights, { mouthAmp, has: moodFaceNames }))) face[k] = (face[k] || 0) + v;
      for (const k of moodFaceUsed) if (!(k in face)) face[k] = 0;   // a mood that has faded leaves nothing behind
      for (const [k, v] of Object.entries(face)) { em.setValue(exprAlias[k.toLowerCase()] || k, Math.min(1, v)); moodFaceUsed.add(k); }
      if (blush) blush.set(faceBlush(moodWeights));
    }
    if (clips) {
      if (armCh.name !== 'clip' && clips.target > 0) clips.stop();   // a gesture or reply took over: blend back out
      clips.update(dt);
    }
    if (keepOut) keepOut.apply(dt, clips && clips.weight > 0.01 ? 0 : 0.01);          // last word on the arms: never inside her body or coat
    pushHair(dt);
    vrm.update(dt);
  } else if (headBone) {
    tmpE.set(look.y * 0.25, look.x * 0.4, 0);
    tmpQ.setFromEuler(tmpE);
    headBone.quaternion.copy(headBase).multiply(tmpQ);
  }

  if (morphs.blink.length || morphs.mouth.length) {
    if (t > nextBlink) { blinkEnd = t + 0.12; nextBlink = t + 2.5 + Math.random() * 3; }
    setMorph(morphs.blink, t < blinkEnd ? 1 : 0);
    setMorph(morphs.mouth, lips.level * 0.8);
  }

  renderer.render(scene, camera);
  updateHover();
  chrome.drawVoice(mouthAmp * (0.25 + 0.75 * lips.level), t);
}

applyFraming();
applyScale(settings.effectiveScale || 1);
resize();
await loadModel();
frame();
// ---------------------------------------------------------------- dragging / clicking
stage.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  stage.setPointerCapture(e.pointerId);
  drag = { x: e.screenX, y: e.screenY, moved: 0, started: false };
});
stage.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const dx = e.screenX - drag.x, dy = e.screenY - drag.y;
  drag.moved += Math.abs(dx) + Math.abs(dy);
  if (drag.moved > 6) {
    stage.classList.add('dragging');
    if (!drag.started) { drag.started = true; window.api.dragStart(); touched('drag'); }   // the main process follows the cursor itself
    window.api.dragMove();
  }
  drag.x = e.screenX; drag.y = e.screenY;
});
const endDrag = (clicked) => {
  if (drag && drag.started) { window.api.dragEnd(); putDown(); }
  if (clicked && drag && drag.moved <= 6) { toggleChat(); touched('click'); }
  drag = null;
  stage.classList.remove('dragging');
};
stage.addEventListener('pointerup', () => endDrag(true));
stage.addEventListener('pointercancel', () => endDrag(false));
stage.addEventListener('contextmenu', (e) => { e.preventDefault(); window.api.showMenu(); });

// ---------------------------------------------------------------- chat
const chat = $('chat'), log = $('log'), input = $('input');
let chatOpen = false;

function toggleChat(force) {
  chatOpen = typeof force === 'boolean' ? force : !chatOpen;
  chat.hidden = !chatOpen;
  if (chatOpen) bubble.hide();          // the line is in the chat too
  window.api.setExpanded(chatOpen);
  chrome.setChatOpen(chatOpen);
  if (chatOpen) { setTimeout(() => input.focus(), 50); }
}

function addMsg(kind, text) {
  const d = document.createElement('div');
  d.className = 'msg ' + kind;
  d.textContent = text;
  log.appendChild(d);
  log.scrollTop = log.scrollHeight;
  return d;
}

// Her natural voice (speech/): downloaded on request, picked in Settings > Voice as "kokoro:<id>".
const speechEngine = createSpeechEngine({ makeWorker: () => new Worker(new URL('./speech/worker.js', import.meta.url), { type: 'module' }) });
let speechFiles = { state: 'none', voices: [] };
window.api.on('speech:status', (s) => { speechFiles = s; });
window.api.speechStatus().then((s) => { speechFiles = s; });
// The main process is about to move, replace or delete the files.
window.api.on('speech:release', () => { stopSpeaking(); speechEngine.stop(); window.api.speechReleased(); });

// The voice of the reply being spoken, { name, pitch, rate }: chosen when it starts, so switching her mode halfway
// does not change it. active: the mode the reply was written in (settings.active), or just { voice }.
let chosen = { name: '', pitch: 1.1, rate: 1.05 };
function voiceFor(active) {
  const usual = { name: settings.voiceName || '', pitch: Number(settings.voicePitch) || 1.1, rate: Number(settings.voiceRate) || 1.05 };
  return chooseVoice(usual, active.voice, (name) => (name.startsWith('kokoro:')
    ? speechFiles.voices.some((v) => 'kokoro:' + v.id === name)
    : speechSynthesis.getVoices().some((v) => v.name === name)));
}

// The id of the natural voice to use, or null for a Windows voice (also when its files are gone).
function naturalVoice({ name } = chosen) {
  if (!name.startsWith('kokoro:')) return null;
  const id = name.slice('kokoro:'.length);
  return speechFiles.voices.some((v) => v.id === id) ? id : null;
}
// Loading takes a few seconds, so it starts as soon as an answer is on its way.
function warmSpeech(voice = voiceFor(settings.active)) {
  if (!naturalVoice(voice)) return;
  speechEngine.warm({
    device: speechFiles.engine === 'gpu' ? 'webgpu' : 'wasm',
    modelUrl: 'app://local/speechdata/' + speechFiles.modelFile,
    voicesUrl: 'app://local/speechdata/voices/'
  }).catch(() => {});                               // speaking finds out too, and falls back to Windows
}

// Picks a good female English voice if none is chosen in Settings.
function pickDefaultVoice(voices) {
  const english = voices.filter((v) => /^en[-_]/i.test(v.lang));
  const pool = english.length ? english : voices;
  const prefer = [/aria/i, /jenny/i, /zira/i, /samantha/i, /hazel/i, /susan/i, /female/i];
  for (const re of prefer) {
    const v = pool.find((x) => re.test(x.name));
    if (v) return v;
  }
  return pool[0] || null;
}
function getVoice() {
  const voices = speechSynthesis.getVoices();
  if (chosen.name) {
    const name = chosen.name.startsWith('kokoro:') ? settings.voiceNameBefore : chosen.name;
    const v = voices.find((x) => x.name === name);
    if (v) return v;
  }
  return pickDefaultVoice(voices);
}

// A reply is spoken one mood section at a time (mood/speaker.js), so each mood starts with its words.
function windowsUtterance(text) {
  const u = new SpeechSynthesisUtterance(text);
  const voice = getVoice();
  if (voice) { u.voice = voice; u.lang = voice.lang; }
  u.pitch = chosen.pitch;
  u.rate = chosen.rate;
  windowsMouth.attach(u);
  return u;
}
const speaker = 'speechSynthesis' in window ? createSectionSpeaker({
  synth: createRouter({
    natural: createNaturalSynth({ engine: speechEngine, audio: speechAudio, mouth }),
    windows: speechSynthesis,
    toWindows: windowsUtterance,
    onProblem: (message) => window.api.speechProblem(message)
  }),
  makeUtterance: (text) => {
    const voice = naturalVoice();
    return voice ? { natural: true, text, voice, rate: chosen.rate } : windowsUtterance(text);
  }
}) : null;
let speechRun = null, speechToken = null;
function stopSpeaking() { if (speechRun) speechRun.cancel(); }
function speak(text, sections = [{ mood: null, text }], active = settings.active) {
  if (!speaker) return;
  chosen = voiceFor(active);
  warmSpeech(chosen);
  const token = speechToken = {};          // only the newest reply may touch the listener and her state
  const finish = () => {
    if (speechToken !== token) return;
    speechToken = null;
    listener.resume();
    if (!busy) state = 'idle';             // not if she is already thinking about the next message
    if (mood.current !== 'neutral') mood.release(clock.elapsedTime, HOLD_AFTER_SPEECH);
  };
  speechRun = speaker.speak(sections, {
    onStart: () => { if (speechToken !== token) return; listener.pause(); state = 'talking'; },   // she must not hear herself
    onSection: (i, m) => { if (speechToken === token && m && settings.moods !== false) setMood(m); },
    onEnd: finish
  });
  if (!sections.some((s) => s.text && s.text.trim())) finish();   // nothing to say
}

let streamEl = null, streamStrip = null;
window.api.on('chat:delta', (t) => {
  if (!streamEl || !streamStrip) return;
  const { text, moods } = streamStrip.push(t);   // mood tags never show
  if (text) {
    if (streamEl.textContent === '...') streamEl.textContent = '';
    streamEl.textContent += text;
  }
  log.scrollTop = log.scrollHeight;
  if (!settings.voiceEnabled) {
    state = 'talking';
    if (settings.moods !== false) for (const m of moods) setMood(m.mood);   // voice off: as the words appear
  }
});

// Typed and spoken messages both come through here, and go to her one at a time.
const sendQueue = createSendQueue(sendNow);
function submitText(text) {
  const el = addMsg('user', text);
  if (settings.voiceEnabled) warmSpeech();
  if (busy || sendQueue.pending) el.classList.add('waiting');
  log.scrollTop = log.scrollHeight;
  return sendQueue.push({ text, el });
}

function sendMessage() {
  const text = input.value.trim();
  if (!text) return;
  input.value = '';
  submitText(text);
}

// She switched her mode: a small mark with its name.
function modeBadge(name) {
  const badge = document.createElement('span');
  badge.className = 'noted modebadge';
  badge.textContent = / mode$/i.test(name) ? name : name + ' mode';
  return badge;
}

async function sendNow({ text, el }) {
  el.classList.remove('waiting');
  busy = true;
  streamEl = addMsg('bot', '...');
  streamStrip = createTagStripper();
  state = 'thinking';
  chrome.thinking(true);

  let res;
  try {
    res = await window.api.send(text);
  } catch (err) {
    res = { error: 'Something went wrong: ' + (err && err.message ? err.message : err) };
  }
  busy = false;
  chrome.thinking(false);

  if (res.error) {
    streamEl.remove();
    if (res.switched) addMsg('bot', '').append(modeBadge(res.switched));
    addMsg('err', res.error);
    state = 'idle';
    mood.clear();
  } else {
    // Mood sections: from her tags, or a guess for any text that came without one.
    const moodsOn = settings.moods !== false;
    const { sections } = parseReply(res.text);
    const parts = sections.map((s) => ({ mood: moodsOn ? s.mood || guessMood(s.text, res.active.rare) : null, text: s.text }));
    const shown = parts.map((s) => s.text).join(' ');
    streamEl.textContent = shown || '...';
    if (res.switched) streamEl.append(' ', modeBadge(res.switched));
    if (res.noted && res.noted.length) {   // she saved something: a small "noted" mark, the facts on hover
      const badge = document.createElement('span');
      badge.className = 'noted';
      badge.textContent = 'noted';
      badge.title = res.noted.map((f) => f.text).join('\n');
      streamEl.append(' ', badge);
    }
    for (const b of res.tools || []) {     // what she did with her tools: a badge each, red when it failed
      const badge = document.createElement('span');
      badge.className = 'toolbadge ' + b.kind;
      badge.textContent = b.text;
      badge.title = b.text;
      streamEl.append(' ', badge);
    }
    // Her face ends on what happened last with her tools: the tool's mood, or annoyed if you declined.
    const lastTool = (res.tools || []).filter((b) => b.kind === 'ok' || b.kind === 'declined').pop();
    const toolMood = !lastTool ? null : lastTool.kind === 'declined' ? 'annoyed' : (TOOL_REACT[lastTool.tool] || [])[0];
    if (settings.voiceEnabled) speak(shown, parts, res.active);
    else {
      const last = parts[parts.length - 1];
      if (last && last.mood) setMood(last.mood);
      if (toolMood && moodsOn) setMood(toolMood);
      if (mood.current !== 'neutral') mood.release(clock.elapsedTime, holdAfterReading(shown.length));
      setTimeout(() => { if (!busy) state = 'idle'; }, 600);
    }
  }
  streamEl = null;
  streamStrip = null;
  log.scrollTop = log.scrollHeight;
}

// ---------------------------------------------------------------- tools
// The main process runs her tools (tools/runner.js). Here: the Allow/Deny card, her reactions, and the line
// she says when a timer or reminder goes off.
const TOOL_REACT = {   // tool -> [mood, gesture]
  timers: ['smug', 'hips'], openSite: ['happy', 'hair'], openApp: ['happy', 'hair'], openFile: ['happy', 'hair'],
  clipboardSet: ['neutral', 'front'], clipboardRead: ['neutral', 'front'], screen: ['thinking', 'chin'], weather: ['curious', 'back']
};
function react(moodName, gesture, hold = 6) {
  const t = clock.elapsedTime;
  if (moodName && settings.moods !== false) { setMood(moodName, t); mood.release(t, hold); }
  // Gestures need a VRM's skeleton and idle animations on; otherwise only her face changes.
  if (gesture && vrm && settings.idleGestures !== false) playGesture(gesture);
}
window.api.on('tools:react', (tool) => { const r = TOOL_REACT[tool]; if (r) react(r[0], r[1]); });

const toolCards = new Map();   // id -> card element
window.api.on('tools:confirm', (c) => {
  toggleChat(true);
  const card = document.createElement('div');
  card.className = 'toolcard';
  const title = document.createElement('b');
  title.textContent = c.title;
  const detail = document.createElement('div');
  detail.className = 'detail';
  detail.textContent = c.detail || '';
  card.append(title, detail);
  if (c.note) { const n = document.createElement('small'); n.className = 'note'; n.textContent = c.note; card.append(n); }
  const btns = document.createElement('div');
  btns.className = 'btns';
  const deny = document.createElement('button');
  deny.className = 'quiet'; deny.type = 'button'; deny.textContent = 'Deny';
  const allow = document.createElement('button');
  allow.type = 'button'; allow.textContent = 'Allow';
  deny.addEventListener('click', () => window.api.toolsAnswer(c.id, false));
  allow.addEventListener('click', () => window.api.toolsAnswer(c.id, true));
  btns.append(deny, allow);
  card.append(btns);
  log.appendChild(card);
  log.scrollTop = log.scrollHeight;
  toolCards.set(c.id, card);
  react('curious', null, 60);      // she waits for your answer
  setTimeout(() => allow.focus(), 60);
});
function closeCard(id, outcome) {
  const card = toolCards.get(id);
  if (!card) return;
  toolCards.delete(id);
  card.classList.add('done');
  const o = document.createElement('small');
  o.className = 'outcome';
  o.textContent = outcome;
  card.append(o);
}
window.api.on('tools:closed', ({ id, allow }) => {
  closeCard(id, allow ? 'Allowed.' : 'Denied.');
  if (!allow) react('annoyed', null);
});
window.api.on('tools:expired', (id) => { closeCard(id, 'No answer within a minute, so I didn\'t.'); react('annoyed', null); });
window.api.on('tools:showChat', () => toggleChat(true));
window.api.on('tools:due', ({ text }) => {
  toggleChat(true);
  addMsg('bot', text).classList.add('due');
  react('surprised', 'tap', 8);
  if (settings.voiceEnabled && !busy) speak(text, [{ mood: settings.moods !== false ? 'surprised' : null, text }]);
});

// ---------------------------------------------------------------- acting on her own
// The main process decides when (reactions/*.js). Here: showing and saying the line, and clicks and drags.
const bubble = createBubble({
  el: $('bubble'),
  setHeight: (h) => {
    // Seen full length there is empty space over her head, so the bubble comes down into it.
    const room = h && Math.max(0, h - (settings.framing === 'upper' ? 0 : Math.round(stage.clientHeight * 0.1)));
    if (h) document.documentElement.style.setProperty('--bubble-h', room + 'px');
    window.api.setBubble(room);
  },
  onOpen: () => toggleChat(true),
  isSpeaking: () => !!speechToken
});

// In the middle of something with you: she does not start on anything else.
const inConversation = () => busy || !!speechToken || state !== 'idle' || sendQueue.pending > 0 || toolCards.size > 0 ||
  ['recording', 'transcribing'].includes(listener.state);
let toldBlocked = null;
setInterval(() => {
  const b = inConversation();
  if (b !== toldBlocked) { toldBlocked = b; window.api.reactionBlocked(b); }
}, 500);

function sayOnHerOwn({ text, mood: lineMood }) {
  const m = settings.moods !== false ? lineMood || guessMood(text, settings.active.rare) : null;
  addMsg('bot', text);                  // always in the chat, so you can still find it later
  if (!chatOpen) bubble.show(text);
  if (settings.voiceEnabled) speak(text, [{ mood: m, text }]);
  else if (m) react(m, null, holdAfterReading(text.length));
}
window.api.on('reactions:line', (line) => {
  const ok = !inConversation();
  if (ok) sayOnHerOwn(line);
  window.api.reactionShown(line.id, ok);
});

// Clicked or picked up: a small movement and a look, and now and then a line.
let heldUp = false;                     // she minded being picked up, so she also minds being put down
async function touched(kind) {
  if (inConversation()) return;
  const r = await window.api.reactionTouch(kind, kind === 'click' && chatOpen);
  if (!r.react || inConversation()) return;
  if (settings.idleGestures !== false) nudge.kick(kind === 'drag' ? 'lift' : r.poked ? 'poked' : 'click');
  if (kind === 'drag') heldUp = !!drag;
  if (r.line) sayOnHerOwn(r.line);
  else if (mood.current === 'neutral') react(kind === 'drag' ? 'surprised' : 'curious', null, kind === 'drag' ? 30 : 3);
}
function putDown() {
  if (!heldUp) return;
  heldUp = false;
  if (settings.idleGestures !== false) nudge.kick('drop');
  if (!inConversation() && !bubble.visible) react('annoyed', null, 3);
}

$('sendBtn').addEventListener('click', sendMessage);
input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) sendMessage(); });

addMsg('bot', 'Hi. Click me any time, or press Ctrl+Alt+Space. Right-click for settings.').classList.add('empty');

// ---------------------------------------------------------------- settings
// Settings open in their own window beside her (renderer/settings.html).
$('gearBtn').addEventListener('click', () => window.api.openSettings());

// "Test voice" in Settings: she says it with the voice settings on screen there, without saving them.
window.api.on('ui:testVoice', (v) => {
  const text = "Relativity Theory... it's so romantic. But it's just so tragic too";
  speak(text, undefined, { voice: { name: v.voiceName, pitch: v.voicePitch, rate: v.voiceRate } });
});

window.api.on('settings:changed', (s) => {
  settings = s;
  chrome.applyTheme(s.theme);
  applyFraming();
  applyScale(s.effectiveScale || 1);
  if (!s.voiceEnabled) stopSpeaking();
  if (s.moods === false) stopMoods();
  applyVoiceInput();
});
window.api.on('cursor', (c) => { lookTarget.x = c.x; lookTarget.y = c.y; attention.lastCursorAt = clock.elapsedTime; });
window.api.on('ui:toggleChat', () => toggleChat());

// ---------------------------------------------------------------- talking to her (voice input)
const listener = createListener({
  api: window.api,
  onState: (s) => {
    chrome.setMic(s);
    if (s === 'recording') {
      toggleChat(true);
      lookTarget.x = 0; lookTarget.y = 0;            // she looks at you while you talk to her
      attention.lastCursorAt = clock.elapsedTime;
    }
  },
  onText: (text) => { toggleChat(true); submitText(text); },
  onError: (message) => { toggleChat(true); addMsg('err', message); log.scrollTop = log.scrollHeight; }
});
let voiceKey = null;
function applyVoiceInput() {
  const key = settings.voiceInput ? [settings.wakeWords !== false, settings.micDeviceId || ''].join('|') : '';
  if (key === voiceKey) return;                     // only restart when something that matters changed
  voiceKey = key;
  if (key) listener.start({ deviceId: settings.micDeviceId || '', wakeWords: settings.wakeWords !== false });
  else listener.stop();
}
window.api.on('ui:pushToTalk', () => {
  stopSpeaking();
  listener.pushToTalk();
});
applyVoiceInput();
window.api.on('ui:cleared', () => { log.innerHTML = ''; });
