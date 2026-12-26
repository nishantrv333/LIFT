// Facades, roofs and streets drawn on canvases at load time: nothing extra to download.
// Each facade has three maps: colour, lit windows (emissive) and roughness (glass is glossy).
import * as THREE from 'three';
import { rng } from './util.js';

const S = 512;

function cv(w = S, h = S) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}

function grain(g, w, h, amt, seed) {
  const r = rng(seed), img = g.getImageData(0, 0, w, h), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (r() - 0.5) * amt;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
}

function streaks(g, w, h, n, color, seed) {
  const r = rng(seed);
  for (let i = 0; i < n; i++) {
    const x = r() * w, sw = 3 + r() * 12, len = h * (0.15 + r() * 0.5), y0 = r() * h * 0.7;
    const gr = g.createLinearGradient(0, y0, 0, y0 + len);
    gr.addColorStop(0, color.replace('A', String(0.05 + r() * 0.08)));
    gr.addColorStop(1, color.replace('A', '0'));
    g.fillStyle = gr;
    g.fillRect(x, y0, sw, len);
  }
}

function tex(c, srgb = true, repeat = true) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

// A glazed window with frame and glazing bars, its lit version and its roughness.
function sash(g, e, rgh, x, y, w, h, o) {
  const f = Math.max(2, w * 0.07);
  g.fillStyle = o.frame; g.fillRect(x, y, w, h);
  const gx = x + f, gy = y + f, gw = w - 2 * f, gh = h - 2 * f;
  const gr = g.createLinearGradient(0, gy, 0, gy + gh);
  gr.addColorStop(0, o.glassTop); gr.addColorStop(1, o.glassBot);
  g.fillStyle = gr; g.fillRect(gx, gy, gw, gh);
  rgh.fillStyle = '#1a1a1a'; rgh.fillRect(gx, gy, gw, gh);
  rgh.fillStyle = '#808080'; rgh.fillRect(x, y, w, f); rgh.fillRect(x, y + h - f, w, f);
  if (o.lit) {
    const lg = e.createLinearGradient(0, gy, 0, gy + gh);
    lg.addColorStop(0, o.lit); lg.addColorStop(1, o.litLow || o.lit);
    e.fillStyle = lg;
    e.fillRect(gx, gy + (o.curtain ? gh * 0.35 : 0), gw, gh * (o.curtain ? 0.65 : 1));
  }
  if (o.bars) {
    g.fillStyle = o.frame;
    const bw = Math.max(1, f * 0.4);
    g.fillRect(gx + gw / 2 - bw / 2, gy, bw, gh);
    g.fillRect(gx, gy + gh / 2 - bw, gw, bw * 2);
    for (const k of [1 / 4, 3 / 4]) g.fillRect(gx, gy + gh * k - bw / 2, gw, bw);
    e.fillStyle = '#000';
    e.fillRect(gx + gw / 2 - bw / 2, gy, bw, gh);
    e.fillRect(gx, gy + gh / 2 - bw, gw, bw * 2);
  }
}

const WARM = ['#ffd18a', '#ffc070', '#ffdca0', '#ffe2b8'], COOL = ['#d6e4ff', '#e8efff'];

