// Keeps her arms outside her body and coat, whatever is moving them (an animation clip made for a slimmer
// figure, or one of her own gestures easing between poses).
//
// Her torso and coat are measured once from her own mesh: thin horizontal slices from mid-thigh to the
// armpits, each stored as how far the surface reaches in 24 directions round her middle. A slice moves with
// the bone it belongs to (hips, spine, chest, upper chest), so the shape bends with her. Every frame, a few
// points down each arm (elbow, forearm, wrist, palm) are checked against it; when one is inside, the whole
// arm is swung out at the shoulder by just enough to clear it. The push depends only on the pose, so it
// follows the motion smoothly instead of popping.
import * as THREE from 'three';

const BINS = 24;
const SLICE = 0.035;            // slice height, in her own (unscaled) units
const ANCHORS = ['hips', 'spine', 'chest', 'upperChest'];
const SIDES = ['left', 'right'];
const TOUCH = 0.008;            // how far a sleeve may press into the coat before it is pushed (a brush, not a clip)

const _p = new THREE.Vector3(), _l = new THREE.Vector3(), _n = new THREE.Vector3(), _s = new THREE.Vector3();
const _v = new THREE.Vector3(), _ax = new THREE.Vector3(), _q = new THREE.Quaternion(), _pq = new THREE.Quaternion();
const _m = new THREE.Matrix4(), _qb = new THREE.Quaternion();

export class ArmKeepOut {
  constructor(vrm) {
    const h = vrm.humanoid;
    this.n = (b) => h.getNormalizedBoneNode(b);
    this.root = h.normalizedHumanBonesRoot;
    this.ok = false;
    this.pushed = { left: 0, right: 0 };
    this.hit = { left: -1, right: -1 };
    this.corr = { left: new THREE.Quaternion(), right: new THREE.Quaternion() };   // the push now, per arm (eased)     // which point on the arm was inside (for testing)    // how far each arm was swung out last frame (radians), for testing
    try { this.measure(vrm); } catch (err) { console.warn('[keepout] could not measure her body', err); }
  }

  // Updates the world matrices of a chain of bones, parent first, without touching anything hung on them
  // (the props in her hand hold hundreds of objects).
  static refresh(nodes) { for (const o of nodes) if (o) o.updateWorldMatrix(false, false); }

  chain(side) {
    return [this.root, ...ANCHORS.map(this.n), this.n(side + 'Shoulder'), this.n(side + 'UpperArm'),
      this.n(side + 'LowerArm'), this.n(side + 'Hand'), this.n(side + 'MiddleProximal')];
  }

