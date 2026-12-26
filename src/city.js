// The city: building volumes for collision, grapple anchors on roof edges, and the meshes.
import * as THREE from 'three';
import { rng } from './util.js';
import { makeTextures } from './textures.js';

const STEP = 0.45;      // ledges lower than this are stepped onto
const CELL = 16;        // collision grid cell (m)
const ACELL = 24;       // anchor grid cell (m)
export const AS = 6;    // anchor stride: x, y, z, building, outward nx, nz
const key = (ix, iz) => (ix + 4096) * 8192 + (iz + 4096);

// materials: 0 yellow brick, 1 red brick, 2 Portland stone, 3 white stucco, 4 glass, 5 concrete
// roofs: 0 flat, 1 gabled, 2 hipped, 3 pyramidal, 4 dome, 5 skillion, 6 mansard

export class City {
  constructor(data) {
    const [x0, z0, x1, z1] = data.bounds;
    this.bounds = { minX: x0, minZ: z0, maxX: x1, maxZ: z1 };
    this.palette = data.palette;
    this.attribution = data.attribution;
    const v2 = data.v === 2, off = v2 ? 6 : 3;
    this.b = [];
    for (const row of data.b) {
      const b = makeBuilding(this.b.length, row[0] / 10, row[1] / 10, row, off, 10);
      b.top = b.maxY;
      if (v2) { b.mat = row[2]; b.roof = row[3]; b.roofH = row[4] / 10; b.roofCol = row[5]; }
      else { b.mat = b.maxY > 60 ? 4 : hash(b.id) % 4; b.roof = 0; b.roofH = 0; b.roofCol = -1; }
      b.wallTop = b.top - b.roofH;
      // you stand part-way up a pitched roof; flat roofs are walked on at their top
      b.maxY = b.roof === 0 ? b.top : b.wallTop + b.roofH * (b.roof === 5 ? 0.5 : 0.45);
      this.b.push(b);
    }
    this.noTarget = new Set(data.nt || []);
    this.shops = new Set(data.sf || []);
    this.pv = data.pv || [];
    this.water = (data.w || []).map((arr, i) => makeBuilding(i, 0, 0, arr, 0, 10));
    this.green = (data.g || []).map((arr, i) => makeBuilding(i, 0, 0, arr, 0, 10));
    this.wgrid = new Map();
    for (const w of this.water) insert(this.wgrid, CELL, w.minX - 1, w.minZ - 1, w.maxX + 1, w.maxZ + 1, w.id);

    this.grid = new Map();
    for (const b of this.b) insert(this.grid, CELL, b.minX - 1, b.minZ - 1, b.maxX + 1, b.maxZ + 1, b.id);
    this.stamp = new Uint32Array(this.b.length + 8000);
    this.stampN = 0;
    this._c = { x: 0, z: 0, d: 0 };
    this._addClutter();
    this.stamp = new Uint32Array(this.b.length);
    this.stampN = 0;
    this._buildAnchors();
  }

  query(x, z, r) {
    const out = [];
    if (++this.stampN > 4e9) { this.stamp.fill(0); this.stampN = 1; }
    const s = this.stampN;
    const ix0 = Math.floor((x - r) / CELL), ix1 = Math.floor((x + r) / CELL);
    const iz0 = Math.floor((z - r) / CELL), iz1 = Math.floor((z + r) / CELL);
    for (let ix = ix0; ix <= ix1; ix++) {
      for (let iz = iz0; iz <= iz1; iz++) {
        const cell = this.grid.get(key(ix, iz));
        if (!cell) continue;
        for (const id of cell) if (this.stamp[id] !== s) { this.stamp[id] = s; out.push(id); }
      }
    }
    return out;
  }

