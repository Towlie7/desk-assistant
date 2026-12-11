// A blush for when she is flustered. Her model has no blush shape, so two soft pink patches are drawn
// on her cheeks, fixed to her head so they move with it. They sit just in front of the skin and are
// depth-tested, so hair in front of her face still covers them. Placed from her eye bones; models
// without eye bones get no blush.
import * as THREE from 'three';

const TUNE = {
  down: 0.80,       // below the eyes, as a share of the distance between the eyes
  out: 0.60,        // outwards from each eye, same unit
  forward: 0.06,    // in front of the skin, same unit, so it never sinks into the cheek
  width: 0.95,      // patch size, same unit
  height: 0.50,
  opacity: 0.7
};

function blushTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,120,140,0.9)');
  grad.addColorStop(0.55, 'rgba(255,130,150,0.45)');
  grad.addColorStop(1, 'rgba(255,140,160,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createBlush(vrm) {
  const h = vrm && vrm.humanoid;
  const head = h && h.getRawBoneNode('head');
  const le = h && h.getRawBoneNode('leftEye'), re = h && h.getRawBoneNode('rightEye');
  if (!head || !le || !re) return null;

  vrm.scene.updateMatrixWorld(true);
  const hp = head.getWorldPosition(new THREE.Vector3());
  const lp = le.getWorldPosition(new THREE.Vector3()), rp = re.getWorldPosition(new THREE.Vector3());
  const span = lp.distanceTo(rp);
  if (!(span > 1e-4)) return null;
  const mid = lp.clone().add(rp).multiplyScalar(0.5);
  const fwd = mid.clone().sub(hp).setY(0).normalize();          // the way her face points
  const up = new THREE.Vector3(0, 1, 0);

  const tex = blushTexture();
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
  const geo = new THREE.PlaneGeometry(TUNE.width * span, TUNE.height * span);
  const look = new THREE.Matrix4().lookAt(new THREE.Vector3(), fwd.clone().negate(), up);   // plane faces forward
  const worldQ = new THREE.Quaternion().setFromRotationMatrix(look);
  const headQ = head.getWorldQuaternion(new THREE.Quaternion());
  const patches = [];
  // The face: the meshes with expression morphs (hair and clothes have none).
  const face = [];
  vrm.scene.traverse((o) => { if (o.isMesh && o.morphTargetDictionary && Object.keys(o.morphTargetDictionary).length) face.push(o); });
  const ray = new THREE.Raycaster();
  for (const eye of [lp, rp]) {
    const outward = eye.clone().sub(mid).setY(0).normalize();
    const pos = eye.clone()
      .addScaledVector(up, -TUNE.down * span)
      .addScaledVector(outward, TUNE.out * span);
    // Find her cheek in front of that point, and sit just in front of the skin.
    ray.set(pos.clone().addScaledVector(fwd, 4 * span), fwd.clone().negate());
    const hit = ray.intersectObjects(face, false)[0];
    if (hit) pos.copy(hit.point).addScaledVector(fwd, TUNE.forward * span);
    else pos.addScaledVector(fwd, 0.75 * span);
    const m = new THREE.Mesh(geo, mat);
    m.renderOrder = 2;
    m.frustumCulled = false;
    head.add(m);
    m.position.copy(head.worldToLocal(pos));
    m.quaternion.copy(headQ.clone().invert().multiply(worldQ));
    // A head bone may be scaled; undo it so the patch keeps its measured size.
    const s = head.getWorldScale(new THREE.Vector3());
    m.scale.set(1 / s.x, 1 / s.y, 1 / s.z);
    patches.push(m);
  }
  return {
    set(amount) {
      const a = Math.max(0, Math.min(1, amount));
      mat.opacity = TUNE.opacity * a;
      for (const p of patches) p.visible = a > 0.005;
    },
    dispose() {
      for (const p of patches) head.remove(p);
      geo.dispose(); mat.dispose(); tex.dispose();
    }
  };
}