// Traditional facade: 3 bays x 4 floors (12 m x 14.4 m) of brick, stone or stucco.
function traditional(kind, seed) {
  const [c, g] = cv(), [ce, e] = cv(), [cr, rg] = cv();
  const r = rng(seed);
  const px = S / 12, py = S / 14.4; // pixels per metre
  e.fillStyle = '#000'; e.fillRect(0, 0, S, S);
  rg.fillStyle = '#e6e6e6'; rg.fillRect(0, 0, S, S);

  if (kind === 'brickY' || kind === 'brickR') {
    const base = kind === 'brickY' ? [176, 146, 100] : [140, 72, 56];
    const mortar = kind === 'brickY' ? '#cbbf9f' : '#b5a493';
    g.fillStyle = mortar; g.fillRect(0, 0, S, S);
    const bh = 0.075 * py, bw = 0.225 * px;
    for (let row = 0, y = 0; y < S; row++, y += bh) {
      for (let x = -(row % 2) * bw / 2; x < S; x += bw) {
        const k = 0.82 + r() * 0.3, d = (r() - 0.5) * 18;
        g.fillStyle = `rgb(${base[0] * k + d | 0},${base[1] * k + d * 0.6 | 0},${base[2] * k | 0})`;
        g.fillRect(x + 0.6, y + 0.6, bw - 1.2, bh - 1.2);
      }
    }
    streaks(g, S, S, 14, 'rgba(40,30,25,A)', seed + 1);
  } else if (kind === 'stone') {
    g.fillStyle = '#ddd3bc'; g.fillRect(0, 0, S, S);
    grain(g, S, S, 14, seed);
    g.strokeStyle = 'rgba(120,108,88,0.28)'; g.lineWidth = 1;
    for (let y = 0, row = 0; y < S; y += 0.5 * py, row++) {
      g.beginPath(); g.moveTo(0, y); g.lineTo(S, y); g.stroke();
      for (let x = (row % 2) * 0.6 * px; x < S; x += 1.2 * px) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 0.5 * py); g.stroke(); }
    }
    streaks(g, S, S, 18, 'rgba(90,82,70,A)', seed + 2);
  } else {
    g.fillStyle = '#ece7dc'; g.fillRect(0, 0, S, S);
    grain(g, S, S, 8, seed);
    streaks(g, S, S, 8, 'rgba(110,104,96,A)', seed + 3);
  }

  const frame = kind === 'stone' ? '#efe9dc' : '#f3f1ec';
  const surround = kind === 'brickY' ? '#e6dcc6' : kind === 'brickR' ? '#ddd0b6' : kind === 'stone' ? '#e9e1cd' : '#f6f2ea';
  for (let fl = 0; fl < 4; fl++) {
    const y0 = S - (fl + 1) * 3.6 * py; // floor top (canvas y grows down)
    // string course along the floor line
    g.fillStyle = kind === 'stone' || kind === 'stucco' ? 'rgba(255,250,235,0.55)' : 'rgba(230,220,200,0.35)';
    g.fillRect(0, y0 + 3.6 * py - 0.28 * py, S, 0.22 * py);
    g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(0, y0 + 3.6 * py - 0.06 * py, S, 0.06 * py);
    for (let bay = 0; bay < 3; bay++) {
      const ww = (kind === 'stone' ? 1.35 : 1.25) * px, wh = (kind === 'stone' ? 2.3 : 2.1) * py;
      const x = bay * 4 * px + (4 * px - ww) / 2, y = y0 + 3.6 * py - 0.85 * py - wh;
      // surround, lintel and sill
      g.fillStyle = surround;
      g.fillRect(x - 0.14 * px, y - 0.3 * py, ww + 0.28 * px, 0.3 * py);
      g.fillRect(x - 0.1 * px, y + wh, ww + 0.2 * px, 0.14 * py);
      if (kind === 'stone' || kind === 'stucco') {
        g.fillRect(x - 0.14 * px, y - 0.1 * py, 0.14 * px, wh + 0.1 * py);
        g.fillRect(x + ww, y - 0.1 * py, 0.14 * px, wh + 0.1 * py);
        if (fl === 1) { // little cornice over first-floor windows
          g.fillStyle = 'rgba(255,250,240,0.9)'; g.fillRect(x - 0.3 * px, y - 0.55 * py, ww + 0.6 * px, 0.22 * py);
          g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(x - 0.3 * px, y - 0.33 * py, ww + 0.6 * px, 0.05 * py);
        }
      }
      const lit = r() < 0.3;
      sash(g, e, rg, x, y, ww, wh, {
        frame, glassTop: '#9fb3c4', glassBot: '#3b4754', bars: true,
        lit: lit ? WARM[(r() * WARM.length) | 0] : null, litLow: '#c98a46', curtain: lit && r() < 0.4,
      });
      if (kind === 'stucco' && fl === 1) { // iron balcony rail
        g.fillStyle = '#1c1c1c';
        g.fillRect(x - 0.2 * px, y + wh - 0.9 * py, ww + 0.4 * px, 0.06 * py);
        for (let k = 0; k <= 8; k++) g.fillRect(x - 0.2 * px + (ww + 0.4 * px) * k / 8, y + wh - 0.9 * py, 1.5, 0.9 * py);
      }
    }
  }
  return { map: tex(c), emissiveMap: tex(ce), roughnessMap: tex(cr, false), tileW: 12, tileH: 14.4 };
}

