import sys, time, json, subprocess, os
from playwright.sync_api import sync_playwright
os.chdir('/home/claude/lift/dist')
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8765'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(0.8)
SH = '/home/claude/lift/shots/'
mapid = sys.argv[1] if len(sys.argv) > 1 else 'westminster'
logs = []
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=1, is_mobile=True, has_touch=True)
        ctx.add_init_script(f"localStorage.setItem('lift:map', JSON.stringify('{mapid}'))")
        pg = ctx.new_page()
        pg.on('console', lambda m: logs.append(f'{m.type}: {m.text}') if m.type in ('error', 'warning') else None)
        pg.on('pageerror', lambda e: logs.append(f'PAGEERROR: {e}'))
        t0 = time.time()
        pg.goto('http://localhost:8765/index.html')
        pg.wait_for_function('window.__lift && window.__lift.state === "menu"', timeout=180000)
        print('menu in %.1fs' % (time.time() - t0), 'map', pg.evaluate('__lift.map.id'), 'buildings', pg.evaluate('__lift.city.b.length'), 'model', pg.evaluate('!!__lift.player.model'))
        time.sleep(2); pg.screenshot(path=SH + f'{mapid}_menu.png')
        pg.tap('#btnPlay'); time.sleep(2.5); pg.screenshot(path=SH + f'{mapid}_start.png')
        pg.keyboard.down('w'); time.sleep(2.0); pg.screenshot(path=SH + f'{mapid}_run.png'); pg.keyboard.up('w')
        # a rooftop view: put the runner on the vault roof looking across the city
        pg.evaluate("(() => { const v=__lift.job.vault; __lift.player.zip=null; __lift.player.pos.set(v.x+6, v.y+0.2, v.z+6); __lift.player.vel.set(0,0,0); __lift.setYaw(2.3, 0.18); })()")
        time.sleep(2.5); pg.screenshot(path=SH + f'{mapid}_roof.png')
        fps = pg.evaluate('''new Promise(r => { let n=0; const t0=performance.now(); function f(){ n++; if (performance.now()-t0 < 3000) requestAnimationFrame(f); else r(n/3); } requestAnimationFrame(f); })''')
        print('fps (software renderer)', fps)
        b.close()
finally:
    srv.terminate()
print('\n'.join(l for l in logs if 'GPU stall' not in l and 'fonts.g' not in l)[:3000] or 'no errors')
