// Animation clips (.vrma files: VRM Animation, made in VRoid Studio, Blender, motion capture apps...).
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

  // Loads a clip once and keeps it for next time.
  load(url) {
    if (!this.cache.has(url)) {
      const p = this.loader.loadAsync(url).then((gltf) => {
        const anim = gltf.userData.vrmAnimations && gltf.userData.vrmAnimations[0];
        if (!anim) throw new Error('not a VRM animation (.vrma) file');
        const { rotation, translation } = createVRMAnimationHumanoidTracks(anim, this.vrm.humanoid, this.vrm.meta.metaVersion);
        const rot = new Map();        // bone node -> interpolant
        for (const [bone, track] of rotation) {
          const node = this.vrm.humanoid.getNormalizedBoneNode(bone);
          if (node && !SKIP_BONES.has(bone)) rot.set(node, track.createInterpolant());
        }
        const hipsTrack = translation.get('hips');
        const hips = hipsTrack ? hipsTrack.createInterpolant() : null;
        const hipsStart = hipsTrack ? new THREE.Vector3().fromArray(hipsTrack.values, 0) : null;   // she moves relative to where it starts
        if (!rot.size && !hips) throw new Error('the clip moves none of her bones');
        return { url, duration: Math.max(anim.duration, 0.05), rot, hips, hipsStart };
      });
      p.catch(() => this.cache.delete(url));   // a fixed file can be tried again
      this.cache.set(url, p);
    }
    return this.cache.get(url);
  }

  // Plays a clip once (or over and over with loop), blending in from whatever she is doing.
  // Resolves to the clip's length in seconds.
  async play(url, { loop = false } = {}) {
    const clip = await this.load(url);
    if (this.cur && this.weight > 0.01) { this.prev = this.cur; this.xfade = 0; }   // switch smoothly
    else { this.prev = null; this.xfade = 1; }
    this.cur = { clip, time: 0, loop };
    this.target = 1;
    return clip.duration;
  }

  // Blends back to her own animation.
  stop() { this.target = 0; if (this.cur) this.cur.loop = false; }

  get playing() { return this.target > 0 || this.weight > 0.001; }

  static advance(p, dt) {
    p.time += dt;
    if (p.loop) p.time %= p.clip.duration;
    else p.time = Math.min(p.time, p.clip.duration);
  }

  // Call after her own animation has posed the bones and before vrm.update(): mixes the clip in.
  update(dt) {
    const cur = this.cur;
    if (!cur) return;
    ClipPlayer.advance(cur, dt);
    if (!cur.loop && cur.time >= cur.clip.duration - this.fade) this.target = 0;   // ends: blend out in time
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

export const clipName = (url) => decodeURIComponent(url.split('/').pop()).replace(/\.vrma$/i, '');
