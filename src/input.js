// Touch (thumb stick + look drag + buttons), mouse and keyboard.

export class Input {
  constructor(layer, els) {
    this.els = els;
    this.joy = null;       // { id, x0, y0, x, y }
    this.lookId = null;
    this.lookLast = null;
    this.lookDX = 0;
    this.lookDY = 0;
    this.keys = new Set();
    this.jumpQueued = false;
    this.grappleQueued = false;
    this.lastLook = 0;
    this.enabled = false;

    layer.addEventListener('pointerdown', (e) => this.down(e));
    layer.addEventListener('pointermove', (e) => this.moveP(e));
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) layer.addEventListener(t, (e) => this.up(e));
    layer.addEventListener('contextmenu', (e) => e.preventDefault());

    const press = (el, fn) => {
      el.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); if (this.enabled) fn(); el.classList.add('down'); });
      for (const t of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(t, () => el.classList.remove('down'));
    };
    press(els.jump, () => (this.jumpQueued = true));
    press(els.grapple, () => (this.grappleQueued = true));

    window.addEventListener('keydown', (e) => {
      if (!this.enabled) return;
      const k = e.key.toLowerCase();
      if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(k);
      if (k === ' ') this.jumpQueued = true;
      if (k === 'e' || k === 'shift' || k === 'q') this.grappleQueued = true;
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => { this.keys.clear(); this.joy = null; this.lookId = null; this.hideJoy(); });
  }

  down(e) {
    if (!this.enabled) return;
    const W = window.innerWidth;
    if (e.pointerType === 'mouse') {
      if (e.button === 2) { this.grappleQueued = true; return; }
      this.lookId = e.pointerId;
      this.lookLast = { x: e.clientX, y: e.clientY };
    } else if (!this.joy && e.clientX < W * 0.45) {
      this.joy = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: 0, y: 0 };
      this.showJoy(e.clientX, e.clientY);
    } else if (this.lookId === null) {
      this.lookId = e.pointerId;
      this.lookLast = { x: e.clientX, y: e.clientY };
    } else return;
    try { e.target.setPointerCapture(e.pointerId); } catch (_) { /* fine */ }
  }

  moveP(e) {
    if (this.joy && e.pointerId === this.joy.id) {
      const R = 56;
      let dx = e.clientX - this.joy.x0, dy = e.clientY - this.joy.y0;
      const d = Math.hypot(dx, dy);
      if (d > R) { dx *= R / d; dy *= R / d; }
      this.joy.x = dx / R; this.joy.y = -dy / R;
      this.els.knob.style.transform = `translate(${dx}px, ${dy}px)`;
    } else if (e.pointerId === this.lookId && this.lookLast) {
      this.lookDX += e.clientX - this.lookLast.x;
      this.lookDY += e.clientY - this.lookLast.y;
      this.lookLast = { x: e.clientX, y: e.clientY };
      this.lastLook = performance.now();
    }
  }

  up(e) {
    if (this.joy && e.pointerId === this.joy.id) { this.joy = null; this.hideJoy(); }
    if (e.pointerId === this.lookId) { this.lookId = null; this.lookLast = null; }
  }

  showJoy(x, y) {
    const s = this.els.joy.style;
    s.left = x + 'px'; s.top = y + 'px'; s.opacity = '1';
    this.els.knob.style.transform = 'translate(0,0)';
  }
  hideJoy() { this.els.joy.style.opacity = '0'; }

  move() {
    let x = 0, y = 0;
    const k = this.keys;
    if (k.has('w') || k.has('arrowup')) y += 1;
    if (k.has('s') || k.has('arrowdown')) y -= 1;
    if (k.has('a') || k.has('arrowleft')) x -= 1;
    if (k.has('d') || k.has('arrowright')) x += 1;
    if (this.joy) { x += this.joy.x; y += this.joy.y; }
    const l = Math.hypot(x, y);
    if (l > 1) { x /= l; y /= l; }
    if (l < 0.12) { x = 0; y = 0; }
    return { x, y };
  }

  takeLook() {
    const o = { dx: this.lookDX, dy: this.lookDY };
    this.lookDX = this.lookDY = 0;
    return o;
  }
  takeJump() { const v = this.jumpQueued; this.jumpQueued = false; return v; }
  takeGrapple() { const v = this.grappleQueued; this.grappleQueued = false; return v; }
  reset() {
    this.joy = null; this.lookId = null; this.lookDX = this.lookDY = 0;
    this.jumpQueued = this.grappleQueued = false; this.keys.clear(); this.hideJoy();
  }
}