  inside(b, x, z) {
    if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) return false;
    const p = b.p, n = b.n;
    let c = false;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const xi = p[2 * i], zi = p[2 * i + 1], xj = p[2 * j], zj = p[2 * j + 1];
      if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
    }
    return c;
  }

  closest(b, x, z) {
    const p = b.p, n = b.n, o = this._c;
    let best = Infinity;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const ax = p[2 * j], az = p[2 * j + 1], bx = p[2 * i], bz = p[2 * i + 1];
      const dx = bx - ax, dz = bz - az;
      const L = dx * dx + dz * dz || 1e-9;
      let t = ((x - ax) * dx + (z - az) * dz) / L;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const cx = ax + dx * t, cz = az + dz * t;
      const d2 = (x - cx) ** 2 + (z - cz) ** 2;
      if (d2 < best) { best = d2; o.x = cx; o.z = cz; }
    }
    o.d = Math.sqrt(best);
    return o;
  }

  inWater(x, z) {
    const cell = this.wgrid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!cell) return false;
    for (const id of cell) if (this.inside(this.water[id], x, z)) return true;
    return false;
  }

  // Keep a body at street level out of water, like a low wall you can't climb.
  _water(pos, r, vel) {
    if (!this.water.length || pos.y > 1.6) return;
    const seen = new Set();
    for (let ix = Math.floor((pos.x - r) / CELL); ix <= Math.floor((pos.x + r) / CELL); ix++) {
      for (let iz = Math.floor((pos.z - r) / CELL); iz <= Math.floor((pos.z + r) / CELL); iz++) {
        const cell = this.wgrid.get(key(ix, iz));
        if (!cell) continue;
        for (const id of cell) {
          if (seen.has(id)) continue;
          seen.add(id);
          const w = this.water[id];
          const ins = this.inside(w, pos.x, pos.z);
          const c = this.closest(w, pos.x, pos.z);
          let nx, nz;
          if (ins) { nx = c.x - pos.x; nz = c.z - pos.z; const d = Math.hypot(nx, nz) || 1e-6; nx /= d; nz /= d; }
          else if (c.d < r) { nx = (pos.x - c.x) / (c.d || 1e-6); nz = (pos.z - c.z) / (c.d || 1e-6); }
          else continue;
          pos.x = c.x + nx * r; pos.z = c.z + nz * r;
          const vn = vel.x * nx + vel.z * nz;
          if (vn < 0) { vel.x -= vn * nx; vel.z -= vn * nz; }
        }
      }
    }
  }

  // Highest surface under a point (0 = street).
  roofAt(x, z) {
    let h = 0;
    for (const id of this.query(x, z, 0)) {
      const b = this.b[id];
      if (b.maxY > h && this.inside(b, x, z)) h = b.maxY;
    }
    return h;
  }

  floorBelow(x, y, z) {
    let h = 0;
    for (const id of this.query(x, z, 0)) {
      const b = this.b[id];
      if (b.maxY <= y + STEP && b.maxY > h && this.inside(b, x, z)) h = b.maxY;
    }
    return h;
  }

  solidAt(x, y, z, skip = -1) {
    if (y <= 0) return true;
    for (const id of this.query(x, z, 0)) {
      if (id === skip) continue;
      const b = this.b[id];
      if (y > b.minY && y < b.maxY && this.inside(b, x, z)) return true;
    }
    return false;
  }

  // Keep a body of radius r and height h out of buildings. Returns true when standing on something.
  resolve(pos, prevY, r, h, vel, flying = false) {
    const ids = this.query(pos.x, pos.z, r + 0.5);
    const top = Math.max(prevY, pos.y) + STEP;
    for (let it = 0; it < 3; it++) {
      let pushed = false;
      for (const id of ids) {
        const b = this.b[id];
        if (pos.x < b.minX - r || pos.x > b.maxX + r || pos.z < b.minZ - r || pos.z > b.maxZ + r) continue;
        if (b.maxY <= top) continue;
        if (pos.y + h <= b.minY) continue;
        if (b.minY > 0.1 && prevY + h <= b.minY + 0.05) {
          if (this.inside(b, pos.x, pos.z)) { pos.y = b.minY - h; if (vel.y > 0) vel.y = 0; }
          continue;
        }
        const ins = this.inside(b, pos.x, pos.z);
        const c = this.closest(b, pos.x, pos.z);
        let nx, nz;
        if (ins) {
          nx = c.x - pos.x; nz = c.z - pos.z;
          const d = Math.hypot(nx, nz) || 1e-6; nx /= d; nz /= d;
        } else if (c.d < r) {
          nx = (pos.x - c.x) / (c.d || 1e-6); nz = (pos.z - c.z) / (c.d || 1e-6);
        } else continue;
        pos.x = c.x + nx * r; pos.z = c.z + nz * r;
        const vn = vel.x * nx + vel.z * nz;
        if (vn < 0) { vel.x -= vn * nx; vel.z -= vn * nz; }
        pushed = true;
      }
      if (!pushed) break;
    }
    if (!flying) this._water(pos, r, vel);
    let floor = 0;
    for (const id of ids) {
      const b = this.b[id];
      if (b.maxY <= top && b.maxY > floor && this.inside(b, pos.x, pos.z)) floor = b.maxY;
    }
    if (pos.y <= floor + 0.001) {
      pos.y = floor;
      if (vel.y < 0) vel.y = 0;
      return true;
    }
    return false;
  }

  // Stair housings, air-con units and water tanks on flat roofs. You can climb them.
  _addClutter() {
    const base = this.b.length;
    for (let i = 0; i < base; i++) {
      const b = this.b[i];
      if (b.roof !== 0 || b.area < 120 || b.maxY < 8 || this.noTarget.has(i)) continue;
      const r = rng(hash(i) + 77);
      // align with the longest edge
      let ang = 0, best = 0;
      for (let k = 0; k < b.n; k++) {
        const j = (k + 1) % b.n, dx = b.p[2 * j] - b.p[2 * k], dz = b.p[2 * j + 1] - b.p[2 * k + 1], L = Math.hypot(dx, dz);
        if (L > best) { best = L; ang = Math.atan2(dz, dx); }
      }
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const want = Math.min(4, Math.max(1, Math.round(b.area / 420)));
      const placed = [];
      for (let t = 0; t < 40 && placed.length < want; t++) {
        const kind = placed.length === 0 && b.area > 300 ? 1 : r() < 0.6 ? 0 : 2;
        const [w, d, h] = kind === 1 ? [2.6 + r() * 1.6, 2.6 + r() * 1.6, 2.5 + r() * 0.8] : kind === 2 ? [1.8 + r() * 0.8, 1.8 + r() * 0.8, 1.7 + r() * 0.7] : [1.3 + r() * 1.0, 0.9 + r() * 0.5, 1.0 + r() * 0.5];
        const x = b.minX + r() * (b.maxX - b.minX), z = b.minZ + r() * (b.maxZ - b.minZ);
        if (!this.inside(b, x, z)) continue;
        if (this.closest(b, x, z).d < Math.max(w, d) / 2 + 1.4) continue;
        if (placed.some((q) => Math.hypot(q[0] - x, q[1] - z) < 3.5)) continue;
        if (this.roofAt(x, z) > b.maxY + 0.01) continue;
        placed.push([x, z]);
        const pts = [];
        for (const [u, v] of [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]]) pts.push(x + u * ca - v * sa, z + u * sa + v * ca);
        const c = makeBuilding(this.b.length, b.maxY, b.maxY + h, pts, 0, 1);
        Object.assign(c, { top: c.maxY, wallTop: c.maxY, mat: 5, roof: 0, roofH: 0, roofCol: -1, clutter: kind });
        this.b.push(c);
        insert(this.grid, CELL, c.minX - 1, c.minZ - 1, c.maxX + 1, c.maxZ + 1, c.id);
      }
    }
  }

  // Grapple anchors: points just inside roof edges.
  _buildAnchors() {
    const pts = [];
    for (const b of this.b) {
      if (b.maxY < 8 || b.clutter !== undefined) continue;
      const p = b.p, n = b.n;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const x0 = p[2 * i], z0 = p[2 * i + 1], x1 = p[2 * j], z1 = p[2 * j + 1];
        const dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz);
        if (len < 2.5) continue;
        let nx = -dz / len, nz = dx / len;
        const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
        if (!this.inside(b, mx + nx * 0.9, mz + nz * 0.9)) { nx = -nx; nz = -nz; }
        const cnt = Math.max(1, Math.round(len / 8));
        for (let k = 0; k < cnt; k++) {
          const t = (k + 0.5) / cnt;
          const ax = x0 + dx * t + nx * 0.9, az = z0 + dz * t + nz * 0.9;
          if (!this.inside(b, ax, az)) continue;
          const B = this.bounds;
          if (ax < B.minX + 3 || ax > B.maxX - 3 || az < B.minZ + 3 || az > B.maxZ - 3) continue;
          if (this.solidAt(ax, b.maxY + 0.6, az, b.id)) continue;
          pts.push(ax, b.maxY, az, b.id, -nx, -nz);
        }
      }
    }
    this.anchors = new Float32Array(pts);
    this.anchorCount = pts.length / AS;
    this.agrid = new Map();
    for (let i = 0; i < this.anchorCount; i++) {
      const x = this.anchors[AS * i], z = this.anchors[AS * i + 2];
      insert(this.agrid, ACELL, x, z, x, z, i);
    }
  }

  findAnchor(eye, fwd, from, range = 78) {
    const cand = [];
    const cosMax = Math.cos(0.52);
    const ix0 = Math.floor((from.x - range) / ACELL), ix1 = Math.floor((from.x + range) / ACELL);
    const iz0 = Math.floor((from.z - range) / ACELL), iz1 = Math.floor((from.z + range) / ACELL);
    const A = this.anchors;
    for (let ix = ix0; ix <= ix1; ix++) {
      for (let iz = iz0; iz <= iz1; iz++) {
        const cell = this.agrid.get(key(ix, iz));
        if (!cell) continue;
        for (const i of cell) {
          const ax = A[AS * i], ay = A[AS * i + 1], az = A[AS * i + 2];
          if (ay < from.y - 6) continue;
          const px = ax - from.x, py = ay - from.y, pz = az - from.z;
          const pd = Math.hypot(px, py, pz);
          if (pd < 4 || pd > range) continue;
          const hd = Math.hypot(px, pz);
          if (Math.abs(ay - from.y) < 1.2 && hd < 10) continue;
          if (hd > 2 && (-px * A[AS * i + 4] - pz * A[AS * i + 5]) / hd < -0.15) continue;
          const vx = ax - eye.x, vy = ay - eye.y, vz = az - eye.z;
          const d = Math.hypot(vx, vy, vz);
          const dot = (vx * fwd.x + vy * fwd.y + vz * fwd.z) / d;
          if (dot < cosMax) continue;
          const score = Math.acos(Math.min(1, dot)) * 2.4 + (pd / range) * 0.5 - Math.min(ay - from.y, 40) * 0.004;
          cand.push(score, i);
        }
      }
    }
    if (!cand.length) return -1;
    const order = [];
    for (let k = 0; k < cand.length; k += 2) order.push(k);
    order.sort((a, b) => cand[a] - cand[b]);
    for (let k = 0; k < Math.min(6, order.length); k++) {
      const i = cand[order[k] + 1];
      const ax = A[AS * i], ay = A[AS * i + 1], az = A[AS * i + 2], bid = A[AS * i + 3];
      // the body has to fit: check at chest height and at the feet
      if (!this.blocked(from.x, from.y + 1.3, from.z, ax, ay + 0.6, az, bid) && !this.blocked(from.x, from.y + 0.3, from.z, ax, ay + 1.0, az, bid)) return i;
    }
    return -1;
  }

  // Is anything solid on the line? The target building only counts away from its ledge.
  blocked(x0, y0, z0, x1, y1, z1, skip) {
    const d = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
    const steps = Math.floor((d - 1) / 1.0);
    for (let s = 1; s <= steps; s++) {
      const t = s / d, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t, z = z0 + (z1 - z0) * t;
      const nearEnd = Math.hypot(x1 - x, z1 - z) < 2.5;
      if (this.solidAt(x, y, z, nearEnd ? skip : -1)) return true;
    }
    return false;
  }

  streetPoint(r, cx, cz, minD, maxD) {
    for (let tries = 0; tries < 400; tries++) {
      const a = r() * Math.PI * 2, d = minD + r() * (maxD - minD);
      const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      const B = this.bounds;
      if (x < B.minX + 20 || x > B.maxX - 20 || z < B.minZ + 20 || z > B.maxZ - 20) continue;
      let clear = !this.inWater(x, z);
      for (const id of this.query(x, z, 1.5)) {
        const b = this.b[id];
        if (this.inside(b, x, z) || this.closest(b, x, z).d < 1.5) { clear = false; break; }
      }
      if (clear) return { x, z };
    }
    return { x: cx, z: cz };
  }

  roofSpot(b, minEdge = 2.5) {
    if (b.roof !== 0) return null; // heists happen on flat roofs
    const open = (x, z) => this.inside(b, x, z) && this.roofAt(x, z) <= b.maxY + 0.01;
    if (open(b.cx, b.cz) && this.closest(b, b.cx, b.cz).d > 3.5) return { x: b.cx, z: b.cz };
    let best = null, bd = minEdge;
    for (let i = 0; i < 400; i++) {
      const x = b.minX + ((i * 0.618034) % 1) * (b.maxX - b.minX);
      const z = b.minZ + ((i * 0.381966 + 0.17) % 1) * (b.maxZ - b.minZ);
      if (!open(x, z)) continue;
      const d = this.closest(b, x, z).d;
      if (d > bd) { bd = d; best = { x, z }; }
    }
    return best;
  }
}

