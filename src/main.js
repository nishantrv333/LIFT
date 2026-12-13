import * as THREE from 'three';
import { City, buildCityMeshes, AS } from './city.js';
import { Player } from './player.js';
import { Input } from './input.js';
import { Heist, makeJob } from './heist.js';
import { Sound } from './audio.js';
import { todayKey, jobNumber, prettyDate, store, fmtTime, clamp } from './util.js';

const $ = (id) => document.getElementById(id);
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
document.body.classList.toggle('touch', isTouch);

const settings = Object.assign({ sound: true, quality: isTouch ? 'saver' : 'high' }, store.get('settings', {}));
const sound = new Sound();
sound.on = settings.sound;

// ---------- renderer & scene ----------
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas: $('c'), antialias: settings.quality === 'high', powerPreference: 'high-performance' });
} catch (e) {
  $('loadText').textContent = 'Your browser could not start 3D graphics (WebGL). Try another browser or turn on hardware acceleration.';
  throw e;
}
const applyQuality = () => renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, settings.quality === 'high' ? 2 : 1.25));
applyQuality();

const scene = new THREE.Scene();
const HORIZON = 0x1b2140;
scene.background = skyTexture();
scene.fog = new THREE.FogExp2(HORIZON, 0.0016);
const camera = new THREE.PerspectiveCamera(62, 1, 0.3, 1800);
scene.add(new THREE.HemisphereLight(0xa9b8e8, 0x2a3040, 2.6));
const moon = new THREE.DirectionalLight(0xc4d2ff, 1.3);
moon.position.set(-220, 420, 160);
scene.add(moon);

function skyTexture() {
  const c = document.createElement('canvas'); c.width = 4; c.height = 256;
  const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, '#05070f'); gr.addColorStop(0.55, '#121833'); gr.addColorStop(0.8, '#2a2f55'); gr.addColorStop(1, '#3b3557');
  g.fillStyle = gr; g.fillRect(0, 0, 4, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Face the most open street that still points roughly at the target.
function openHeading(x, z, tx, tz) {
  const want = Math.atan2(-(tx - x), -(tz - z));
  let best = want, bestScore = -1;
  for (let i = 0; i < 36; i++) {
    const h = (i / 36) * Math.PI * 2;
    const dx = -Math.sin(h), dz = -Math.cos(h);
    let clear = 0;
    for (let s = 1; s <= 80; s += 1) { if (city.solidAt(x + dx * s, 1, z + dz * s)) break; clear = s; }
    let da = h - want; da = Math.atan2(Math.sin(da), Math.cos(da));
    const score = Math.min(clear, 60) * (0.35 + 0.65 * (Math.cos(da) * 0.5 + 0.5));
    if (score > bestScore) { bestScore = score; best = h; }
  }
  return best;
}

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.fov = w < h ? 70 : 60;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

// ---------- ui handles ----------
const ui = {
  loading: $('loading'), loadText: $('loadText'), menu: $('menu'), help: $('help'), pause: $('pause'), result: $('result'),
  hud: $('hud'), obj: $('obj'), objSub: $('objSub'), timer: $('timer'), alertFill: $('alertFill'), alertVal: $('alertVal'),
  crack: $('crack'), crackFill: $('crackFill'), spotted: $('spotted'), toast: $('toast'), marker: $('marker'), markerDist: $('markerDist'),
  controls: $('controls'), grapple: $('btnGrapple'), jump: $('btnJump'), joy: $('joy'), knob: $('knob'),
};
const input = new Input($('layer'), { jump: ui.jump, grapple: ui.grapple, joy: ui.joy, knob: ui.knob });

let state = 'loading';
let city, player, heist, job, aimSprite;
let yaw = 0, pitch = 0.32, aimIdx = -1, aimTimer = 0, toastTimer = 0, lastTime = 0, menuT = 0;
const camTarget = new THREE.Vector3(), camWant = new THREE.Vector3(), fwd = new THREE.Vector3(), tmp = new THREE.Vector3();

function show(el, on) { el.hidden = !on; }
function screen(name) {
  for (const s of ['loading', 'menu', 'help', 'pause', 'result']) show(ui[s], s === name);
  const playing = name === null;
  show(ui.hud, playing || name === 'pause');
  show(ui.controls, playing);
}

function toast(msg, secs = 2.6) {
  ui.toast.textContent = msg;
  ui.toast.classList.add('on');
  toastTimer = secs;
}

// ---------- loading ----------
async function load() {
  const res = await fetch('city.json');
  if (!res.ok) throw new Error('city.json ' + res.status);
  const reader = res.body ? res.body.getReader() : null;
  let text;
  if (reader) {
    const chunks = []; let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value); got += value.length;
      ui.loadText.textContent = `Loading the Square Mile… ${Math.round(got / 1024)} KB`;
    }
    const all = new Uint8Array(got); let o = 0;
    for (const c of chunks) { all.set(c, o); o += c.length; }
    text = new TextDecoder().decode(all);
  } else text = await res.text();
  ui.loadText.textContent = 'Raising 1,100 buildings…';
  await new Promise((r) => setTimeout(r, 30));
  const data = JSON.parse(text);
  city = new City(data);
  scene.add(buildCityMeshes(city, renderer));
  player = new Player(scene);
  player.mesh.visible = player.shadow.visible = false;
  heist = new Heist(scene, city);

  const ringC = document.createElement('canvas'); ringC.width = ringC.height = 64;
  const g = ringC.getContext('2d');
  g.strokeStyle = '#fff'; g.lineWidth = 7; g.beginPath(); g.arc(32, 32, 24, 0, Math.PI * 2); g.stroke();
  g.fillStyle = '#fff'; g.beginPath(); g.arc(32, 32, 6, 0, Math.PI * 2); g.fill();
  const tex = new THREE.CanvasTexture(ringC); tex.colorSpace = THREE.SRGBColorSpace;
  aimSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: 0x7de0d3, transparent: true, depthTest: false, depthWrite: false }));
  aimSprite.renderOrder = 10;
  aimSprite.visible = false;
  scene.add(aimSprite);

  newDay();
  toMenu();
}

