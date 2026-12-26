// Corner map: the real streets from above, turned so the way you face is always up.
// Shows the vault (teal) or the pickup (gold), drones (red) and north. Tap it to make it bigger.

const COL = { street: '#262a31', water: '#35627e', green: '#3f5a36', low: [104, 110, 120], high: [205, 208, 214], landmark: '#a88f6a' };

export class Minimap {
  constructor(el) {
    this.el = el;
    this.cv = el.querySelector('canvas');
    this.ctx = this.cv.getContext('2d');
    this.big = false;
    this.last = -1;
    this.size = 0;
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      this.big = !this.big;
      el.classList.toggle('big', this.big);
      this.size = 0; // re-measure
    });
  }

  // Draw the whole map once, at up to 1.5 pixels a metre.
  setCity(city) {
    this.city = city;
    const B = city.bounds, W = B.maxX - B.minX, D = B.maxZ - B.minZ;
    const s = (this.s = Math.min(1.5, 2400 / Math.max(W, D)));
    const c = (this.base = document.createElement('canvas'));
    c.width = Math.ceil(W * s); c.height = Math.ceil(D * s);
    const g = c.getContext('2d');
    g.fillStyle = COL.street; g.fillRect(0, 0, c.width, c.height);
    g.setTransform(s, 0, 0, s, -B.minX * s, -B.minZ * s);
    const poly = (b) => { g.beginPath(); for (let i = 0; i < b.n; i++) { const x = b.p[2 * i], z = b.p[2 * i + 1]; i ? g.lineTo(x, z) : g.moveTo(x, z); } g.closePath(); };
    g.fillStyle = COL.green; for (const a of city.green) { poly(a); g.fill(); }
    g.fillStyle = COL.water; for (const a of city.water) { poly(a); g.fill(); }
    const blds = city.b.filter((b) => b.clutter === undefined).sort((a, b) => a.maxY - b.maxY);
    g.lineWidth = 0.6 / s; g.strokeStyle = 'rgba(10,12,16,0.55)';
    for (const b of blds) {
      if (city.noTarget.has(b.id)) g.fillStyle = COL.landmark;
      else {
        const t = Math.min(1, b.top / 90), L = COL.low, H = COL.high;
        g.fillStyle = `rgb(${(L[0] + (H[0] - L[0]) * t) | 0},${(L[1] + (H[1] - L[1]) * t) | 0},${(L[2] + (H[2] - L[2]) * t) | 0})`;
      }
      poly(b); g.fill(); g.stroke();
    }
  }

  draw(t, p, yaw, heist) {
    if (!this.base || this.el.offsetParent === null) return;
    if (t - this.last < 1 / 30) return; // 30 times a second is plenty
    this.last = t;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const css = this.el.clientWidth;
    if (css !== this.size) { this.size = css; this.cv.width = this.cv.height = Math.round(css * dpr); }
    const g = this.ctx, R = css / 2;
    const range = this.big ? 260 : 120; // metres from the centre to the edge
    const k = R / range;
    const cos = Math.cos(yaw), sin = Math.sin(yaw);
    const toMap = (x, z) => { const dx = x - p.x, dz = z - p.z; return [(dx * cos - dz * sin) * k, (dx * sin + dz * cos) * k]; };

    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, css, css);
    g.save();
    g.beginPath(); g.arc(R, R, R, 0, Math.PI * 2); g.clip();
    g.fillStyle = COL.street; g.fillRect(0, 0, css, css);

    // the streets, turned with the camera
    g.save();
    g.translate(R, R); g.rotate(yaw); g.scale(k, k); g.translate(-p.x, -p.z);
    const B = this.city.bounds;
    g.drawImage(this.base, B.minX, B.minZ, this.base.width / this.s, this.base.height / this.s);
    // the building you're heading for
    const job = heist.job, out = heist.phase === 'out';
    const tb = out ? job.out : job.target, col = out ? '#ffb84d' : '#7de0d3';
    if (tb) {
      g.beginPath(); for (let i = 0; i < tb.n; i++) { const x = tb.p[2 * i], z = tb.p[2 * i + 1]; i ? g.lineTo(x, z) : g.moveTo(x, z); } g.closePath();
      g.fillStyle = out ? 'rgba(255,184,77,0.45)' : 'rgba(125,224,211,0.45)'; g.fill();
      g.lineWidth = 2 / k; g.strokeStyle = col; g.stroke();
    }
    g.restore();

    // range rings
    g.strokeStyle = 'rgba(255,255,255,0.08)'; g.lineWidth = 1;
    g.beginPath(); g.arc(R, R, R * 0.5, 0, Math.PI * 2); g.stroke();

    // drones nearby
    for (const d of heist.drones) {
      const m = d.mesh.position, [x, y] = toMap(m.x, m.z);
      if (Math.hypot(x, y) > R - 4) continue;
      g.fillStyle = '#ff4d5e'; g.beginPath(); g.arc(R + x, R + y, 3.5, 0, Math.PI * 2); g.fill();
      g.strokeStyle = 'rgba(255,77,94,0.35)'; g.lineWidth = 2; g.beginPath(); g.arc(R + x, R + y, 7, 0, Math.PI * 2); g.stroke();
    }

    // where to go: a diamond, pinned to the rim when it's further than the map shows
    const o = heist.objective();
    let [ox, oy] = toMap(o.x, o.z);
    const od = Math.hypot(ox, oy), rim = R - 22; // inside the ring of N
    if (od > rim) { ox *= rim / od; oy *= rim / od; }
    g.save(); g.translate(R + ox, R + oy); g.rotate(Math.PI / 4);
    g.fillStyle = col; g.strokeStyle = '#0b0d14'; g.lineWidth = 2;
    g.fillRect(-5, -5, 10, 10); g.strokeRect(-5, -5, 10, 10);
    g.restore();
    g.restore(); // clip

    // you: an arrow pointing the way the camera faces
    g.save(); g.translate(R, R);
    g.fillStyle = '#ffffff'; g.strokeStyle = '#0b0d14'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, -8); g.lineTo(6, 6); g.lineTo(0, 3); g.lineTo(-6, 6); g.closePath(); g.stroke(); g.fill();
    g.restore();

    // north
    const [nx, ny] = [Math.sin(yaw) * (R - 9), -Math.cos(yaw) * (R - 9)];
    g.fillStyle = 'rgba(11,13,20,0.85)'; g.beginPath(); g.arc(R + nx, R + ny, 7.5, 0, Math.PI * 2); g.fill();
    g.font = '700 10px Inter, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#ffffff'; g.fillText('N', R + nx, R + ny + 0.5);
  }
}