function hash(i) { return ((i + 1) * 2654435761) >>> 0; }

function makeBuilding(id, minY, maxY, arr, off, scale) {
  const n = (arr.length - off) >> 1;
  const p = new Float32Array(n * 2);
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < n; i++) {
    const x = arr[off + 2 * i] / scale, z = arr[off + 2 * i + 1] / scale;
    p[2 * i] = x; p[2 * i + 1] = z;
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  let a = 0, cx = 0, cz = 0;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = p[2 * i], zi = p[2 * i + 1], xj = p[2 * j], zj = p[2 * j + 1];
    const cr = xj * zi - xi * zj;
    a += cr; cx += (xi + xj) * cr; cz += (zi + zj) * cr;
  }
  a *= 0.5;
  if (Math.abs(a) > 1e-6) { cx /= 6 * a; cz /= 6 * a; } else { cx = (minX + maxX) / 2; cz = (minZ + maxZ) / 2; }
  return { id, minY, maxY, p, n, minX, minZ, maxX, maxZ, area: Math.abs(a), cx, cz };
}

function insert(grid, cs, x0, z0, x1, z1, v) {
  for (let ix = Math.floor(x0 / cs); ix <= Math.floor(x1 / cs); ix++) {
    for (let iz = Math.floor(z0 / cs); iz <= Math.floor(z1 / cs); iz++) {
      const k = key(ix, iz);
      let c = grid.get(k);
      if (!c) grid.set(k, (c = []));
      c.push(v);
    }
  }
}

