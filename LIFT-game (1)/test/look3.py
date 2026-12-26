import sys, time, json, subprocess, os
from playwright.sync_api import sync_playwright
os.chdir('/home/claude/lift/dist')
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8765'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(0.8)
SH = '/home/claude/lift/shots/'
mapid = sys.argv[1]
logs = []
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        ctx = b.new_context(viewport={'width': 1280, 'height': 720}, device_scale_factor=1)
        ctx.add_init_script(f"localStorage.setItem('lift:map', JSON.stringify('{mapid}')); localStorage.setItem('lift:seenHelp', 'true')")
        pg = ctx.new_page()
        pg.on('pageerror', lambda e: logs.append(f'PAGEERROR: {e}'))
        pg.goto('http://localhost:8765/index.html')
        pg.wait_for_function('window.__lift && window.__lift.state === "menu"', timeout=180000)
        time.sleep(2); pg.screenshot(path=SH + f'{mapid}_desk_menu.png')
        pg.click('#btnPlay'); time.sleep(1.5)
        # find the tallest building with a flat roof near the middle and stand on it, looking over the city
        spot = pg.evaluate("""(() => { const c=__lift.city; let best=null; for (const b of c.b) { if (b.roof!==0 || b.clutter!==undefined || Math.abs(b.cx)>250 || Math.abs(b.cz)>250 || b.maxY>30) continue; if (!best || b.maxY>best.maxY) best=b; } const s=c.roofSpot(best)||{x:best.cx,z:best.cz}; return [s.x, best.maxY, s.z]; })()""")
        for k, yaw in enumerate([0.6, 2.2, 3.8, 5.4][:int(sys.argv[2]) if len(sys.argv)>2 else 4]):
            pg.evaluate(f"(() => {{ __lift.player.zip=null; __lift.player.pos.set({spot[0]}, {spot[1]}+0.2, {spot[2]}); __lift.player.vel.set(0,0,0); __lift.setYaw({yaw}, 0.12); }})()")
            time.sleep(2.2); pg.screenshot(path=SH + f'{mapid}_desk{k}.png')
        b.close()
finally:
    srv.terminate()
print('\n'.join(logs) or 'no errors')
