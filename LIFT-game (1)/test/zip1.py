import sys, time, json, subprocess, os
from playwright.sync_api import sync_playwright
os.chdir('/home/claude/lift/dist')
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8765'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(0.8)
JS = r'''
((cases) => {
  const L = __lift, c = L.city, P = L.player, out = [];
  for (const [fx, fy, fz, ax, ay, az] of cases) {
    // find exact anchor near the given rounded coords
    let idx = -1, bd = 9;
    for (let i = 0; i < c.anchorCount; i++) { const d = Math.hypot(c.anchors[6*i]-ax, c.anchors[6*i+1]-ay, c.anchors[6*i+2]-az); if (d < bd) { bd = d; idx = i; } }
    const A = c.anchors, X = A[6*idx], Y = A[6*idx+1], Z = A[6*idx+2], b = c.b[A[6*idx+3]];
    P.spawn(fx + 0.5, fy, fz + 0.5, 0);
    P.startZip(X, Y, Z, -A[6*idx+4], -A[6*idx+5]);
    const tr = [];
    for (let f = 0; f < 200; f++) {
      const ev = []; P.update(1/60, c, {x:0,y:0}, 0, false, ev); P.zipCool = 0;
      if (f % 4 === 0 || (ev.length && ev[0] !== 'land')) tr.push([f, +P.pos.x.toFixed(1), +P.pos.y.toFixed(1), +P.pos.z.toFixed(1), P.zip ? 'zip' : '-', ev.join(',')]);
      if (!P.zip && f > 5 && P.grounded && tr.length > 3 && tr[tr.length-1][4] === '-') { tr.push(['end', P.pos.x.toFixed(1), P.pos.y.toFixed(1), P.pos.z.toFixed(1)]); break; }
    }
    out.push({ anchor: [X.toFixed(1), Y, Z.toFixed(1)], bld: { minY: b.minY, maxY: b.maxY, roof: b.roof, top: b.top, wallTop: b.wallTop, clutter: b.clutter, area: Math.round(b.area), w: Math.round(b.maxX-b.minX), d: Math.round(b.maxZ-b.minZ) }, trace: tr.slice(14, 60) });
  }
  return out;
})
'''
cases = [[-545,23,-535,-549,21,-611]]
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        ctx = b.new_context(viewport={'width': 390, 'height': 844}); ctx.add_init_script("localStorage.setItem('lift:map', JSON.stringify('westminster')); localStorage.setItem('lift:settings', JSON.stringify({saver:true}))"); pg = ctx.new_page()
        pg.goto('http://localhost:8765/index.html')
        pg.wait_for_function('window.__lift && window.__lift.state === "menu"', timeout=60000)
        for o in pg.evaluate(JS + '(' + json.dumps(cases) + ')'):
            print('ANCHOR', o['anchor'], 'BLD', o['bld'])
            for t in o['trace']: print('  ', t)
        b.close()
finally:
    srv.terminate()