// ---------- meshes ----------

class Buf {
  constructor() { this.P = []; this.N = []; this.U = []; this.C = []; this.I = []; }
  v(x, y, z, nx, ny, nz, u, w, c) { this.P.push(x, y, z); this.N.push(nx, ny, nz); this.U.push(u, w); this.C.push(c[0], c[1], c[2]); return this.P.length / 3 - 1; }
  // a polygon (list of [x,y,z,u,v]) with a fixed normal, fanned (convex quads and triangles only)
  face(pts, n, c) {
    const base = this.P.length / 3;
    for (const q of pts) this.v(q[0], q[1], q[2], n[0], n[1], n[2], q[3], q[4], c);
    for (let i = 1; i < pts.length - 1; i++) this.I.push(base, base + i, base + i + 1);
  }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.U, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.C, 3));
    g.setIndex(this.I);
    g.computeBoundingSphere();
    return g;
  }
  get empty() { return this.I.length === 0; }
}

// normal of triangle a,b,c and whether it must be flipped to face `want`
function faceNormal(a, b, c) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const l = Math.hypot(nx, ny, nz) || 1;
  return [nx / l, ny / l, nz / l];
}
function orientedFace(buf, pts, want, c) {
  let n = faceNormal(pts[0], pts[1], pts[2]);
  if (n[0] * want[0] + n[1] * want[1] + n[2] * want[2] < 0) { pts = pts.slice().reverse(); n = [-n[0], -n[1], -n[2]]; }
  buf.face(pts, n, c);
}

const TRIM = { 0: [0.86, 0.82, 0.74], 1: [0.82, 0.77, 0.68], 2: [0.9, 0.86, 0.77], 3: [0.95, 0.93, 0.9], 4: [0.55, 0.6, 0.64], 5: [0.68, 0.67, 0.64] };

function fillerBuildings(bounds, seed, waterSide) {
  const SIDES = { north: 0, south: 1, west: 2, east: 3 };
  const r = rng(seed), out = [];
  const skip = waterSide in SIDES ? SIDES[waterSide] : -1;
  for (let i = 0; i < 300; i++) {
    const side = (r() * 4) | 0;
    const pad = side === skip ? 270 : 30, band = 260;
    let x, z;
    if (side < 2) { x = bounds.minX - band + r() * (bounds.maxX - bounds.minX + band * 2); z = side === 0 ? bounds.minZ - pad - r() * band : bounds.maxZ + pad + r() * band; }
    else { z = bounds.minZ - band + r() * (bounds.maxZ - bounds.minZ + band * 2); x = side === 2 ? bounds.minX - pad - r() * band : bounds.maxX + pad + r() * band; }
    const w = 14 + r() * 30, d = 14 + r() * 30, h = 14 + r() * (r() < 0.12 ? 110 : 26);
    const b = makeBuilding(-1, 0, h, [x - w / 2, z - d / 2, x + w / 2, z - d / 2, x + w / 2, z + d / 2, x - w / 2, z + d / 2], 0, 1);
    Object.assign(b, { top: h, wallTop: h, mat: h > 60 ? 4 : (r() * 4) | 0, roof: 0, roofH: 0, roofCol: -1, filler: true });
    out.push(b);
  }
  return out;
}

