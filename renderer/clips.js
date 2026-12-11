// Animation clips: .vrma files (VRM Animation, made in VRoid Studio, Blender, motion capture apps...) and
// Mixamo .fbx files (mixamo.com), which are converted onto her skeleton when loaded.
// A clip plays on top of her own procedural animation and blends in and out of it, so it starts and ends
// smoothly from whatever she was doing. Only her body moves with the clip: blinking, lip sync, expressions
// and where her eyes look stay her own. A clip that moves only some bones (say, one arm) leaves the rest
// of her to her own animation.
//
// The tracks are sampled here directly rather than through THREE.AnimationMixer: the mixer only writes a
// bone when the clip's value changes, and her own animation rewrites every bone every frame, so any part
// of a clip that holds still would be lost.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMAnimationLoaderPlugin, createVRMAnimationHumanoidTracks } from '@pixiv/three-vrm-animation';

const SKIP_BONES = new Set(['leftEye', 'rightEye']);   // her eyes keep following whatever has her attention
const MIN_PLAY = 2.5;   // seconds: shorter clips are repeated until they have played this long
const smooth = (k) => k * k * (3 - 2 * k);

const _own = new THREE.Quaternion(), _a = new THREE.Quaternion(), _b = new THREE.Quaternion();
const _ownHips = new THREE.Vector3(), _da = new THREE.Vector3(), _db = new THREE.Vector3();

export class ClipPlayer {
  constructor(vrm, { fade = 0.45 } = {}) {
    this.vrm = vrm;
    this.fade = fade;                 // seconds to blend in, out, or from one clip to the next
    this.hips = vrm.humanoid.getNormalizedBoneNode('hips');
    this.cache = new Map();           // url -> Promise of a loaded clip
    this.cur = null;                  // { clip, time, loop } playing now
    this.prev = null;                 // the clip being blended away from, during a switch
    this.xfade = 1;                   // 0..1 from prev to cur
    this.weight = 0;                  // 0 = only her own animation, 1 = only the clip
    this.target = 0;
    this.loader = new GLTFLoader();
    this.loader.register((parser) => new VRMAnimationLoaderPlugin(parser));
  }

  // Loads a clip once and keeps it for next time: a .vrma, or a Mixamo .fbx.
  load(url) {
    if (!this.cache.has(url)) {
      const p = (/\.fbx$/i.test(url) ? this.loadMixamo(url) : this.loadVrma(url))
        .then(({ rotation, hipsTrack, duration }) => this.prepare(url, rotation, hipsTrack, duration));
      p.catch(() => this.cache.delete(url));   // a fixed file can be tried again
      this.cache.set(url, p);
    }
    return this.cache.get(url);
  }

  async loadVrma(url) {
    const gltf = await this.loader.loadAsync(url);
    const anim = gltf.userData.vrmAnimations && gltf.userData.vrmAnimations[0];
    if (!anim) throw new Error('not a VRM animation (.vrma) file');
    const { rotation, translation } = createVRMAnimationHumanoidTracks(anim, this.vrm.humanoid, this.vrm.meta.metaVersion);
    return { rotation, hipsTrack: translation.get('hips'), duration: anim.duration };
  }

  async loadMixamo(url) {
    if (!this.fbxLoader) {
      const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js');   // only loaded if a .fbx is used
      this.fbxLoader = new FBXLoader();
    }
    const asset = await this.fbxLoader.loadAsync(url);
    return mixamoTracks(asset, this.vrm);
  }

  // Turns bone tracks into what update() samples: an interpolant per bone node.
  prepare(url, rotation, hipsTrack, duration) {
    const rot = new Map();
    for (const [bone, track] of rotation) {
      const node = this.vrm.humanoid.getNormalizedBoneNode(bone);
      if (node && !SKIP_BONES.has(bone)) rot.set(node, track.createInterpolant());
    }
    const hips = hipsTrack ? hipsTrack.createInterpolant() : null;
    const hipsStart = hipsTrack ? new THREE.Vector3().fromArray(hipsTrack.values, 0) : null;   // she moves relative to where it starts
    if (!rot.size && !hips) throw new Error('the clip moves none of her bones');
    return { url, duration: Math.max(duration, 0.05), rot, hips, hipsStart };
  }

