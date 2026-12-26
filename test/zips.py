import sys, time, json, subprocess, os
from playwright.sync_api import sync_playwright
os.chdir('/home/claude/lift/dist')
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8765'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(0.8)
JS = r'''
(() => {
  const L = __lift, c = L.city, P = L.player;
  let seed = 12345; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const res = { tried: 0, landed: 0, short: 0, stuck: 0, fails: [] };
  const B = c.bounds;
  for (let n = 0; n < 400 && res.tried < 40; n++) {
    const x = B.minX + 60 + r() * (B.maxX - B.minX - 120), z = B.minZ + 60 + r() * (B.maxZ - B.minZ - 120);
    const y = c.roofAt(x, z);
    if (c.solidAt(x, y + 1, z)) continue;
    P.spawn(x, y, z, 0); P.grounded = true;
    // look around for an anchor the way the game does
    let idx = -1;
    for (let a = 0; a < 16 && idx < 0; a++) {
      const yaw = a * Math.PI / 8 + r(), pitch = 0.1;
      const eye = { x: x + Math.sin(yaw) * 7, y: y + 1.7 + Math.sin(pitch) * 7, z: z + Math.cos(yaw) * 7 };
      const tx = x - eye.x, ty = y + 1.7 - eye.y, tz = z - eye.z, l = Math.hypot(tx, ty, tz);
      idx = c.findAnchor(eye, { x: tx / l, y: ty / l, z: tz / l }, P.pos);
    }
    if (idx < 0) continue;
    res.tried++;
    const A = c.anchors, ax = A[6 * idx], ay = A[6 * idx + 1], az = A[6 * idx + 2];
    P.startZip(ax, ay, az, -A[6*idx+4], -A[6*idx+5]);
    let stuck = false;
    for (let f = 0; f < 240; f++) {
      const ev = [];
      P.update(1 / 60, c, { x: 0, y: 0 }, 0, false, ev);
      if (!P.zip && f < 230 && !stuck) { if (Math.hypot(P.pos.x - ax, P.pos.z - az) > 3 && Math.abs(P.pos.y - ay) > 1) stuck = true; }
      P.zipCool = 0;
    }
    const onRoof = Math.abs(P.pos.y - ay) < 1.2;
    if (onRoof) res.landed++; else { res.short++; if (res.fails.length < 6) res.fails.push({ from: [x|0, y|0, z|0], anchor: [ax|0, ay|0, az|0], end: [P.pos.x|0, P.pos.y|0, P.pos.z|0] }); }
  }
  return res;
})()
'''
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        ctx = b.new_context(viewport={'width': 390, 'height': 844}); ctx.add_init_script("localStorage.setItem('lift:map', JSON.stringify('" + (sys.argv[1] if len(sys.argv) > 1 else 'square-mile') + "')); localStorage.setItem('lift:settings', JSON.stringify({saver:true}))"); pg = ctx.new_page()
        pg.goto('http://localhost:8765/index.html')
        pg.wait_for_function('window.__lift && window.__lift.state === "menu"', timeout=60000)
        print(json.dumps(pg.evaluate(JS)))
        b.close()
finally:
    srv.terminate()