export function buildCityMeshes(city, renderer, opts = {}) {
  const T = makeTextures();
  const group = new THREE.Group();
  const shadows = !!opts.shadows;
  const pal = city.palette ? city.palette.map((h) => new THREE.Color(h)) : [];
  const roofColour = (b, i) => {
    const k = 0.9 + ((hash(i) >> 5) % 100) / 500;
    if (b.roof === 0 || b.roof === 5) {
      // flat roofs: cool greys, some newer pale membranes
      if (((hash(i) >> 9) % 10) < 3) return [0.6 * k, 0.62 * k, 0.65 * k];
      return [0.4 * k, 0.42 * k, 0.46 * k];
    }
    if (b.roofCol >= 0 && pal[b.roofCol]) return [pal[b.roofCol].r, pal[b.roofCol].g, pal[b.roofCol].b];
    return [0.33, 0.35, 0.38];
  };

  const facade = [0, 1, 2, 3, 4, 5].map(() => new Buf());
  const landmark = new Buf(), shopBuf = new Buf(), trim = new Buf(), roofP = new Buf(), roofF = new Buf(), clutter = new Buf();
  const all = city.b.concat(fillerBuildings(city.bounds, 99, opts.waterSide));

  for (let bi = 0; bi < all.length; bi++) {
    const b = all[bi], p = b.p, n = b.n, hs = hash(bi);
    const shade = 0.88 + ((hs % 1000) / 1000) * 0.22;
    const g3 = [shade, shade, shade];
    if (b.clutter !== undefined) { // plain boxes
      const k = b.clutter === 1 ? 0.62 : b.clutter === 2 ? 0.5 : 0.72;
      const c = [k * shade, k * shade, k * shade * 1.03];
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, ex = p[2 * j] - p[2 * i], ez = p[2 * j + 1] - p[2 * i + 1], L = Math.hypot(ex, ez);
        orientedFace(clutter, [[p[2 * i], b.minY, p[2 * i + 1], 0, 0], [p[2 * j], b.minY, p[2 * j + 1], 1, 0], [p[2 * j], b.maxY, p[2 * j + 1], 1, 1], [p[2 * i], b.maxY, p[2 * i + 1], 0, 1]], outward(city, b, p, i, j, ez / L, -ex / L), c);
      }
      orientedFace(clutter, [0, 1, 2, 3].map((i) => [p[2 * i], b.maxY, p[2 * i + 1], 0, 0]), [0, 1, 0], [c[0] * 1.1, c[1] * 1.1, c[2] * 1.1]);
      continue;
    }
    const isLandmark = city.noTarget.has(b.id) && (b.mat === 2 || b.mat === 3);
    const wallBuf = isLandmark ? landmark : facade[b.mat];
    const tile = b.mat === 4 ? [6, 14.4] : [12, 14.4];
    const shop = !b.filler && city.shops.has(b.id) && b.minY < 0.5 && b.wallTop > 6.5;
    const band = shop ? 4.2 : b.minY;
    const vBase = band - ((hs >> 3) % 4) * 3.6;
    const trimC = TRIM[b.mat];
    const cornice = b.mat !== 4 && b.wallTop - b.minY > 5 && (b.roof === 0 || b.roof === 5) && !b.filler;
    let acc = (hs % 97) * 1.7;

    // outward normals per edge, and mitred offset points for the cornice
    const nrm = [];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, ex = p[2 * j] - p[2 * i], ez = p[2 * j + 1] - p[2 * i + 1], L = Math.hypot(ex, ez) || 1;
      nrm.push(outward(city, b, p, i, j, ez / L, -ex / L));
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const x0 = p[2 * i], z0 = p[2 * i + 1], x1 = p[2 * j], z1 = p[2 * j + 1];
      const len = Math.hypot(x1 - x0, z1 - z0);
      if (len < 0.05) continue;
      const N = nrm[i];
      if (shop) {
        orientedFace(shopBuf, [[x0, 0, z0, acc / 12, 0], [x1, 0, z1, (acc + len) / 12, 0], [x1, 4.2, z1, (acc + len) / 12, 1], [x0, 4.2, z0, acc / 12, 1]], N, g3);
      }
      if (b.wallTop > band + 0.05) {
        const u0 = acc / tile[0], u1 = (acc + len) / tile[0];
        orientedFace(wallBuf, [[x0, band, z0, u0, (band - vBase) / tile[1]], [x1, band, z1, u1, (band - vBase) / tile[1]], [x1, b.wallTop, z1, u1, (b.wallTop - vBase) / tile[1]], [x0, b.wallTop, z0, u0, (b.wallTop - vBase) / tile[1]]], N, g3);
      }
      acc += len;
    }
    if (cornice) {
      const o = 0.32, y1 = b.wallTop - 0.35, y2 = b.wallTop + 0.3;
      const off = [];
      for (let i = 0; i < n; i++) {
        const a = nrm[(i + n - 1) % n], c = nrm[i];
        let mx = a[0] + c[0], mz = a[2] + c[2];
        const ml = Math.hypot(mx, mz) || 1; mx /= ml; mz /= ml;
        const cosH = Math.max(0.35, mx * c[0] + mz * c[2]);
        off.push([p[2 * i] + (mx * o) / cosH, p[2 * i + 1] + (mz * o) / cosH]);
      }
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, N = nrm[i];
        const A = off[i], B = off[j];
        orientedFace(trim, [[A[0], y1, A[1], 0, 0], [B[0], y1, B[1], 1, 0], [B[0], y2, B[1], 1, 1], [A[0], y2, A[1], 0, 1]], N, trimC);
        orientedFace(trim, [[p[2 * i], y2, p[2 * i + 1], 0, 0], [p[2 * j], y2, p[2 * j + 1], 1, 0], [B[0], y2, B[1], 1, 1], [A[0], y2, A[1], 0, 1]], [0, 1, 0], trimC.map((v) => v * 1.06));
        orientedFace(trim, [[p[2 * i], y1, p[2 * i + 1], 0, 0], [p[2 * j], y1, p[2 * j + 1], 1, 0], [B[0], y1, B[1], 1, 1], [A[0], y1, A[1], 0, 1]], [0, -1, 0], trimC.map((v) => v * 0.6));
      }
    }
    addRoof(b, p, n, roofColour(b, bi), roofP, roofF, wallBuf, tile, vBase, g3);
  }

  const std = (o) => new THREE.MeshStandardMaterial(o);
  const facadeMats = T.facades.map((f, i) => std({
    map: f.map, emissiveMap: f.emissiveMap, emissive: 0xffffff, emissiveIntensity: 0.12, roughnessMap: f.roughnessMap, roughness: 1,
    metalness: i === 4 ? 0.5 : 0, envMapIntensity: i === 4 ? 0.9 : 0.8, vertexColors: true,
  }));
  const stone = T.facades[2];
  const landmarkMat = std({ map: stone.map, roughnessMap: stone.roughnessMap, roughness: 1, emissive: 0x5a3c18, emissiveIntensity: 0.06, vertexColors: true, color: 0xfff2dc });
  const meshes = [];
  const add = (buf, mat, cast = true) => {
    if (buf.empty) return null;
    const m = new THREE.Mesh(buf.geo(), mat);
    m.castShadow = shadows && cast; m.receiveShadow = shadows;
    group.add(m); meshes.push(m);
    return m;
  };
  facade.forEach((buf, i) => add(buf, facadeMats[i]));
  add(landmark, landmarkMat);
  add(shopBuf, std({ map: T.shops.map, emissiveMap: T.shops.emissiveMap, emissive: 0xffffff, emissiveIntensity: 0.4, roughnessMap: T.shops.roughnessMap, roughness: 1, vertexColors: true }));
  add(trim, std({ vertexColors: true, roughness: 0.85 }));
  add(roofP, std({ map: T.slate, vertexColors: true, roughness: 0.7, envMapIntensity: 0.7 }));
  add(roofF, std({ map: T.gravel, vertexColors: true, roughness: 0.95 }));
  add(clutter, std({ vertexColors: true, roughness: 0.6, metalness: 0.25 }));

  // street, pavements and kerbs
  const B = city.bounds;
  const W = B.maxX - B.minX + 1200, D = B.maxZ - B.minZ + 1200;
  T.asphalt.repeat.set(W / 10, D / 10);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(W, D), std({ map: T.asphalt, roughness: 0.92 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.set((B.minX + B.maxX) / 2, 0, (B.minZ + B.maxZ) / 2);
  ground.receiveShadow = shadows;
  group.add(ground);

  const pave = new Buf(), kerb = new Buf(), white = [1, 1, 1], kc = [0.72, 0.71, 0.68];
  const lampSpots = [];
  for (const piece of city.pv) {
    const rings = piece.map((r) => { const v = []; for (let i = 0; i < r.length; i += 2) v.push(new THREE.Vector2(r[i] / 10, r[i + 1] / 10)); return v; });
    if (rings[0].length < 3) continue;
    let tris;
    try { tris = THREE.ShapeUtils.triangulateShape(rings[0], rings.slice(1)); } catch (e) { continue; }
    const flatPts = rings.flat(), base = pave.P.length / 3;
    for (const v of flatPts) pave.v(v.x, 0.13, v.y, 0, 1, 0, v.x / 3.6, v.y / 3.6, white);
    for (const [a, c, d] of tris) {
      const A = flatPts[a], C = flatPts[c], Dd = flatPts[d];
      const up = (C.y - A.y) * (Dd.x - A.x) - (C.x - A.x) * (Dd.y - A.y);
      if (up > 0) pave.I.push(base + a, base + c, base + d); else pave.I.push(base + a, base + d, base + c);
    }
    // kerb faces and lamp spots along the outer edge (skip the straight cuts between tiles)
    const o = rings[0];
    let run = 0;
    for (let i = 0; i < o.length; i++) {
      const A = o[i], Bp = o[(i + 1) % o.length];
      const onSeam = (Math.abs(A.x - Bp.x) < 0.05 && Math.abs(A.x / 200 - Math.round(A.x / 200)) < 0.001) || (Math.abs(A.y - Bp.y) < 0.05 && Math.abs(A.y / 200 - Math.round(A.y / 200)) < 0.001);
      if (onSeam) continue;
      const ex = Bp.x - A.x, ez = Bp.y - A.y, L = Math.hypot(ex, ez);
      if (L < 0.1) continue;
      let nx = ez / L, nz = -ex / L;
      // the kerb faces the road: away from the nearest building
      const mx = (A.x + Bp.x) / 2, mz = (A.y + Bp.y) / 2;
      if (nearBuilding(city, mx + nx * 1.5, mz + nz * 1.5) < nearBuilding(city, mx - nx * 1.5, mz - nz * 1.5)) { nx = -nx; nz = -nz; }
      orientedFace(kerb, [[A.x, 0, A.y, 0, 0], [Bp.x, 0, Bp.y, L / 2, 0], [Bp.x, 0.13, Bp.y, L / 2, 0.1], [A.x, 0.13, A.y, 0, 0.1]], [nx, 0, nz], kc);
      for (let s = (26 - run) % 26; s < L; s += 26) lampSpots.push([A.x + (ex * s) / L - nx * 0.55, A.y + (ez * s) / L - nz * 0.55]);
      run = (run + L) % 26;
    }
  }
  add(pave, std({ map: T.paving, vertexColors: true, roughness: 0.85 }), false);
  add(kerb, std({ vertexColors: true, roughness: 0.8 }), false);

  // parks and water
  const flat = (polys, y, mat) => {
    const buf = new Buf(), c = [1, 1, 1];
    for (const w of polys) {
      const pts = []; for (let i = 0; i < w.n; i++) pts.push(new THREE.Vector2(w.p[2 * i], w.p[2 * i + 1]));
      let tris; try { tris = THREE.ShapeUtils.triangulateShape(pts, []); } catch (e) { continue; }
      const base = buf.P.length / 3;
      for (const v of pts) buf.v(v.x, y, v.y, 0, 1, 0, v.x / 6, v.y / 6, c);
      for (const [a, b2, d] of tris) {
        const up = (pts[b2].y - pts[a].y) * (pts[d].x - pts[a].x) - (pts[b2].x - pts[a].x) * (pts[d].y - pts[a].y);
        if (up > 0) buf.I.push(base + a, base + b2, base + d); else buf.I.push(base + a, base + d, base + b2);
      }
    }
    return add(buf, mat, false);
  };
  const grass = T.gravel.clone(); grass.needsUpdate = true;
  flat(city.green, 0.05, std({ map: grass, color: 0x5f7a43, roughness: 1 }));
  T.water.repeat.set(1 / 24, 1 / 24);
  const waterMat = std({ color: 0x2c434d, roughness: 0.06, metalness: 0.15, normalMap: T.water, normalScale: new THREE.Vector2(0.55, 0.55), envMapIntensity: 1.4 });
  flat(city.water, 0.08, waterMat);
  if (opts.waterSide) {
    const wide = 250, len = Math.max(W, D);
    const ew = opts.waterSide === 'east' || opts.waterSide === 'west';
    const river = new THREE.Mesh(new THREE.PlaneGeometry(ew ? wide : len, ew ? len : wide), waterMat);
    river.rotation.x = -Math.PI / 2;
    const cx = (B.minX + B.maxX) / 2, cz = (B.minZ + B.maxZ) / 2;
    const pos = { east: [B.maxX + wide / 2 + 6, cz], west: [B.minX - wide / 2 - 6, cz], north: [cx, B.minZ - wide / 2 - 6], south: [cx, B.maxZ + wide / 2 + 6] }[opts.waterSide];
    river.position.set(pos[0], 0.1, pos[1]);
    river.receiveShadow = shadows;
    group.add(river);
  }

  // lamp posts and plane trees
  const r = rng(31);
  const lamps = lampSpots.filter(([x, z]) => x > B.minX - 40 && x < B.maxX + 40 && z > B.minZ - 40 && z < B.maxZ + 40 && city.roofAt(x, z) === 0);
  const treeSpots = [];
  for (const [x, z] of lampSpots) if (r() < 0.38 && nearBuilding(city, x, z) > 2.6) treeSpots.push([x + (r() - 0.5) * 3, z + (r() - 0.5) * 3, 0.9 + r() * 0.4]);
  for (const g of city.green) {
    const want = Math.min(70, Math.floor(g.area / 160));
    for (let t = 0; t < want * 4 && want > 0; t++) {
      const x = g.minX + r() * (g.maxX - g.minX), z = g.minZ + r() * (g.maxZ - g.minZ);
      if (!city.inside(g, x, z) || city.inWater(x, z) || city.roofAt(x, z) > 0) continue;
      treeSpots.push([x, z, 0.9 + r() * 0.6]);
      if (treeSpots.length > 1400) break;
    }
  }
  const lampGroup = makeLamps(lamps, shadows);
  const treeGroup = makeTrees(treeSpots, shadows);
  group.add(lampGroup, treeGroup);
  const props = new PropHider([
    { spots: lamps, meshes: lampGroup.userData.meshes, top: 6.2, r: 1.2 },
    { spots: treeSpots, meshes: treeGroup.userData.meshes, top: 8.5, r: 3.2 },
  ]);

  // gently moving water; street props that would block the view get hidden
  const update = (dt, cam, target) => {
    T.water.offset.x += dt * 0.004; T.water.offset.y += dt * 0.0025;
    if (cam && target) props.update(cam, target);
  };
  return { group, update, lampCount: lamps.length, treeCount: treeSpots.length };
}

function nearBuilding(city, x, z) {
  let d = 99;
  for (const id of city.query(x, z, 6)) { const b = city.b[id]; if (b.minY > 0.5) continue; d = Math.min(d, city.inside(b, x, z) ? 0 : city.closest(b, x, z).d); }
  return d;
}

function outward(city, b, p, i, j, nx, nz) {
  const mx = (p[2 * i] + p[2 * j]) / 2, mz = (p[2 * i + 1] + p[2 * j + 1]) / 2;
  if (city.inside(b, mx + nx * 0.05, mz + nz * 0.05)) { nx = -nx; nz = -nz; }
  return [nx, 0, nz];
}

function addRoof(b, p, n, rc, roofP, roofF, wallBuf, tile, vBase, g3) {
  const y0 = b.wallTop, y1 = b.top;
  const cap = (buf, y) => {
    const contour = []; for (let i = 0; i < n; i++) contour.push(new THREE.Vector2(p[2 * i], p[2 * i + 1]));
    let tris; try { tris = THREE.ShapeUtils.triangulateShape(contour, []); } catch (e) { return; }
    const base = buf.P.length / 3;
    for (let i = 0; i < n; i++) buf.v(p[2 * i], y, p[2 * i + 1], 0, 1, 0, p[2 * i] / 3, p[2 * i + 1] / 3, rc);
    for (const [a, c, d] of tris) {
      const up = (p[2 * c + 1] - p[2 * a + 1]) * (p[2 * d] - p[2 * a]) - (p[2 * c] - p[2 * a]) * (p[2 * d + 1] - p[2 * a + 1]);
      if (up > 0) buf.I.push(base + a, base + c, base + d); else buf.I.push(base + a, base + d, base + c);
    }
  };
  const slope = (pts) => orientedFace(roofP, pts.map((q) => [q[0], q[1], q[2], q[0] / 5 + q[2] / 9, q[1] / 4 + q[2] / 5]), [0, 1, 0], rc);
  if (b.roof === 0) { cap(roofF, y0); return; }
  if (b.roof === 5) { cap(roofF, y0 + (y1 - y0) * 0.5); return; }
  const c = [b.cx, b.cz];
  if (b.roof === 3 || ((b.roof === 1 || b.roof === 2) && n !== 4)) { // pyramid (also the fallback)
    const apex = b.roof === 3 ? y1 : y0 + (y1 - y0) * 0.8;
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; slope([[p[2 * i], y0, p[2 * i + 1]], [p[2 * j], y0, p[2 * j + 1]], [c[0], apex, c[1]]]); }
    return;
  }
  if (b.roof === 4 || b.roof === 6) { // dome, or mansard: rings drawn in towards the middle
    const rings = b.roof === 4 ? [0, 0.2, 0.38, 0.55, 0.7, 0.82, 0.92, 1] : [0, 1];
    const ring = (t) => {
      const s = b.roof === 4 ? Math.cos(t * Math.PI / 2) : 0.72, y = b.roof === 4 ? y0 + (y1 - y0) * Math.sin(t * Math.PI / 2) : y1;
      const out = []; for (let i = 0; i < n; i++) out.push([c[0] + (p[2 * i] - c[0]) * s, y, c[1] + (p[2 * i + 1] - c[1]) * s]);
      return out;
    };
    let prev = ring(0).map((q, i) => [p[2 * i], y0, p[2 * i + 1]]);
    for (let k = 1; k < rings.length; k++) {
      const cur = ring(rings[k]);
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const quad = [prev[i], prev[j], cur[j], cur[i]];
        if (Math.hypot(cur[i][0] - cur[j][0], cur[i][2] - cur[j][2]) < 0.02) slope([prev[i], prev[j], cur[i]]); else slope(quad);
      }
      prev = cur;
    }
    if (b.roof === 6) {
      const contour = prev.map((q) => new THREE.Vector2(q[0], q[2]));
      let tris; try { tris = THREE.ShapeUtils.triangulateShape(contour, []); } catch (e) { tris = []; }
      const base = roofF.P.length / 3;
      for (const q of prev) roofF.v(q[0], q[1], q[2], 0, 1, 0, q[0] / 6, q[2] / 6, rc);
      for (const [a, b2, d] of tris) {
        const up = (contour[b2].y - contour[a].y) * (contour[d].x - contour[a].x) - (contour[b2].x - contour[a].x) * (contour[d].y - contour[a].y);
        if (up > 0) roofF.I.push(base + a, base + b2, base + d); else roofF.I.push(base + a, base + d, base + b2);
      }
    }
    return;
  }
  // gabled or hipped on a four-sided footprint: ridge along the long axis
  const v = [0, 1, 2, 3].map((i) => [p[2 * i], p[2 * i + 1]]);
  const L = (a, b2) => Math.hypot(v[a][0] - v[b2][0], v[a][1] - v[b2][1]);
  const longA = L(0, 1) + L(2, 3) >= L(1, 2) + L(3, 0);
  const [i0, i1, i2, i3] = longA ? [0, 1, 2, 3] : [1, 2, 3, 0];
  const mid = (a, b2) => [(v[a][0] + v[b2][0]) / 2, (v[a][1] + v[b2][1]) / 2];
  let R0 = mid(i3, i0), R1 = mid(i1, i2);
  if (b.roof === 2) {
    const span = Math.hypot(R1[0] - R0[0], R1[1] - R0[1]) || 1, half = Math.min(0.45, (L(i1, i2) / 2) / span);
    R0 = [R0[0] + (R1[0] - R0[0]) * half, R0[1] + (R1[1] - R0[1]) * half];
    R1 = [R1[0] - (R1[0] - mid(i3, i0)[0]) * half, R1[1] - (R1[1] - mid(i3, i0)[1]) * half];
  }
  const P = (i) => [v[i][0], y0, v[i][1]], Rv = (r) => [r[0], y1, r[1]];
  slope([P(i0), P(i1), Rv(R1), Rv(R0)]);
  slope([P(i2), P(i3), Rv(R0), Rv(R1)]);
  if (b.roof === 2) { slope([P(i1), P(i2), Rv(R1)]); slope([P(i3), P(i0), Rv(R0)]); return; }
  // gable ends are walls
  for (const [a, b2, r] of [[i1, i2, R1], [i3, i0, R0]]) {
    const ex = v[b2][0] - v[a][0], ez = v[b2][1] - v[a][1], l = Math.hypot(ex, ez) || 1;
    let nx = ez / l, nz = -ex / l;
    const mx = (v[a][0] + v[b2][0]) / 2, mz = (v[a][1] + v[b2][1]) / 2;
    if ((mx - b.cx) * nx + (mz - b.cz) * nz < 0) { nx = -nx; nz = -nz; }
    orientedFace(wallBuf, [[v[a][0], y0, v[a][1], 0, (y0 - vBase) / tile[1]], [v[b2][0], y0, v[b2][1], l / tile[0], (y0 - vBase) / tile[1]], [r[0], y1, r[1], l / 2 / tile[0], (y1 - vBase) / tile[1]]], [nx, 0, nz], g3);
  }
}