// Curtain-wall glass: 1.5 m panels, 3.6 m floors (6 m x 14.4 m).
function glass(seed) {
  const [c, g] = cv(), [ce, e] = cv(), [cr, rg] = cv();
  const r = rng(seed);
  const px = S / 6, py = S / 14.4;
  e.fillStyle = '#000'; e.fillRect(0, 0, S, S);
  rg.fillStyle = '#5a5a5a'; rg.fillRect(0, 0, S, S);
  g.fillStyle = '#3a4650'; g.fillRect(0, 0, S, S);
  for (let fl = 0; fl < 4; fl++) {
    const y0 = fl * 3.6 * py;
    g.fillStyle = '#2b343c'; g.fillRect(0, y0 + 2.8 * py, S, 0.8 * py); // spandrel
    const lit = r() < 0.35, cool = r() < 0.6;
    for (let k = 0; k < 4; k++) {
      const x = k * 1.5 * px;
      const v = 0.85 + r() * 0.3;
      const gr = g.createLinearGradient(0, y0, 0, y0 + 2.8 * py);
      gr.addColorStop(0, `rgb(${150 * v | 0},${172 * v | 0},${190 * v | 0})`);
      gr.addColorStop(1, `rgb(${70 * v | 0},${88 * v | 0},${104 * v | 0})`);
      g.fillStyle = gr; g.fillRect(x + 2, y0 + 2, 1.5 * px - 4, 2.8 * py - 4);
      rg.fillStyle = '#0a0a0a'; rg.fillRect(x + 2, y0 + 2, 1.5 * px - 4, 2.8 * py - 4);
      if (lit && r() < 0.85) {
        e.fillStyle = cool ? COOL[(r() * 2) | 0] : WARM[(r() * 4) | 0];
        e.globalAlpha = 0.55 + r() * 0.35;
        e.fillRect(x + 2, y0 + 2, 1.5 * px - 4, 2.8 * py - 4);
        e.globalAlpha = 1;
        e.fillStyle = '#fff'; e.fillRect(x + 4, y0 + 6, 1.5 * px - 8, 3); // ceiling lights
      }
    }
    g.fillStyle = '#9aa5ad';
    for (let k = 0; k <= 4; k++) g.fillRect(k * 1.5 * px - 1.5, y0, 3, 3.6 * py);
    g.fillRect(0, y0 + 2.8 * py - 1, S, 2);
  }
  return { map: tex(c), emissiveMap: tex(ce), roughnessMap: tex(cr, false), tileW: 6, tileH: 14.4 };
}

// Post-war concrete offices with ribbon windows (12 m x 14.4 m).
function concrete(seed) {
  const [c, g] = cv(), [ce, e] = cv(), [cr, rg] = cv();
  const r = rng(seed);
  const px = S / 12, py = S / 14.4;
  e.fillStyle = '#000'; e.fillRect(0, 0, S, S);
  rg.fillStyle = '#dcdcdc'; rg.fillRect(0, 0, S, S);
  g.fillStyle = '#a7a59e'; g.fillRect(0, 0, S, S);
  grain(g, S, S, 16, seed);
  streaks(g, S, S, 16, 'rgba(60,58,54,A)', seed + 5);
  for (let fl = 0; fl < 4; fl++) {
    const y = fl * 3.6 * py + 1.3 * py;
    const lit = r() < 0.3;
    for (let k = 0; k < 8; k++) {
      sash(g, e, rg, k * 1.5 * px + 2, y, 1.5 * px - 4, 2.0 * py, {
        frame: '#55585c', glassTop: '#8ea0ae', glassBot: '#384450', bars: false,
        lit: lit && r() < 0.8 ? COOL[(r() * 2) | 0] : null,
      });
    }
    g.fillStyle = 'rgba(0,0,0,0.15)'; g.fillRect(0, y + 2.0 * py, S, 0.12 * py);
  }
  return { map: tex(c), emissiveMap: tex(ce), roughnessMap: tex(cr, false), tileW: 12, tileH: 14.4 };
}