function newDay() {
  const key = todayKey();
  job = makeJob(city, key);
  heist.start(job);
  const n = jobNumber(key);
  $('jobTitle').textContent = `Job #${n} · ${prettyDate(key)}`;
  $('jobFirm').textContent = job.firm;
  $('jobLoot').textContent = `Lift ${job.loot} from the rooftop vault, ${Math.round(job.target.maxY)} m up.`;
  $('jobOut').textContent = job.exitHigh
    ? `Get out by the helicopter on a tower roof ${Math.round(job.out.maxY)} m up, ${job.dist} m away.`
    : `Get out by the rooftop pickup ${Math.round(job.out.maxY)} m up, ${job.dist} m away.`;
  const best = store.get('best:' + key, null);
  $('jobBest').textContent = best ? `Your best today: ${'★'.repeat(best.stars)}${'☆'.repeat(3 - best.stars)} in ${fmtTime(best.time)}` : 'Not tried yet today.';
}

// ---------- flow ----------
function toMenu() {
  state = 'menu';
  input.enabled = false;
  player.mesh.visible = player.shadow.visible = false;
  aimSprite.visible = false;
  heist.start(job);
  screen('menu');
}

function startRun() {
  sound.unlock();
  if (todayKey() !== job.dayKey) newDay();
  heist.start(job);
  const face = openHeading(job.start.x, job.start.z, job.vault.x, job.vault.z);
  player.spawn(job.start.x, 0, job.start.z, face);
  player.mesh.visible = player.shadow.visible = true;
  yaw = face; pitch = 0.38;
  input.reset();
  input.enabled = true;
  state = 'play';
  screen(null);
  camera.position.set(job.start.x + Math.sin(yaw) * 8, 4, job.start.z + Math.cos(yaw) * 8);
  const seen = store.get('seenHelp', false);
  toast(seen ? `Crack the vault at ${job.firm}.` : (isTouch ? 'Left thumb moves. Drag right to look. Tap GRAPPLE when a ledge lights up.' : 'WASD to move, drag to look, Space to jump, E to grapple.'), 4.5);
  store.set('seenHelp', true);
}