// London lamp posts: dark iron posts with a warm lantern.
function makeLamps(spots, shadows) {
  const g = new THREE.Group();
  if (!spots.length) return g;
  const post = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.06, 0.11, 5.6, 6), new THREE.MeshStandardMaterial({ color: 0x1b211e, roughness: 0.5, metalness: 0.6 }), spots.length);
  const head = new THREE.InstancedMesh(new THREE.BoxGeometry(0.34, 0.55, 0.34), new THREE.MeshStandardMaterial({ color: 0x2a2a24, emissive: 0xffc77a, emissiveIntensity: 0.9 }), spots.length);
  const m = new THREE.Matrix4();
  spots.forEach(([x, z], i) => { m.makeTranslation(x, 2.8, z); post.setMatrixAt(i, m); m.makeTranslation(x, 5.75, z); head.setMatrixAt(i, m); });
  post.castShadow = shadows;
  g.add(post, head);
  g.userData.meshes = [post, head];
  return g;
}

// Hides lamp posts and trees that stand between the camera and the runner.
class PropHider {
  constructor(sets) {
    this.sets = sets.filter((s) => s.spots.length);
    for (const s of this.sets) {
      s.grid = new Map();
      s.spots.forEach(([x, z], i) => { const k = ((x / 12) | 0) * 4096 + ((z / 12) | 0); if (!s.grid.has(k)) s.grid.set(k, []); s.grid.get(k).push(i); });
      s.hidden = new Map();
    }
    this.m = new THREE.Matrix4();
    this.zero = new THREE.Matrix4().makeScale(0, 0, 0);
  }
  update(cam, t) {
    for (const s of this.sets) {
      const want = new Set();
      if (Math.min(cam.y, t.y) < s.top) {
        const x0 = Math.min(cam.x, t.x) - s.r, x1 = Math.max(cam.x, t.x) + s.r, z0 = Math.min(cam.z, t.z) - s.r, z1 = Math.max(cam.z, t.z) + s.r;
        const dx = t.x - cam.x, dz = t.z - cam.z, L2 = dx * dx + dz * dz || 1;
        for (let gx = Math.floor(x0 / 12) - 1; gx <= Math.floor(x1 / 12) + 1; gx++) for (let gz = Math.floor(z0 / 12) - 1; gz <= Math.floor(z1 / 12) + 1; gz++) {
          const cell = s.grid.get(gx * 4096 + gz); if (!cell) continue;
          for (const i of cell) {
            const [x, z] = s.spots[i];
            const u = Math.max(0, Math.min(1, ((x - cam.x) * dx + (z - cam.z) * dz) / L2));
            if (u > 0.92) continue; // never hide things beyond the runner
            if (Math.hypot(cam.x + dx * u - x, cam.z + dz * u - z) < s.r) want.add(i);
          }
        }
      }
      let dirty = false;
      for (const [i, mats] of s.hidden) if (!want.has(i)) { s.meshes.forEach((me, k) => me.setMatrixAt(i, mats[k])); s.hidden.delete(i); dirty = true; }
      for (const i of want) if (!s.hidden.has(i)) {
        s.hidden.set(i, s.meshes.map((me) => { const m = new THREE.Matrix4(); me.getMatrixAt(i, m); me.setMatrixAt(i, this.zero); return m; }));
        dirty = true;
      }
      if (dirty) for (const me of s.meshes) me.instanceMatrix.needsUpdate = true;
    }
  }
}

