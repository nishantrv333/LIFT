// Tiny synth sounds, no files to download.
export class Sound {
  constructor() { this.ctx = null; this.on = true; this.siren = null; }

  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); return; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
    } catch (e) { this.ctx = null; }
  }

  tone(freq, dur, type = 'sine', vol = 0.3, slideTo = null, delay = 0) {
    if (!this.on || !this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + dur + 0.05);
  }

  noise(dur, vol = 0.25, from = 3000, to = 400) {
    if (!this.on || !this.ctx) return;
    const ctx = this.ctx, n = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    const s = ctx.createBufferSource(); s.buffer = buf;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.2;
    const t = ctx.currentTime;
    f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.master);
    s.start(); s.stop(t + dur);
  }

  play(name) {
    switch (name) {
      case 'zip': this.noise(0.35, 0.3, 900, 3800); this.tone(320, 0.18, 'triangle', 0.12, 900); break;
      case 'zipEnd': this.tone(660, 0.08, 'square', 0.06); break;
      case 'jump': this.tone(300, 0.12, 'triangle', 0.08, 520); break;
      case 'land': this.noise(0.08, 0.12, 600, 200); break;
      case 'hardLand': this.noise(0.25, 0.35, 500, 80); break;
      case 'tick': this.tone(1400, 0.04, 'square', 0.05); break;
      case 'loot': [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.25, 'triangle', 0.18, null, i * 0.08)); break;
      case 'won': [392, 523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.35, 'triangle', 0.2, null, i * 0.1)); break;
      case 'lost': this.tone(330, 0.6, 'sawtooth', 0.14, 110); break;
      case 'drone': this.tone(880, 0.22, 'square', 0.05, 660); this.tone(660, 0.22, 'square', 0.05, 880, 0.22); break;
      case 'ui': this.tone(740, 0.06, 'triangle', 0.08); break;
    }
  }
}