function endRun() {
  state = 'result';
  input.enabled = false;
  aimSprite.visible = false;
  const won = heist.phase === 'won';
  const stars = heist.stars();
  sound.play(won ? 'won' : 'lost');
  const key = job.dayKey;
  if (won) {
    const best = store.get('best:' + key, null);
    if (!best || stars > best.stars || (stars === best.stars && heist.time < best.time)) store.set('best:' + key, { stars, time: heist.time });
    const days = store.get('days', []);
    if (!days.includes(key)) { days.push(key); store.set('days', days.slice(-60)); }
  }
  $('resTitle').textContent = won ? 'Lifted.' : heist.reason === 'caught' ? 'Busted.' : 'Lockdown.';
  $('resSub').textContent = won
    ? `You got ${job.loot} out of ${job.firm}.`
    : heist.reason === 'caught' ? 'A police drone caught up with you.' : 'The alert hit 100% and the City locked down.';
  $('resStars').textContent = won ? '★'.repeat(stars) + '☆'.repeat(3 - stars) : '';
  $('resTime').textContent = fmtTime(heist.time);
  $('resPar').textContent = fmtTime(heist.par());
  $('resAlert').textContent = Math.round(heist.peak) + '%';
  $('resGrapples').textContent = heist.grapples;
  $('resHint').textContent = won
    ? (stars === 3 ? 'A clean lift. Same job again tomorrow? No, a new one.' : stars === 2 ? (heist.time > heist.par() ? 'Beat the par time for the third star.' : 'Keep the alert under 50% for the third star.') : 'Beat par and keep the alert under 50% for more stars.')
    : 'Stay on the rooftops after the grab. Streets and grapples raise the alert.';
  $('btnShare').dataset.text = shareText(won, stars);
  screen('result');
  newDay();
}

function shareText(won, stars) {
  const n = jobNumber(job.dayKey);
  const line = won ? `${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}  ${fmtTime(heist.time)}  alert ${Math.round(heist.peak)}%` : `${heist.reason === 'caught' ? 'Busted' : 'Lockdown'} after ${fmtTime(heist.time)}`;
  const url = window.top === window && /^https?:/.test(location.protocol) ? '\n' + location.href.split('#')[0] : '';
  return `LIFT #${n} · Square Mile\n${line}${url}`;
}

// ---------- buttons ----------
const click = (id, fn) => $(id).addEventListener('click', () => { sound.unlock(); sound.play('ui'); fn(); });
click('btnPlay', startRun);
click('btnHelp', () => screen('help'));
click('btnHelpBack', () => screen(state === 'pause' ? 'pause' : 'menu'));
click('btnPause', pauseGame);
click('btnResume', resumeGame);
click('btnRestart', startRun);
click('btnQuit', toMenu);
click('btnAgain', startRun);
click('btnMenu', toMenu);
$('btnShare').addEventListener('click', async (e) => {
  const text = e.currentTarget.dataset.text || '';
  try {
    if (navigator.share && window.top === window) { await navigator.share({ text }); return; }
  } catch (_) { /* fall through to copy */ }
  try { await navigator.clipboard.writeText(text); $('btnShare').textContent = 'Copied'; }
  catch (_) { $('btnShare').textContent = 'Copy failed'; }
  setTimeout(() => ($('btnShare').textContent = 'Share result'), 1800);
});
for (const id of ['optSound', 'optSound2']) {
  const el = $(id);
  el.checked = settings.sound;
  el.addEventListener('change', () => {
    settings.sound = sound.on = el.checked;
    for (const o of ['optSound', 'optSound2']) $(o).checked = el.checked;
    store.set('settings', settings);
  });
}
for (const id of ['optSaver', 'optSaver2']) {
  const el = $(id);
  el.checked = settings.quality === 'saver';
  el.addEventListener('change', () => {
    settings.quality = el.checked ? 'saver' : 'high';
    for (const o of ['optSaver', 'optSaver2']) $(o).checked = el.checked;
    store.set('settings', settings);
    applyQuality(); resize();
  });
}