function makeTrees(spots, shadows) {
  const g = new THREE.Group();
  if (!spots.length) return g;
  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.3, 4, 6); trunkGeo.translate(0, 2, 0);
  const crownGeo = new THREE.IcosahedronGeometry(2.6, 1);
  const pos = crownGeo.attributes.position, r = rng(5), col = [];
  for (let i = 0; i < pos.count; i++) {
    const k = 0.82 + r() * 0.36;
    pos.setXYZ(i, pos.getX(i) * k, pos.getY(i) * k * 0.85, pos.getZ(i) * k);
    const t = 0.85 + r() * 0.3;
    col.push(0.27 * t, 0.36 * t, 0.17 * t);
  }
  crownGeo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  crownGeo.computeVertexNormals();
  crownGeo.translate(0, 5.6, 0);
  const trunk = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: 0x5b5145, roughness: 0.9 }), spots.length);
  const crown = new THREE.InstancedMesh(crownGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, flatShading: true }), spots.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  spots.forEach(([x, z, k], i) => {
    q.setFromAxisAngle(up, (i * 2.399) % 6.283);
    s.set(k, k * (0.9 + (i % 5) * 0.06), k);
    m.compose(p.set(x, 0, z), q, s);
    trunk.setMatrixAt(i, m); crown.setMatrixAt(i, m);
  });
  trunk.castShadow = crown.castShadow = shadows;
  crown.receiveShadow = shadows;
  g.add(trunk, crown);
  g.userData.meshes = [trunk, crown];
  return g;
}

export function glowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