// Ground-floor shopfronts: 3 shops in 12 m, 4.2 m tall.
function shops(seed) {
  const W = 1024, H = 360;
  const [c, g] = cv(W, H), [ce, e] = cv(W, H), [cr, rg] = cv(W, H);
  const r = rng(seed);
  const px = W / 12, py = H / 4.2;
  const fascias = ['#1d3b2a', '#191919', '#22304d', '#5a1f24', '#3a2d1f', '#2e3a3a', '#6b4b16'];
  e.fillStyle = '#000'; e.fillRect(0, 0, W, H);
  rg.fillStyle = '#cfcfcf'; rg.fillRect(0, 0, W, H);
  g.fillStyle = '#d6ccb6'; g.fillRect(0, 0, W, H);
  for (let k = 0; k < 3; k++) {
    const x0 = k * 4 * px + 0.25 * px, w = 3.5 * px;
    const fc = fascias[(r() * fascias.length) | 0];
    // fascia sign with lettering-like marks
    g.fillStyle = fc; g.fillRect(x0, 0.25 * py, w, 0.65 * py);
    const letters = 5 + ((r() * 7) | 0), lw = (w * 0.6) / letters;
    const gold = r() < 0.5 ? '#e6cf8f' : '#f1ede2';
    for (let i = 0; i < letters; i++) {
      const lx = x0 + w * 0.2 + i * lw, lh = 0.3 * py * (0.75 + r() * 0.25);
      g.fillStyle = gold; g.fillRect(lx + 2, 0.42 * py, lw - 5, lh);
      e.fillStyle = 'rgba(255,230,180,0.55)'; e.fillRect(lx + 2, 0.42 * py, lw - 5, lh);
    }
    // shop window, lit from inside
    const gy = 1.05 * py, gh = 2.6 * py, door = r() < 0.5;
    const dx = door ? x0 : x0 + w - 0.95 * px;
    const wx = door ? x0 + 1.0 * px : x0, ww = w - 1.0 * px;
    const gr = g.createLinearGradient(0, gy, 0, gy + gh);
    gr.addColorStop(0, '#9fb0bf'); gr.addColorStop(1, '#46515c');
    g.fillStyle = gr; g.fillRect(wx, gy, ww, gh);
    rg.fillStyle = '#101010'; rg.fillRect(wx, gy, ww, gh);
    const warm = WARM[(r() * WARM.length) | 0];
    const lg = e.createLinearGradient(0, gy, 0, gy + gh);
    lg.addColorStop(0, warm); lg.addColorStop(1, '#a8682e');
    e.fillStyle = lg; e.fillRect(wx, gy, ww, gh);
    e.fillStyle = 'rgba(0,0,0,0.45)'; // shelves and things in the window
    for (let s = 0; s < 3; s++) e.fillRect(wx, gy + gh * (0.35 + s * 0.22), ww, 3);
    for (let s = 0; s < 6; s++) e.fillRect(wx + r() * ww * 0.9, gy + gh * (0.45 + r() * 0.4), 6 + r() * 20, 10 + r() * 30);
    g.fillStyle = fc; g.fillRect(x0, gy + gh, w, 0.45 * py); // stall riser
    g.fillRect(wx + ww / 3, gy, 3, gh); g.fillRect(wx + (2 * ww) / 3, gy, 3, gh);
    // door
    g.fillStyle = fc; g.fillRect(dx, gy - 0.1 * py, 0.95 * px, gh + 0.55 * py);
    g.fillStyle = '#3f4a54'; g.fillRect(dx + 0.15 * px, gy + 0.1 * py, 0.65 * px, gh * 0.55);
    e.fillStyle = warm; e.globalAlpha = 0.7; e.fillRect(dx + 0.15 * px, gy + 0.1 * py, 0.65 * px, gh * 0.55); e.globalAlpha = 1;
  }
  // pilasters between shops
  g.fillStyle = '#e2d9c4';
  for (let k = 0; k <= 3; k++) g.fillRect(k * 4 * px - 0.25 * px, 0, 0.5 * px, H);
  g.fillStyle = '#c8bea8'; g.fillRect(0, 0, W, 0.22 * py);
  return { map: tex(c), emissiveMap: tex(ce), roughnessMap: tex(cr, false), tileW: 12, tileH: 4.2 };
}