function pauseGame() {
  if (state !== 'play') return;
  state = 'pause';
  input.enabled = false;
  input.reset();
  screen('pause');
}
function resumeGame() {
  state = 'play';
  input.enabled = true;
  screen(null);
}
document.addEventListener('visibilitychange', () => { if (document.hidden) pauseGame(); });
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' || e.key.toLowerCase() === 'p') { if (state === 'play') pauseGame(); else if (state === 'pause') resumeGame(); }
});

// ---------- per frame ----------
function updatePlay(dt, t) {
  const look = input.takeLook();
  const sens = isTouch ? 0.0062 : 0.0042;
  yaw -= look.dx * sens;
  pitch = clamp(pitch + look.dy * sens, -0.25, 1.15);

  const mv = input.move();
  if (performance.now() - input.lastLook > 1400 && !player.zip && mv.y > 0.4 && player.grounded) {
    let d = player.facing - yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    yaw += d * Math.min(1, dt * 1.1);
  }

  const events = [];
  if (input.takeGrapple()) {
    if (aimIdx >= 0) {
      const A = city.anchors;
      if (player.startZip(A[AS * aimIdx], A[AS * aimIdx + 1], A[AS * aimIdx + 2], -A[AS * aimIdx + 4], -A[AS * aimIdx + 5])) { events.push('zip'); heist.noise('grapple'); }
    } else toast('No ledge in sight. Look up at a roof edge.', 1.6);
  }
  player.update(dt, city, mv, yaw, input.takeJump(), events);
  heist.update(dt, player, t, events);

  for (const e of events) {
    sound.play(e);
    if (e === 'hardLand') heist.noise('hardLand');
    if (e === 'zipFail') toast('Something is in the way. Try another ledge.', 1.6);
    if (e === 'loot') toast(`Got it. Now get to the ${job.exitHigh ? 'helicopter' : 'pickup'}: follow the gold light.`, 3.5);
  }
  if (heist.drones.length && !updatePlay.droneWarned) { updatePlay.droneWarned = true; toast('Police drones are up. Keep moving.'); sound.play('drone'); }
  if (!heist.drones.length) updatePlay.droneWarned = false;
  if (heist.phase === 'won' || heist.phase === 'lost') { endRun(); return; }

  updateCamera(dt);

  aimTimer -= dt;
  if (aimTimer <= 0) {
    aimTimer = 0.08;
    camera.getWorldDirection(fwd);
    aimIdx = player.zip ? -1 : city.findAnchor(camera.position, fwd, player.pos);
  }
  if (aimIdx >= 0) {
    const A = city.anchors;
    aimSprite.position.set(A[AS * aimIdx], A[AS * aimIdx + 1] + 0.4, A[AS * aimIdx + 2]);
    const d = camera.position.distanceTo(aimSprite.position);
    aimSprite.scale.setScalar(Math.max(1.4, d * 0.045) * (1 + Math.sin(t * 8) * 0.08));
    aimSprite.visible = true;
  } else aimSprite.visible = false;
  ui.grapple.classList.toggle('ready', aimIdx >= 0);

  updateHud(dt);
}

function updateCamera(dt) {
  camTarget.set(player.pos.x, player.pos.y + 1.7, player.pos.z);
  let dist = player.zip ? 9.5 : 7.4;
  const cx = Math.sin(yaw) * Math.cos(pitch), cy = Math.sin(pitch), cz = Math.cos(yaw) * Math.cos(pitch);
  for (let s = 0.8; s <= dist; s += 0.7) {
    const x = camTarget.x + cx * s, y = camTarget.y + cy * s, z = camTarget.z + cz * s;
    if (y < 0.4 || city.solidAt(x, y, z)) { dist = Math.max(1.1, s - 0.6); break; }
  }
  camWant.set(camTarget.x + cx * dist, Math.max(0.5, camTarget.y + cy * dist), camTarget.z + cz * dist);
  const k = 1 - Math.exp(-dt * 16);
  camera.position.lerp(camWant, k);
  camera.lookAt(camTarget);
}

