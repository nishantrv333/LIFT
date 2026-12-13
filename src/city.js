// The city: building volumes for collision, grapple anchors on roof edges, and the meshes.
import * as THREE from 'three';
import { rng } from './util.js';

const STEP = 0.45;      // ledges lower than this are stepped onto
const CELL = 16;        // collision grid cell (m)
const ACELL = 24;       // anchor grid cell (m)
export const AS = 6;    // anchor stride: x, y, z, building, outward nx, nz
const key = (ix, iz) => (ix + 4096) * 8192 + (iz + 4096);

export class City {
  constructor(data) {
    const [x0, z0, x1, z1] = data.bounds;
    this.bounds = { minX: x0, minZ: z0, maxX: x1, maxZ: z1 };
    this.palette = data.palette;
    this.attribution = data.attribution;
    this.b = [];
    for (const row of data.b) this.b.push(makeBuilding(this.b.length, row[0] / 10, row[1] / 10, row[2], row, 3, 10));

    this.grid = new Map();
    for (const b of this.b) insert(this.grid, CELL, b.minX - 1, b.minZ - 1, b.maxX + 1, b.maxZ + 1, b.id);
    this.stamp = new Uint32Array(this.b.length);
    this.stampN = 0;
    this._c = { x: 0, z: 0, d: 0 };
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

  // Highest roof under a point (0 = street).
  roofAt(x, z) {
    let h = 0;
    for (const id of this.query(x, z, 0)) {
      const b = this.b[id];
      if (b.maxY > h && this.inside(b, x, z)) h = b.maxY;
    }
    return h;
  }

  // Top surface under (x,z) that is at or below y.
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
  resolve(pos, prevY, r, h, vel) {
    const ids = this.query(pos.x, pos.z, r + 0.5);
    const top = Math.max(prevY, pos.y) + STEP;
    for (let it = 0; it < 3; it++) {
      let pushed = false;
      for (const id of ids) {
        const b = this.b[id];
        if (pos.x < b.minX - r || pos.x > b.maxX + r || pos.z < b.minZ - r || pos.z > b.maxZ + r) continue;
        if (b.maxY <= top) continue;            // we are above it or can step up
        if (pos.y + h <= b.minY) continue;      // passing under an overhang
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

  // Grapple anchors: points just inside roof edges.
  _buildAnchors() {
    const pts = [];
    for (const b of this.b) {
      if (b.maxY < 8) continue;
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
          if (this.solidAt(ax, b.maxY + 0.6, az, b.id)) continue; // covered by a taller part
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

  // Best roof-edge anchor roughly where the camera looks, with a clear line from the player.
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
          if (Math.abs(ay - from.y) < 1.2 && hd < 10) continue; // same roof, just walk
          // only ledges whose edge faces you: the far edge of a roof would fling you off it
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
      if (!this.blocked(from.x, from.y + 1.3, from.z, A[AS * i], A[AS * i + 1] + 0.6, A[AS * i + 2], A[AS * i + 3])) return i;
    }
    return -1;
  }

  blocked(x0, y0, z0, x1, y1, z1, skip) {
    const d = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
    const steps = Math.floor((d - 2) / 2.5);
    for (let s = 1; s <= steps; s++) {
      const t = (s * 2.5) / d;
      if (this.solidAt(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, z0 + (z1 - z0) * t, skip)) return true;
    }
    return false;
  }

  // A random street point (not inside any building).
  streetPoint(r, cx, cz, minD, maxD) {
    for (let tries = 0; tries < 400; tries++) {
      const a = r() * Math.PI * 2, d = minD + r() * (maxD - minD);
      const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      const B = this.bounds;
      if (x < B.minX + 20 || x > B.maxX - 20 || z < B.minZ + 20 || z > B.maxZ - 20) continue;
      let clear = true;
      for (const id of this.query(x, z, 1.5)) {
        const b = this.b[id];
        if (this.inside(b, x, z) || this.closest(b, x, z).d < 1.5) { clear = false; break; }
      }
      if (clear) return { x, z };
    }
    return { x: cx, z: cz };
  }

  // A point on open roof (nothing taller standing on it), away from the edges. Null if none.
  roofSpot(b, minEdge = 2.5) {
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

function makeBuilding(id, minY, maxY, ci, arr, off, scale) {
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
  return { id, minY, maxY, ci, p, n, minX, minZ, maxX, maxZ, area: Math.abs(a), cx, cz };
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

function windowTextures() {
  const S = 256, N = 8, cw = S / N;
  const c1 = document.createElement('canvas'); c1.width = c1.height = S;
  const c2 = document.createElement('canvas'); c2.width = c2.height = S;
  const g1 = c1.getContext('2d'), g2 = c2.getContext('2d');
  g1.fillStyle = '#c3c7cf'; g1.fillRect(0, 0, S, S);
  g2.fillStyle = '#000'; g2.fillRect(0, 0, S, S);
  const r = rng(7);
  for (let iy = 0; iy < N; iy++) {
    for (let ix = 0; ix < N; ix++) {
      const x = ix * cw + cw * 0.16, y = iy * cw + cw * 0.2, w = cw * 0.68, h = cw * 0.52;
      g1.fillStyle = '#39404e'; g1.fillRect(x, y, w, h);
      const v = r();
      if (v < 0.4) {
        const warm = r() < 0.75;
        const k = 0.55 + r() * 0.45;
        g2.fillStyle = warm ? `rgba(255,${190 + (r() * 40) | 0},${120 + (r() * 50) | 0},${k})` : `rgba(150,${190 + (r() * 30) | 0},255,${k})`;
        g2.fillRect(x, y, w, h);
      } else if (v < 0.55) {
        g2.fillStyle = 'rgba(90,110,150,0.45)'; g2.fillRect(x, y, w, h);
      }
    }
  }
  const t1 = new THREE.CanvasTexture(c1), t2 = new THREE.CanvasTexture(c2);
  for (const t of [t1, t2]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
  }
  return [t1, t2];
}

// Buildings outside the job zone, so the map doesn't end in a void.
function fillerBuildings(bounds, seed) {
  const r = rng(seed), out = [];
  const pad = 30, band = 260;
  for (let i = 0; i < 260; i++) {
    const side = (r() * 4) | 0;
    let x, z;
    if (side < 2) { x = bounds.minX - band + r() * (bounds.maxX - bounds.minX + band * 2); z = side === 0 ? bounds.minZ - pad - r() * band : bounds.maxZ + pad + r() * band; }
    else { z = bounds.minZ - band + r() * (bounds.maxZ - bounds.minZ + band * 2); x = side === 2 ? bounds.minX - pad - r() * band : bounds.maxX + pad + r() * band; }
    const w = 14 + r() * 30, d = 14 + r() * 30, h = 14 + r() * (r() < 0.15 ? 120 : 34);
    const arr = [x - w / 2, z - d / 2, x + w / 2, z - d / 2, x + w / 2, z + d / 2, x - w / 2, z + d / 2];
    out.push(makeBuilding(-1, 0, h, (r() * 4) | 0, arr, 0, 1));
  }
  return out;
}

export function buildCityMeshes(city, renderer) {
  const group = new THREE.Group();
  const [mapTex, emiTex] = windowTextures();
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  mapTex.anisotropy = emiTex.anisotropy = aniso;

  const pal = city.palette.map((h) => new THREE.Color(h));
  const all = city.b.concat(fillerBuildings(city.bounds, 99));

  const wP = [], wN = [], wU = [], wC = [], wI = [];
  const rP = [], rC = [], rI = [];
  const eP = [];
  const col = new THREE.Color();

  for (let bi = 0; bi < all.length; bi++) {
    const b = all[bi];
    const hseed = ((bi + 1) * 2654435761) >>> 0;
    col.copy(pal[b.ci % pal.length]).multiplyScalar(0.82 + ((hseed % 1000) / 1000) * 0.36);
    const p = b.p, n = b.n;
    let acc = (hseed % 97) * 1.7;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const x0 = p[2 * i], z0 = p[2 * i + 1], x1 = p[2 * j], z1 = p[2 * j + 1];
      const dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz);
      if (len < 0.05) continue;
      let nx = dz / len, nz = -dx / len;
      const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
      if (city.inside(b, mx + nx * 0.05, mz + nz * 0.05)) { nx = -nx; nz = -nz; }
      const base = wP.length / 3;
      wP.push(x0, b.minY, z0, x1, b.minY, z1, x1, b.maxY, z1, x0, b.maxY, z0);
      for (let k = 0; k < 4; k++) { wN.push(nx, 0, nz); wC.push(col.r, col.g, col.b); }
      const u0 = acc / 24, u1 = (acc + len) / 24, v0 = b.minY / 28.8, v1 = b.maxY / 28.8;
      wU.push(u0, v0, u1, v0, u1, v1, u0, v1);
      // winding: front face must point along the outward normal
      // (p1-p0) x (p2-p0) = (-dz*H, 0, dx*H): its horizontal part must match the outward normal
      const facesOut = -dz * nx + dx * nz > 0;
      if (facesOut) wI.push(base, base + 1, base + 2, base, base + 2, base + 3);
      else wI.push(base, base + 2, base + 1, base, base + 3, base + 2);
      acc += len;
      if (b.maxY >= 8) eP.push(x0, b.maxY + 0.06, z0, x1, b.maxY + 0.06, z1);
    }
    // roof
    const contour = [];
    for (let i = 0; i < n; i++) contour.push(new THREE.Vector2(p[2 * i], p[2 * i + 1]));
    const tris = THREE.ShapeUtils.triangulateShape(contour, []);
    const base = rP.length / 3;
    for (let i = 0; i < n; i++) { rP.push(p[2 * i], b.maxY, p[2 * i + 1]); rC.push(col.r * 0.5, col.g * 0.52, col.b * 0.6); }
    for (const t of tris) {
      const [a, c, d] = t;
      const ax = p[2 * a], az = p[2 * a + 1], cx = p[2 * c], cz = p[2 * c + 1], dx2 = p[2 * d], dz2 = p[2 * d + 1];
      const up = (cz - az) * (dx2 - ax) - (cx - ax) * (dz2 - az); // y of (c-a)x(d-a)
      if (up > 0) rI.push(base + a, base + c, base + d); else rI.push(base + a, base + d, base + c);
    }
  }

  const wallGeo = new THREE.BufferGeometry();
  wallGeo.setAttribute('position', new THREE.Float32BufferAttribute(wP, 3));
  wallGeo.setAttribute('normal', new THREE.Float32BufferAttribute(wN, 3));
  wallGeo.setAttribute('uv', new THREE.Float32BufferAttribute(wU, 2));
  wallGeo.setAttribute('color', new THREE.Float32BufferAttribute(wC, 3));
  wallGeo.setIndex(wI);
  const wallMat = new THREE.MeshLambertMaterial({ map: mapTex, emissiveMap: emiTex, emissive: 0xffffff, emissiveIntensity: 1.0, vertexColors: true });
  group.add(new THREE.Mesh(wallGeo, wallMat));

  const roofGeo = new THREE.BufferGeometry();
  roofGeo.setAttribute('position', new THREE.Float32BufferAttribute(rP, 3));
  roofGeo.setAttribute('color', new THREE.Float32BufferAttribute(rC, 3));
  const rN = new Float32Array(rP.length); for (let i = 1; i < rN.length; i += 3) rN[i] = 1;
  roofGeo.setAttribute('normal', new THREE.BufferAttribute(rN, 3));
  roofGeo.setIndex(rI);
  group.add(new THREE.Mesh(roofGeo, new THREE.MeshLambertMaterial({ vertexColors: true })));

  const edgeGeo = new THREE.BufferGeometry();
  edgeGeo.setAttribute('position', new THREE.Float32BufferAttribute(eP, 3));
  group.add(new THREE.LineSegments(edgeGeo, new THREE.LineBasicMaterial({ color: 0x4fd1c5, transparent: true, opacity: 0.38 })));

  // street
  const B = city.bounds;
  const W = B.maxX - B.minX + 900, D = B.maxZ - B.minZ + 900;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshLambertMaterial({ color: 0x232936 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.set((B.minX + B.maxX) / 2, 0, (B.minZ + B.maxZ) / 2);
  group.add(ground);

  // street lamps: warm glow points in the gaps between buildings
  const r = rng(5), lamp = [];
  for (let i = 0; i < 2600 && lamp.length < 1800; i++) {
    const x = B.minX + r() * (B.maxX - B.minX), z = B.minZ + r() * (B.maxZ - B.minZ);
    if (city.roofAt(x, z) > 0) continue;
    let near = false;
    for (const id of city.query(x, z, 4)) if (city.closest(city.b[id], x, z).d < 4) { near = true; break; }
    if (!near) continue;
    lamp.push(x, 5.5, z);
  }
  const lampGeo = new THREE.BufferGeometry();
  lampGeo.setAttribute('position', new THREE.Float32BufferAttribute(lamp, 3));
  group.add(new THREE.Points(lampGeo, new THREE.PointsMaterial({ size: 5, map: glowTexture(), color: 0xffb25e, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.85 })));

  return group;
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
