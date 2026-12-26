// The daily job: where the vault is, where you get out, the alert level and the police drones.
import * as THREE from 'three';
import { rng, hashStr } from './util.js';
import { glowTexture, AS } from './city.js';

const FIRMS = ['Halberd Trust', 'Ashcombe & Pryce', 'Greyfriars Vaults', 'Lowell Bullion Co.', 'Corvin Private Bank', 'Whitlock Reserve', 'Thorne & Marsh', 'Kestrel Holdings', 'Aldine Deposit Co.', 'Marchetti Fine Art'];
const LOOT = ['a case of bearer bonds', 'the Kestrel diamonds', 'twelve gold bars', 'a drive of secret ledgers', 'a stolen Vermeer sketch', 'a tray of rare watches', 'the founder’s ruby', 'a box of old banknotes'];

export function makeJob(city, dayKey, mapId = 'square-mile') {
  const r = rng(hashStr(mapId === 'square-mile' ? 'lift:' + dayKey : `lift:${mapId}:${dayKey}`));
  const B = city.bounds;
  const inner = (b, f) => Math.abs(b.cx) < (B.maxX - B.minX) * f && Math.abs(b.cz) < (B.maxZ - B.minZ) * f;
  const hasAnchors = new Set();
  for (let i = 0; i < city.anchorCount; i++) hasAnchors.add(city.anchors[AS * i + 3]);

  const ok = (b) => !city.noTarget.has(b.id);
  const pick = (list) => {
    const order = list.map((b) => [r(), b]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    for (const b of order) { const spot = city.roofSpot(b); if (spot) return [b, spot]; }
    return [null, null];
  };

  const targets = city.b.filter((b) => ok(b) && b.maxY >= 24 && b.maxY <= 95 && b.area >= 250 && b.area <= 6000 && inner(b, 0.36) && hasAnchors.has(b.id));
  const [target, vault] = pick(targets);

  const high = r() < 0.5;
  const far = (b) => { const d = Math.hypot(b.cx - target.cx, b.cz - target.cz); return ok(b) && b.id !== target.id && hasAnchors.has(b.id) && d > 300 && d < 650; };
  let [out, exit] = pick(city.b.filter((b) => far(b) && b.area >= 150 && inner(b, 0.45) && (high ? b.maxY >= 110 : b.maxY >= 30 && b.maxY < 80)));
  if (!out) [out, exit] = pick(city.b.filter((b) => far(b) && b.maxY >= 20 && inner(b, 0.48)));
  if (!out) [out, exit] = pick(city.b.filter((b) => ok(b) && b.id !== target.id && hasAnchors.has(b.id) && inner(b, 0.48) && Math.hypot(b.cx - target.cx, b.cz - target.cz) > 150));

  const start = city.streetPoint(r, target.cx, target.cz, 150, 240);
  return {
    dayKey, mapId,
    firm: FIRMS[(r() * FIRMS.length) | 0],
    loot: LOOT[(r() * LOOT.length) | 0],
    target, out,
    vault: new THREE.Vector3(vault.x, target.maxY, vault.z),
    exit: new THREE.Vector3(exit.x, out.maxY, exit.z),
    start: new THREE.Vector3(start.x, 0, start.z),
    exitHigh: out.maxY >= 110,
    dist: Math.round(Math.hypot(exit.x - vault.x, exit.z - vault.z)),
  };
}

function beam(color) {
  const m = new THREE.Mesh(
    new THREE.CylinderGeometry(1.2, 1.2, 700, 16, 1, true),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.32, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })
  );
  return m;
}
function ring(color) {
  const m = new THREE.Mesh(new THREE.RingGeometry(2.4, 3.4, 48), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide }));
  m.rotation.x = -Math.PI / 2;
  return m;
}

export class Heist {
  constructor(scene, city) {
    this.scene = scene;
    this.city = city;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.vaultBeam = beam(0x7de0d3); this.vaultRing = ring(0x7de0d3);
    this.exitBeam = beam(0xffb84d); this.exitRing = ring(0xffb84d);
    this.group.add(this.vaultBeam, this.vaultRing, this.exitBeam, this.exitRing);
    this.drones = [];
    this.droneGlow = glowTexture();
  }

  start(job) {
    this.job = job;
    this.phase = 'in';          // in -> out -> won | lost
    this.crack = 0;
    this.alert = 0;
    this.peak = 0;
    this.time = 0;
    this.spotted = 0;
    this.caught = 0;
    this.reason = '';
    this.grapples = 0;
    for (const d of this.drones) this.group.remove(d.mesh);
    this.drones = [];
    this.vaultBeam.position.set(job.vault.x, job.vault.y + 350, job.vault.z);
    this.vaultRing.position.set(job.vault.x, job.vault.y + 0.08, job.vault.z);
    this.exitBeam.position.set(job.exit.x, job.exit.y + 350, job.exit.z);
    this.exitRing.position.set(job.exit.x, job.exit.y + 0.08, job.exit.z);
    this.vaultBeam.visible = this.vaultRing.visible = true;
    this.exitBeam.visible = this.exitRing.visible = false;
  }

  objective() {
    return this.phase === 'in' ? this.job.vault : this.job.exit;
  }

  noise(kind) {
    const out = this.phase === 'out';
    if (kind === 'grapple') { this.alert += out ? 2.2 : 0.8; this.grapples++; }
    if (kind === 'hardLand') this.alert += out ? 3 : 1;
  }

