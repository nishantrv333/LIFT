import * as THREE from 'three';
// Copy a clip from one humanoid to another with the same bone names.
// Each bone gets the source bone's change in world rotation, applied to its own rest pose.
export function retargetClip(srcRoot, clip, tgtRoot, fps = 30) {
  const bonesOf = (root) => { const m = new Map(); root.traverse((o) => { if (o.isBone) m.set(o.name, o); }); return m; };
  const S = bonesOf(srcRoot), T = bonesOf(tgtRoot);
  srcRoot.updateMatrixWorld(true); tgtRoot.updateMatrixWorld(true);
  const wq = (o) => o.getWorldQuaternion(new THREE.Quaternion());
  const restS = new Map(), restT = new Map(), restLocalT = new Map();
  for (const [n, b] of S) restS.set(n, wq(b));
  for (const [n, b] of T) { restT.set(n, wq(b)); restLocalT.set(n, b.quaternion.clone()); }
  // how the target skeleton is turned relative to the source (e.g. built facing the other way)
  const hip = [...S.keys()].find((n) => /hips$/i.test(n) && T.has(n));
  const R = hip ? restT.get(hip).clone().multiply(restS.get(hip).clone().invert()) : new THREE.Quaternion();
  const Rinv = R.clone().invert();
  // target bones in parent-first order
  const order = []; tgtRoot.traverse((o) => { if (o.isBone) order.push(o); });
  const mixer = new THREE.AnimationMixer(srcRoot);
  const action = mixer.clipAction(clip); action.play();
  const frames = Math.max(2, Math.round(clip.duration * fps) + 1);
  const times = new Float32Array(frames);
  const vals = new Map(order.map((b) => [b.name, new Float32Array(frames * 4)]));
  const world = new Map();
  const tmp = new THREE.Quaternion(), inv = new THREE.Quaternion();
  for (let f = 0; f < frames; f++) {
    const t = Math.min(clip.duration, (f / (frames - 1)) * clip.duration);
    times[f] = t;
    mixer.setTime(t);
    srcRoot.updateMatrixWorld(true);
    world.clear();
    for (const b of order) {
      const s = S.get(b.name);
      let w;
      // world-space change of the source bone, turned into the target's frame, applied to the target's rest pose
      if (s) w = R.clone().multiply(wq(s)).multiply(inv.copy(restS.get(b.name)).invert()).multiply(Rinv).multiply(restT.get(b.name));
      const parent = b.parent && b.parent.isBone ? b.parent : null;
      const pw = parent ? world.get(parent.name) : (b.parent ? wq(b.parent) : new THREE.Quaternion());
      if (!w) w = pw.clone().multiply(restLocalT.get(b.name));
      world.set(b.name, w);
      tmp.copy(pw).invert().multiply(w);
      tmp.toArray(vals.get(b.name), f * 4);
    }
  }
  action.stop(); mixer.uncacheRoot(srcRoot);
  const tracks = order.map((b) => new THREE.QuaternionKeyframeTrack(`${b.name}.quaternion`, times, vals.get(b.name)));
  return new THREE.AnimationClip(clip.name, clip.duration, tracks);
}