  // Plays a clip once (or over and over with loop), blending in from whatever she is doing.
  // A very short clip (a single wave cycle, say) is repeated until it has played for at least
  // MIN_PLAY seconds, so it is not over before it has blended in.
  // Resolves to how long it will play, in seconds (one cycle when looping).
  async play(url, { loop = false } = {}) {
    const clip = await this.load(url);
    if (this.cur && this.weight > 0.01) { this.prev = this.cur; this.xfade = 0; }   // switch smoothly
    else { this.prev = null; this.xfade = 1; }
    const reps = Math.max(1, Math.ceil(MIN_PLAY / clip.duration - 1e-6));
    this.cur = { clip, time: 0, wrap: loop || reps > 1, left: loop ? Infinity : reps * clip.duration };
    this.target = 1;
    return loop ? clip.duration : this.cur.left;
  }

  // Blends back to her own animation.
  stop() { this.target = 0; if (this.cur) this.cur.left = 0; }

  get playing() { return this.target > 0 || this.weight > 0.001; }

  static advance(p, dt) {
    p.time += dt;
    p.left -= dt;
    if (p.wrap) p.time %= p.clip.duration;
    else p.time = Math.min(p.time, p.clip.duration);
  }

  // Call after her own animation has posed the bones and before vrm.update(): mixes the clip in.
  update(dt) {
    const cur = this.cur;
    if (!cur) return;
    ClipPlayer.advance(cur, dt);
    if (cur.left <= this.fade) this.target = 0;   // ends: blend out in time
    const prev = this.prev;
    if (prev) {
      ClipPlayer.advance(prev, dt);
      this.xfade = Math.min(1, this.xfade + dt / this.fade);
      if (this.xfade >= 1) this.prev = null;
    }
    const step = dt / this.fade;
    this.weight = this.target > this.weight ? Math.min(this.target, this.weight + step) : Math.max(this.target, this.weight - step);
    if (this.weight <= 0) { this.cur = this.prev = null; this.moveHips(_da.set(0, 0, 0)); return; }

    const w = smooth(this.weight), x = smooth(this.xfade);
    const nodes = prev ? new Set([...cur.clip.rot.keys(), ...prev.clip.rot.keys()]) : cur.clip.rot.keys();
    for (const node of nodes) {
      _own.copy(node.quaternion);                         // her own pose this frame
      const ia = cur.clip.rot.get(node);
      if (ia) _a.fromArray(ia.evaluate(cur.time)); else _a.copy(_own);
      if (prev) {
        const ib = prev.clip.rot.get(node);
        if (ib) _b.fromArray(ib.evaluate(prev.time)); else _b.copy(_own);
        _a.copy(_b.slerp(_a, x));
      }
      node.quaternion.copy(_own).slerp(_a, w);
    }
    // Hips: add how far the clip has moved her from where it started.
    _da.set(0, 0, 0);
    if (cur.clip.hips) _da.fromArray(cur.clip.hips.evaluate(cur.time)).sub(cur.clip.hipsStart);
    if (prev) {
      _db.set(0, 0, 0);
      if (prev.clip.hips) _db.fromArray(prev.clip.hips.evaluate(prev.time)).sub(prev.clip.hipsStart);
      _da.lerpVectors(_db, _da, x);
    }
    this.moveHips(_da.multiplyScalar(w));
  }

  // Her own animation sets the hips' height every frame but never their x and z, so those are put back
  // from where they rest; the height is only undone if her own animation did not just set it.
  moveHips(d) {
    const h = this.hips.position;
    if (!this.hipsRest) this.hipsRest = h.clone();
    if (this.hipsAdd && h.y === this.hipsWroteY) h.y -= this.hipsAdd.y;
    _ownHips.set(this.hipsRest.x, h.y, this.hipsRest.z);
    h.copy(_ownHips).add(d);
    this.hipsAdd = (this.hipsAdd || new THREE.Vector3()).copy(d);
    this.hipsWroteY = h.y;
  }
}

export const clipName = (url) => decodeURIComponent(url.split('/').pop()).replace(/\.(vrma|fbx)$/i, '');