let hudCache = {};
function setText(el, v) { if (hudCache[el.id] !== v) { hudCache[el.id] = v; el.textContent = v; } }

function updateHud(dt) {
  const h = heist, p = player.pos, o = h.objective();
  setText(ui.obj, h.phase === 'in' ? `Vault · ${job.firm}` : `Get out · ${job.exitHigh ? 'helicopter' : 'pickup'}`);
  const hd = Math.round(Math.hypot(o.x - p.x, o.z - p.z));
  const up = Math.round(o.y - p.y);
  setText(ui.objSub, `${hd} m away${up > 2 ? ` · ${up} m up` : up < -2 ? ` · ${-up} m down` : ''}`);
  setText(ui.timer, fmtTime(h.time));
  const a = Math.round(h.alert);
  ui.alertFill.style.width = a + '%';
  ui.alertFill.style.background = a >= 75 ? '#ff4d5e' : a >= 40 ? '#ffb84d' : '#7de0d3';
  setText(ui.alertVal, a + '%');
  const cracking = h.phase === 'in' && h.crack > 0 && Math.hypot(p.x - job.vault.x, p.z - job.vault.z) < 3.6;
  ui.crack.hidden = !cracking;
  if (cracking) ui.crackFill.style.background = `conic-gradient(#7de0d3 ${h.crack * 360}deg, rgba(255,255,255,0.12) 0)`;
  ui.spotted.hidden = h.spotted < 0.5;

  tmp.set(o.x, o.y + 2, o.z).project(camera);
  const W = window.innerWidth, H = window.innerHeight;
  let sx = (tmp.x * 0.5 + 0.5) * W, sy = (-tmp.y * 0.5 + 0.5) * H;
  if (tmp.z > 1) { sx = W - sx; sy = H - 40; }
  const m = 42;
  sx = clamp(sx, m, W - m); sy = clamp(sy, 110, H - 150);
  ui.marker.style.transform = `translate(${sx}px, ${sy}px)`;
  ui.marker.classList.toggle('gold', h.phase === 'out');
  ui.marker.style.opacity = hd < 8 ? '0' : '1';
  const beamOn = h.phase === 'in' ? h.vaultBeam : h.exitBeam;
  beamOn.material.opacity = 0.32 * clamp((hd - 18) / 40, 0, 1);
  setText(ui.markerDist, hd + ' m');

  if (toastTimer > 0) { toastTimer -= dt; if (toastTimer <= 0) ui.toast.classList.remove('on'); }
}

function updateMenu(dt) {
  menuT += dt;
  const a = menuT * 0.05 + 0.6;
  const v = job.vault;
  camera.position.set(v.x + Math.cos(a) * 200, 165, v.z + Math.sin(a) * 200);
  camera.lookAt(v.x, -30, v.z);
  heist.vaultBeam.material.opacity = 0.32;
  heist.vaultRing.scale.setScalar(1 + Math.sin(menuT * 4) * 0.08);
}

function frame(ms) {
  const t = ms / 1000;
  const dt = Math.min(0.05, Math.max(0, t - lastTime));
  lastTime = t;
  if (state === 'play') updatePlay(dt, t);
  else if (state === 'menu' || state === 'loading') { if (city) updateMenu(dt); }
  if (state !== 'loading' || city) renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

load().catch((e) => {
  console.error(e);
  ui.loadText.textContent = 'Could not load the city. Check your connection and reload.';
});
requestAnimationFrame(frame);

// test hook for automated checks
window.__lift = { get state() { return state; }, get player() { return player; }, get heist() { return heist; }, get city() { return city; }, get job() { return job; }, start: () => startRun(), aim: () => aimIdx, setYaw: (y, p) => { yaw = y; if (p !== undefined) pitch = p; } };