function slate(seed) {
  const [c, g] = cv(256, 256), r = rng(seed);
  g.fillStyle = '#cfd2d6'; g.fillRect(0, 0, 256, 256);
  for (let y = 0, row = 0; y < 256; y += 12, row++) {
    for (let x = -(row % 2) * 10; x < 256; x += 20) {
      const k = 200 + r() * 40 | 0;
      g.fillStyle = `rgb(${k},${k + 2},${k + 6})`; g.fillRect(x + 1, y + 1, 18, 10);
    }
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, y + 10, 256, 2);
  }
  return tex(c);
}

function gravel(seed) {
  const [c, g] = cv(256, 256);
  g.fillStyle = '#b6bcc1'; g.fillRect(0, 0, 256, 256);
  grain(g, 256, 256, 40, seed);
  const r = rng(seed + 9);
  for (let i = 0; i < 8; i++) { g.fillStyle = `rgba(0,0,0,${0.02 + r() * 0.04})`; g.fillRect(r() * 256, r() * 256, 16 + r() * 50, 16 + r() * 50); }
  return tex(c);
}

function asphalt(seed) {
  const [c, g] = cv(512, 512), r = rng(seed);
  g.fillStyle = '#45474b'; g.fillRect(0, 0, 512, 512);
  grain(g, 512, 512, 26, seed);
  for (let i = 0; i < 26; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '0,0,0' : '255,255,255'},${0.02 + r() * 0.04})`; g.beginPath(); g.ellipse(r() * 512, r() * 512, 20 + r() * 90, 10 + r() * 50, r() * 3, 0, Math.PI * 2); g.fill(); }
  return tex(c);
}

function paving(seed) {
  const [c, g] = cv(256, 256);
  g.fillStyle = '#b4b0a7'; g.fillRect(0, 0, 256, 256);
  grain(g, 256, 256, 18, seed);
  const r = rng(seed + 3);
  for (let y = 0; y < 256; y += 64) for (let x = 0; x < 256; x += 64) { const k = (r() - 0.5) * 16; g.fillStyle = `rgba(${128 + k},${126 + k},${120 + k},0.18)`; g.fillRect(x, y, 64, 64); }
  g.fillStyle = '#8a867e';
  for (let k = 0; k <= 256; k += 64) { g.fillRect(k - 1, 0, 2, 256); g.fillRect(0, k - 1, 256, 2); }
  return tex(c);
}

function waterNormals(seed) {
  // smooth noise height field turned into a normal map
  const N = 256, r = rng(seed), h = new Float32Array(N * N);
  for (let o = 0; o < 4; o++) {
    const f = 4 << o, a = 1 / (1 << o), grid = [];
    for (let i = 0; i < (f + 1) * (f + 1); i++) grid.push(r());
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const gx = (x / N) * f, gy = (y / N) * f, ix = gx | 0, iy = gy | 0, tx = gx - ix, ty = gy - iy;
      const at = (i, j) => grid[(j % f) * (f + 1) + (i % f)];
      const s = (t) => t * t * (3 - 2 * t);
      const v = at(ix, iy) * (1 - s(tx)) * (1 - s(ty)) + at(ix + 1, iy) * s(tx) * (1 - s(ty)) + at(ix, iy + 1) * (1 - s(tx)) * s(ty) + at(ix + 1, iy + 1) * s(tx) * s(ty);
      h[y * N + x] += v * a;
    }
  }
  const [c, g] = cv(N, N), img = g.createImageData(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = h[y * N + ((x + 1) % N)] - h[y * N + ((x + N - 1) % N)], dy = h[((y + 1) % N) * N + x] - h[((y + N - 1) % N) * N + x];
    const nx = -dx * 3, ny = -dy * 3, nz = 1, l = Math.hypot(nx, ny, nz), i = (y * N + x) * 4;
    img.data[i] = (nx / l * 0.5 + 0.5) * 255; img.data[i + 1] = (ny / l * 0.5 + 0.5) * 255; img.data[i + 2] = (nz / l * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return tex(c, false);
}

export function makeTextures() {
  return {
    facades: [traditional('brickY', 11), traditional('brickR', 12), traditional('stone', 13), traditional('stucco', 14), glass(15), concrete(16)],
    shops: shops(17), slate: slate(18), gravel: gravel(19), asphalt: asphalt(20), paving: paving(21), water: waterNormals(22),
  };
}