  measure(vrm) {
    const h = vrm.humanoid;
    const anchors = ANCHORS.map((b) => ({ name: b, node: this.n(b) })).filter((a) => a.node);
    if (anchors.length < 2 || SIDES.some((s) => !this.n(s + 'UpperArm') || !this.n(s + 'LowerArm') || !this.n(s + 'Hand'))) return;
    vrm.scene.updateMatrixWorld(true);
    // Everything below is measured in the rest pose, in the rig's own space. The raw bones still hold the
    // rest pose here (her own animation only reaches them through vrm.update()).
    const rigInv = this.root.matrixWorld.clone().invert();
    const restOf = (name) => h.getRawBoneNode(name).getWorldPosition(new THREE.Vector3()).applyMatrix4(rigInv);
    for (const a of anchors) a.rest = restOf(a.name);

    // Which raw bones belong to the arms (their vertices are left out of the body, and give the arm thickness).
    const armBone = new Map();
    for (const s of SIDES) {
      for (const [bone, part] of [['UpperArm', 'upper'], ['LowerArm', 'lower'], ['Hand', 'hand']]) {
        const raw = h.getRawBoneNode(s + bone);
        if (raw) armBone.set(raw, { side: s, part });
      }
      for (const f of ['Thumb', 'Index', 'Middle', 'Ring', 'Little']) {
        for (const seg of ['Metacarpal', 'Proximal', 'Intermediate', 'Distal']) {
          const raw = h.getRawBoneNode(s + f + seg);
          if (raw) armBone.set(raw, { side: s, part: 'hand' });
        }
      }
    }
    // The head, and the collarbones (the tops of the sleeves hang from them), are not part of her middle.
    const headBones = new Set(['head', 'neck', 'leftEye', 'rightEye', 'jaw', 'leftShoulder', 'rightShoulder'].map((b) => h.getRawBoneNode(b)).filter(Boolean));

    const seg = {};   // arm segments in rest pose, to measure their thickness
    for (const s of SIDES) {
      const sh = restOf(s + 'UpperArm'), el = restOf(s + 'LowerArm'), wr = restOf(s + 'Hand');
      const kn = h.getRawBoneNode(s + 'MiddleProximal') ? restOf(s + 'MiddleProximal') : wr.clone().add(wr.clone().sub(el).setLength(0.06));
      seg[s] = { upper: [sh, el], lower: [el, wr], hand: [wr, kn] };
    }
    const thick = { upper: [], lower: [], hand: [] };
    const distToSeg = (p, a, b) => {
      const ab = _s.copy(b).sub(a), t = Math.min(1, Math.max(0, _v.copy(p).sub(a).dot(ab) / ab.lengthSq()));
      return p.distanceTo(_v.copy(a).addScaledVector(ab, t));
    };

    const pts = [];
    vrm.scene.traverse((o) => {
      if (!o.isSkinnedMesh || !o.geometry.attributes.skinIndex) return;
      const label = (o.name || '') + ' ' + [].concat(o.material || []).map((m) => m && m.name).join(' ');
      if (/hair/i.test(label)) return;
      const g = o.geometry, pos = g.attributes.position, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
      _m.multiplyMatrices(rigInv, o.matrixWorld);
      for (let i = 0; i < pos.count; i++) {
        let best = 0, bi = 0;
        for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > best) { best = w; bi = si.getComponent(i, k); } }
        const bone = o.skeleton.bones[bi];
        if (headBones.has(bone)) continue;
        const p = new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(_m);
        const arm = armBone.get(bone);
        if (arm) { if (i % 3 === 0) thick[arm.part].push(distToSeg(p, ...seg[arm.side][arm.part])); continue; }
        pts.push(p);
      }
    });
    if (pts.length < 200) return;
    const pct = (list, k, fallback) => { if (list.length < 20) return fallback; list.sort((a, b) => a - b); return list[Math.floor(list.length * k)]; };
    // How far out from its bone each part of the arm reaches (a little less than the widest point: a touch
    // of overlap where the sleeve brushes the coat is invisible, a gap is not).
    const lower = pct(thick.lower, 0.75, 0.035);
    this.radius = { upper: pct(thick.upper, 0.75, 0.04), lower, hand: Math.min(pct(thick.hand, 0.4, 0.02), lower * 0.7) };   // the fingers make the hand look thicker than it is

    // Slices: from about where her fingertips reach with the arms hanging, up to just under the armpit.
    const armpit = Math.min(...SIDES.map((s) => seg[s].upper[0].y)) - this.radius.upper * 0.5;
    const armLen = seg.left.upper[0].distanceTo(seg.left.upper[1]) + seg.left.lower[0].distanceTo(seg.left.lower[1]);
    const bottom = armpit - armLen * 1.25;
    const count = Math.max(4, Math.ceil((armpit - bottom) / SLICE));
    const slices = [];
    for (let k = 0; k < count; k++) slices.push({ y: bottom + (k + 0.5) * SLICE, pts: [] });
    for (const p of pts) {
      const k = Math.floor((p.y - bottom) / SLICE);
      if (k >= 0 && k < count) slices[k].pts.push(p);
    }
    // Each slice moves with the bone just below it.
    const anchorFor = (y) => { let a = anchors[0]; for (const b of anchors) if (b.rest.y <= y) a = b; return a; };
    this.slices = [];
    for (const sl of slices) {
      if (sl.pts.length < 8) { this.slices.push(null); continue; }
      let cz = 0;
      for (const p of sl.pts) cz += p.z;
      cz /= sl.pts.length;
      const r = new Float32Array(BINS);
      for (const p of sl.pts) {
        const dx = p.x, dz = p.z - cz;
        const b = Math.floor(((Math.atan2(dz, dx) / (2 * Math.PI)) + 1) % 1 * BINS) % BINS;
        r[b] = Math.max(r[b], Math.hypot(dx, dz));
      }
      // Fill any empty direction from its neighbours, then soften so the outline has no sudden notches.
      for (let pass = 0; pass < BINS && r.some((v) => v === 0); pass++) {
        for (let b = 0; b < BINS; b++) if (!r[b]) r[b] = Math.max(r[(b + 1) % BINS], r[(b + BINS - 1) % BINS]) * 0.98;
      }
      const sm = Float32Array.from(r, (v, b) => Math.max(v, 0.5 * (r[(b + 1) % BINS] + r[(b + BINS - 1) % BINS])));
      const a = anchorFor(sl.y);
      this.slices.push({ anchor: a, y: sl.y - a.rest.y, cx: 0 - a.rest.x, cz: cz - a.rest.z, r: sm });
    }
    // Gaps in the column (a slice with too few points) borrow from the slice below.
    for (let k = 1; k < this.slices.length; k++) if (!this.slices[k] && this.slices[k - 1]) this.slices[k] = { ...this.slices[k - 1], y: this.slices[k - 1].y + SLICE };
    this.bottom = bottom;
    this.anchors = anchors;
    this.ok = this.slices.some(Boolean);
    console.log('[keepout] measured', this.slices.filter(Boolean).length, 'slices; arm radius',
      Object.entries(this.radius).map(([k, v]) => k + ' ' + v.toFixed(3)).join(', '));
  }

  // How far point p (world space) is inside her, plus the way out (world space, in _n). 0 if outside.
  depth(p, pad) {
    let best = 0;
    // Find the slice: try each anchor's own space and keep the one whose slices contain the point.
    for (const a of this.anchors) {
      _l.copy(p).applyMatrix4(a.inv);
      const k = Math.floor((_l.y + a.rest.y - this.bottom) / SLICE);
      const sl = this.slices[k];
      if (!sl || sl.anchor !== a) continue;
      const dx = _l.x - sl.cx, dz = _l.z - sl.cz;
      const d = Math.hypot(dx, dz);
      const ang = Math.atan2(dz, dx);
      const f = ((ang / (2 * Math.PI)) + 1) % 1 * BINS;
      const b0 = Math.floor(f) % BINS, b1 = (b0 + 1) % BINS, u = f - Math.floor(f);
      const r = sl.r[b0] * (1 - u) + sl.r[b1] * u;
      const inside = r + pad - d - TOUCH;
      if (inside > best) {
        best = inside;
        // The way out, back in world space: straight out from her middle in this slice.
        _n.set(d > 1e-5 ? dx / d : 1, 0, d > 1e-5 ? dz / d : 0).transformDirection(a.node.matrixWorld);
      }
    }
    return best;
  }

  // Call after everything else has posed her arms, before vrm.update(). The push comes in quickly (so no
  // clipping shows) and lets go gently (so the arm does not snap back when the contact ends).
  // handSlack: how far a hand may rest into her outline before it is pushed. Her own gestures put her hands
  // against her on purpose (on her hips, clasped behind her, in a pocket), so they get some; a clip made for
  // someone else gets none.
  apply(dt, handSlack = 0) {
    if (!this.ok) return;
    for (const side of SIDES) {
      const chain = this.chain(side);
      ArmKeepOut.refresh(chain);
      for (const a of this.anchors) (a.inv || (a.inv = new THREE.Matrix4())).copy(a.node.matrixWorld).invert();
      const [, , , , , , up, lo, hand, knuckle] = chain;
      const scale = _v.setFromMatrixScale(this.root.matrixWorld).x || 1;   // world units per rig unit
      const before = _qb.copy(up.quaternion);
      let total = 0;
      for (let iter = 0; iter < 3; iter++) {
        const S = _s.setFromMatrixPosition(up.matrixWorld);
        const E = new THREE.Vector3().setFromMatrixPosition(lo.matrixWorld);
        const W = new THREE.Vector3().setFromMatrixPosition(hand.matrixWorld);
        const K = knuckle ? new THREE.Vector3().setFromMatrixPosition(knuckle.matrixWorld) : W.clone().add(W.clone().sub(E).setLength(0.05 * scale));
        const R = this.radius;
        const probes = [
          [S.clone().lerp(E, 0.8), R.upper * 0.6], [E, R.lower], [E.clone().lerp(W, 0.5), R.lower],
          [W, R.hand * 1.2], [W.clone().lerp(K, 0.6), R.hand], [K, R.hand],
          [K.clone().lerp(W, -0.7), R.hand * 0.6]                       // fingertips
        ];
        let worst = 0, wp = null; const wn = new THREE.Vector3();
        let wi = -1;
        probes.forEach(([pt, rad], i) => {
          const d = this.depth(pt, i >= 3 ? rad - handSlack : rad);
          if (d > worst) { worst = d; wp = pt; wn.copy(_n); wi = i; }
        });
        if (iter === 0) this.hit[side] = wi;
        if (worst < 1e-4) break;
        // Swing the arm at the shoulder so that point moves straight out by the depth (plus a hair more).
        const arm = _p.copy(wp).sub(S);
        const len = arm.length() / scale;
        _ax.copy(arm).cross(wn);
        if (_ax.lengthSq() < 1e-10 || len < 1e-4) break;
        _ax.normalize();
        const ang = Math.atan2(worst + 0.002, len);
        total += ang;
        // World rotation -> the upper arm's own (parent) space.
        up.parent.getWorldQuaternion(_pq);
        _q.setFromAxisAngle(_ax, ang).premultiply(_pq.clone().invert()).multiply(_pq);
        up.quaternion.premultiply(_q);
        ArmKeepOut.refresh([up, lo, hand, knuckle]);
      }
      // The push this frame, as a turn in the shoulder's space, eased toward from last frame's.
      const target = _q.copy(up.quaternion).multiply(_pq.copy(before).invert());
      const cur = this.corr[side];
      const k = 1 - Math.exp(-dt * (2 * Math.acos(Math.min(1, Math.abs(target.w))) >= 2 * Math.acos(Math.min(1, Math.abs(cur.w))) ? 40 : 7));
      cur.slerp(target, Math.min(1, k));
      up.quaternion.copy(cur).multiply(before);
      this.pushed[side] = total;
    }
  }
}