  update(dt, player, t, events) {
    if (this.phase === 'won' || this.phase === 'lost') return;
    this.time += dt;
    const p = player.pos, job = this.job;
    const onStreet = p.y < 0.5;

    const pulse = 1 + Math.sin(t * 4) * 0.08;
    this.vaultRing.scale.setScalar(pulse);
    this.exitRing.scale.setScalar(pulse);

    if (this.phase === 'in') {
      const dv = Math.hypot(p.x - job.vault.x, p.z - job.vault.z);
      const near = Math.hypot(p.x - job.target.cx, p.z - job.target.cz) < 45;
      if (onStreet && near) this.alert += 2.0 * dt;            // street cameras by the target
      else if (!onStreet) this.alert -= 0.6 * dt;               // rooftops are quiet
      if (dv < 3.6 && Math.abs(p.y - job.vault.y) < 1.5) {
        this.crack += dt / 5;
        this.alert += 0.8 * dt;
        if (this.crack >= 1) {
          this.phase = 'out';
          player.hasLoot = true;
          player.bag.visible = true;
          this.vaultBeam.visible = this.vaultRing.visible = false;
          this.exitBeam.visible = this.exitRing.visible = true;
          this.alert = Math.max(this.alert, 12);
          events.push('loot');
        }
      }
    } else {
      this.alert += (0.55 + (onStreet ? 2.6 : 0)) * dt;
      const de = Math.hypot(p.x - job.exit.x, p.z - job.exit.z);
      if (de < 4.2 && Math.abs(p.y - job.exit.y) < 1.6) {
        this.phase = 'won';
        events.push('won');
        return;
      }
      const want = this.alert >= 85 ? 5 : this.alert >= 60 ? 3 : this.alert >= 32 ? 1 : 0;
      while (this.drones.length < want) this.spawnDrone(p);
    }

    this.updateDrones(dt, player, t, events);
    this.alert = Math.max(0, this.alert);
    this.peak = Math.max(this.peak, this.alert);
    if (this.alert >= 100) {
      this.alert = 100;
      this.phase = 'lost';
      this.reason = 'lockdown';
      events.push('lost');
    }
  }

  spawnDrone(p) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.32, 1.1), new THREE.MeshLambertMaterial({ color: 0x20242e }));
    const light = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff4d5e }));
    light.position.y = -0.2;
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.droneGlow, color: 0xff4d5e, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    halo.scale.setScalar(4);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(5, 16, 20, 1, true), new THREE.MeshBasicMaterial({ color: 0xdfe8ff, transparent: true, opacity: 0.09, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    cone.position.y = -8;
    const rotors = [];
    for (const [x, z] of [[-0.7, -0.7], [0.7, -0.7], [-0.7, 0.7], [0.7, 0.7]]) {
      const r = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.03, 10), new THREE.MeshBasicMaterial({ color: 0x8e8baa, transparent: true, opacity: 0.5 }));
      r.position.set(x, 0.2, z);
      rotors.push(r);
      g.add(r);
    }
    g.add(body, light, halo, cone);
    const a = Math.random() * Math.PI * 2;
    g.position.set(p.x + Math.cos(a) * 90, Math.max(p.y, 30) + 30, p.z + Math.sin(a) * 90);
    this.group.add(g);
    this.drones.push({ mesh: g, cone, rotors, phase: Math.random() * 6 });
  }

  updateDrones(dt, player, t, events) {
    const p = player.pos;
    let spotted = false, closest = Infinity;
    const speed = Math.min(15.5, 10 + this.alert * 0.055);
    for (const d of this.drones) {
      const m = d.mesh.position;
      const tx = p.x - m.x, tz = p.z - m.z;
      const hd = Math.hypot(tx, tz);
      const floor = this.city.roofAt(m.x, m.z) + 4;
      const ty = Math.max(p.y + 3.2 + Math.sin(t * 2 + d.phase) * 0.6, floor);
      if (hd > 0.5) {
        const s = Math.min(speed * dt, hd);
        m.x += (tx / hd) * s; m.z += (tz / hd) * s;
      }
      m.y += (ty - m.y) * Math.min(1, dt * 2.5);
      d.mesh.rotation.y += dt * 0.8;
      for (const r of d.rotors) r.rotation.y += dt * 40;
      const vd = Math.abs(m.y - p.y);
      d.cone.material.opacity = hd < 24 ? 0.18 : 0.07;
      if (hd < 24 && vd < 14) spotted = true;
      if (hd < 2.8 && vd < 5.5) closest = Math.min(closest, hd);
    }
    if (spotted) { this.alert += 1.6 * dt; this.spotted = Math.min(1, this.spotted + dt * 3); } else this.spotted = Math.max(0, this.spotted - dt * 2);
    if (closest < Infinity) {
      this.caught += dt;
      if (this.caught > 0.45) { this.phase = 'lost'; this.reason = 'caught'; events.push('lost'); }
    } else this.caught = Math.max(0, this.caught - dt);
  }

  stars() {
    if (this.phase !== 'won') return 0;
    const par = 70 + this.job.dist / 6;
    return 1 + (this.time <= par ? 1 : 0) + (this.peak < 50 ? 1 : 0);
  }
  par() { return Math.round(70 + this.job.dist / 6); }
}