// ---------------------------------------------------------------- Mixamo
// Mixamo (mixamo.com) motions download as .fbx files on Mixamo's own skeleton. Its bones map one to one
// onto VRM's humanoid bones; each bone's rotation is moved from Mixamo's rest pose into VRM's normalized
// space, where every bone rests with no rotation of its own. (The same method as three-vrm's own example.)
const MIXAMO_BONES = {
  Hips: 'hips', Spine: 'spine', Spine1: 'chest', Spine2: 'upperChest', Neck: 'neck', Head: 'head'
};
for (const [side, s] of [['Left', 'left'], ['Right', 'right']]) {
  Object.assign(MIXAMO_BONES, {
    [side + 'Shoulder']: s + 'Shoulder', [side + 'Arm']: s + 'UpperArm', [side + 'ForeArm']: s + 'LowerArm', [side + 'Hand']: s + 'Hand',
    [side + 'UpLeg']: s + 'UpperLeg', [side + 'Leg']: s + 'LowerLeg', [side + 'Foot']: s + 'Foot', [side + 'ToeBase']: s + 'Toes',
    [side + 'HandThumb1']: s + 'ThumbMetacarpal', [side + 'HandThumb2']: s + 'ThumbProximal', [side + 'HandThumb3']: s + 'ThumbDistal'
  });
  for (const [mx, vr] of [['Index', 'Index'], ['Middle', 'Middle'], ['Ring', 'Ring'], ['Pinky', 'Little']]) {
    Object.assign(MIXAMO_BONES, {
      [side + 'Hand' + mx + '1']: s + vr + 'Proximal', [side + 'Hand' + mx + '2']: s + vr + 'Intermediate', [side + 'Hand' + mx + '3']: s + vr + 'Distal'
    });
  }
}
// "mixamorig:Hips" arrives as "mixamorigHips" (some downloads use "mixamorig1:" and so on).
const mixamoBone = (name) => MIXAMO_BONES[name.replace(/^mixamorig\d*:?/, '')];

// Exported for testing. asset: the loaded FBX (an Object3D with .animations). Returns the same shape as a
// .vrma: rotation tracks by VRM bone name, the hips' position track, and the length.
export function mixamoTracks(asset, vrm) {
  const clip = THREE.AnimationClip.findByName(asset.animations, 'mixamo.com') || asset.animations[0];
  if (!clip) throw new Error('the .fbx file has no animation in it');
  const flip = vrm.meta && vrm.meta.metaVersion === '0';   // VRM 0.x models face the other way
  const nodes = {};
  asset.traverse((o) => { const b = mixamoBone(o.name); if (b && !nodes[b]) nodes[b] = o; });
  if (!nodes.hips) throw new Error('not a Mixamo animation (no mixamorig bones)');
  asset.updateWorldMatrix(true, true);

  const restInv = new THREE.Quaternion(), parentRest = new THREE.Quaternion(), q = new THREE.Quaternion();
  const rotation = new Map();
  let hipsTrack = null;
  // Hips positions are taken into world space (whatever the armature's own turn and scale), then scaled by
  // her hips height over the motion's, so the hips move the right distance for her size.
  const herHips = vrm.humanoid.normalizedRestPose.hips && vrm.humanoid.normalizedRestPose.hips.position
    ? vrm.humanoid.normalizedRestPose.hips.position[1] : 1;
  const hipsParent = nodes.hips.parent ? nodes.hips.parent.matrixWorld : new THREE.Matrix4();
  const rootY = asset.getWorldPosition(new THREE.Vector3()).y;
  const motionHips = nodes.hips.getWorldPosition(new THREE.Vector3()).y - rootY;
  const scale = Math.abs(motionHips) > 1e-6 ? herHips / motionHips : 0;
  const p = new THREE.Vector3();

  for (const track of clip.tracks) {
    const dot = track.name.lastIndexOf('.');
    const bone = mixamoBone(track.name.slice(0, dot));
    const prop = track.name.slice(dot + 1);
    const node = bone && nodes[bone];
    if (!node) continue;
    if (prop === 'quaternion') {
      node.getWorldQuaternion(restInv).invert();
      if (node.parent) node.parent.getWorldQuaternion(parentRest); else parentRest.identity();
      const v = new Float32Array(track.values.length);
      for (let i = 0; i < v.length; i += 4) {
        q.fromArray(track.values, i).premultiply(parentRest).multiply(restInv);
        v[i] = flip ? -q.x : q.x; v[i + 1] = q.y; v[i + 2] = flip ? -q.z : q.z; v[i + 3] = q.w;
      }
      rotation.set(bone, new THREE.QuaternionKeyframeTrack(bone + '.quaternion', track.times, v));
    } else if (prop === 'position' && bone === 'hips' && scale) {
      const v = new Float32Array(track.values.length);
      for (let i = 0; i < v.length; i += 3) {
        p.fromArray(track.values, i).applyMatrix4(hipsParent);
        p.y -= rootY;
        p.multiplyScalar(scale);
        v[i] = flip ? -p.x : p.x; v[i + 1] = p.y; v[i + 2] = flip ? -p.z : p.z;
      }
      hipsTrack = new THREE.VectorKeyframeTrack('hips.position', track.times, v);
    }
  }
  return { rotation, hipsTrack, duration: clip.duration };
}
