// The runner: movement, jumping, grapple zips and the body you see.
import * as THREE from 'three';

const RADIUS = 0.42, HEIGHT = 1.8;
const RUN = 9.5, AIR_ACC = 16, GROUND_ACC = 70, GRAVITY = 27, JUMP = 10;

export class Player {
  constructor(scene) {
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.facing = 0;
    this.grounded = false;
    this.coyote = 0;
    this.zip = null;         // { x, y, z, t, last, stuck }
    this.zipCool = 0;
    this.hasLoot = false;
    this.fallFrom = 0;

    const g = (this.mesh = new THREE.Group());
    const suit = new THREE.MeshLambertMaterial({ color: 0x6f8fa0, emissive: 0x15343a });
    const glow = new THREE.MeshBasicMaterial({ color: 0x7de0d3 });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.75, 4, 10), suit);
    body.position.y = 0.95;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 10), suit);
    head.position.y = 1.58;
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.08, 0.12), glow);
    visor.position.set(0, 1.6, -0.17);
    const stripe = new THREE.Mesh(new THREE.TorusGeometry(0.31, 0.03, 6, 20), glow);
    stripe.rotation.x = Math.PI / 2; stripe.position.y = 1.05;
    const legs = new THREE.Group();
    for (const s of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.45, 3, 6), suit);
      leg.position.set(0.13 * s, 0.38, 0);
      legs.add(leg);
    }
    this.legs = legs.children;
    this.bag = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.5, 0.28), new THREE.MeshLambertMaterial({ color: 0xffb84d, emissive: 0x6b4200 }));
    this.bag.position.set(0, 1.05, 0.3);
    this.bag.visible = false;
    g.add(body, head, visor, stripe, legs, this.bag);
    scene.add(g);
    this.lamp = new THREE.PointLight(0x9fe8de, 60, 26, 2);
    scene.add(this.lamp);

    this.shadow = new THREE.Mesh(new THREE.CircleGeometry(0.7, 20), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.45, depthWrite: false }));
    this.shadow.rotation.x = -Math.PI / 2;
    scene.add(this.shadow);

    const ropeGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
    this.rope = new THREE.Line(ropeGeo, new THREE.LineBasicMaterial({ color: 0x7de0d3 }));
    this.rope.frustumCulled = false;
    this.rope.visible = false;
    scene.add(this.rope);
    this.walk = 0;
  }

  spawn(x, y, z, facing) {
    this.pos.set(x, y, z);
    this.vel.set(0, 0, 0);
    this.facing = facing;
    this.zip = null;
    this.hasLoot = false;
    this.bag.visible = false;
    this.rope.visible = false;
  }

  // (ax, ay, az): roof-edge point; (ix, iz): direction into the roof
  startZip(ax, ay, az, ix = 0, iz = 0) {
    if (this.zipCool > 0) return false;
    this.zip = { x: ax, y: ay + 1.0, z: az, roof: ay, ix, iz, t: 0, mark: Infinity, markT: 0 };
    this.zipCool = 0.3;
    this.grounded = false;
    return true;
  }

  // move: {x,y} joystick (y up = forward), camYaw: camera heading
  update(dt, city, move, camYaw, wantJump, events) {
    this.zipCool = Math.max(0, this.zipCool - dt);
    const fx = -Math.sin(camYaw), fz = -Math.cos(camYaw);
    const rx = Math.cos(camYaw), rz = -Math.sin(camYaw);
    const mx = rx * move.x + fx * move.y, mz = rz * move.x + fz * move.y;
    const mlen = Math.hypot(mx, mz);

    if (this.zip) {
      const z = this.zip;
      z.t += dt;
      const dx = z.x - this.pos.x, dy = z.y - this.pos.y, dz = z.z - this.pos.z;
      const d = Math.hypot(dx, dy, dz);
      const speed = Math.min(46, 20 + z.t * 70);
      const onRoof = this.grounded && this.pos.y >= z.roof - 0.3;
      if (d < 1.4 || onRoof || z.t > 4) {
        // arrive: settle onto the roof, nudged inward
        this.vel.set(z.ix * 3, onRoof ? 0 : 3, z.iz * 3);
        this.zip = null;
        this.rope.visible = false;
        events.push('zipEnd');
      } else {
        this.vel.set((dx / d) * speed, (dy / d) * speed, (dz / d) * speed);
        // give up only if we stop closing in for a while (blocked by something)
        if (z.t - z.markT > 0.45) {
          if (z.mark - d < 0.8 && z.t > 0.5) { this.zip = null; this.rope.visible = false; this.vel.multiplyScalar(0.25); events.push('zipFail'); }
          z.mark = d; z.markT = z.t;
        }
        if (Math.hypot(dx, dz) > 0.3) this.facing = Math.atan2(-dx, -dz);
      }
    } else {
      const acc = this.grounded ? GROUND_ACC : AIR_ACC;
      const tx = mx * RUN, tz = mz * RUN;
      if (this.grounded || mlen > 0.05) {
        this.vel.x += clampStep(tx - this.vel.x, acc * dt);
        this.vel.z += clampStep(tz - this.vel.z, acc * dt);
      }
      if (mlen > 0.1) this.facing = Math.atan2(-mx, -mz);
      this.vel.y -= GRAVITY * dt;
      if (wantJump && (this.grounded || this.coyote > 0)) {
        this.vel.y = JUMP;
        this.grounded = false;
        this.coyote = 0;
        events.push('jump');
      }
    }

    // integrate in small steps so fast zips don't pass through walls
    const prevGround = this.grounded;
    const travel = this.vel.length() * dt;
    const steps = Math.max(1, Math.ceil(travel / 0.4));
    const h = dt / steps;
    let grounded = false;
    for (let s = 0; s < steps; s++) {
      const prevY = this.pos.y;
      this.pos.addScaledVector(this.vel, h);
      grounded = city.resolve(this.pos, prevY, RADIUS, HEIGHT, this.vel);
    }
    const B = city.bounds;
    this.pos.x = Math.min(B.maxX - 1, Math.max(B.minX + 1, this.pos.x));
    this.pos.z = Math.min(B.maxZ - 1, Math.max(B.minZ + 1, this.pos.z));

    if (grounded && !prevGround) {
      const drop = this.fallFrom - this.pos.y;
      events.push(drop > 14 ? 'hardLand' : 'land');
    }
    if (!grounded && prevGround) this.fallFrom = this.pos.y;
    if (!grounded) this.fallFrom = Math.max(this.fallFrom, this.pos.y);
    if (grounded) { this.coyote = 0.12; this.fallFrom = this.pos.y; } else this.coyote = Math.max(0, this.coyote - dt);
    this.grounded = grounded && !this.zip;

    // body
    this.mesh.position.copy(this.pos);
    let dr = this.facing - this.mesh.rotation.y;
    dr = Math.atan2(Math.sin(dr), Math.cos(dr));
    this.mesh.rotation.y += dr * Math.min(1, dt * 14);
    const hs = Math.hypot(this.vel.x, this.vel.z);
    if (this.grounded && hs > 0.5) this.walk += dt * hs * 1.6; else this.walk *= 0.9;
    const sw = Math.sin(this.walk) * 0.55 * Math.min(1, hs / RUN);
    this.legs[0].rotation.x = sw; this.legs[1].rotation.x = -sw;
    this.mesh.rotation.x = this.zip ? -0.35 : 0;

    this.lamp.position.set(this.pos.x, this.pos.y + 3.2, this.pos.z);
    const fy = city.floorBelow(this.pos.x, this.pos.y + 0.1, this.pos.z);
    this.shadow.position.set(this.pos.x, fy + 0.04, this.pos.z);
    const k = Math.max(0.15, 1 - (this.pos.y - fy) / 25);
    this.shadow.scale.setScalar(k);
    this.shadow.material.opacity = 0.45 * k;

    if (this.zip) {
      const a = this.rope.geometry.attributes.position;
      a.setXYZ(0, this.pos.x, this.pos.y + 1.2, this.pos.z);
      a.setXYZ(1, this.zip.x, this.zip.y - 0.3, this.zip.z);
      a.needsUpdate = true;
      this.rope.visible = true;
    }
  }
}

function clampStep(v, max) {
  return v > max ? max : v < -max ? -max : v;
}
