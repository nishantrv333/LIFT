import sys, time, json, subprocess, os
from playwright.sync_api import sync_playwright
os.chdir('/home/claude/lift/dist')
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8765'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(0.8)
SH = '/home/claude/lift/shots/'
logs = []
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
        pg = ctx.new_page()
        pg.on('console', lambda m: logs.append(f'{m.type}: {m.text}'))
        pg.on('pageerror', lambda e: logs.append(f'PAGEERROR: {e}'))
        t0 = time.time()
        pg.goto('http://localhost:8765/index.html')
        pg.wait_for_function('window.__lift && window.__lift.state === "menu"', timeout=60000)
        print('menu ready in %.1fs' % (time.time() - t0))
        time.sleep(1.5)
        pg.screenshot(path=SH + 'menu.png')
        job = pg.evaluate('(() => { const j = __lift.job; return {firm: j.firm, vault: [j.vault.x, j.vault.y, j.vault.z], exit: [j.exit.x, j.exit.y, j.exit.z], start:[j.start.x, j.start.z], dist: j.dist, high: j.exitHigh, anchors: __lift.city.anchorCount, buildings: __lift.city.b.length} })()')
        print('job', json.dumps(job))
        pg.tap('#btnPlay')
        time.sleep(1.5)
        pg.screenshot(path=SH + 'play_start.png')
        # walk forward with keyboard for 2 s
        pg.keyboard.down('w'); time.sleep(2.0); pg.keyboard.up('w')
        st = pg.evaluate('(() => { const p = __lift.player.pos; return [p.x, p.y, p.z, __lift.aim()] })()')
        print('after walk', st)
        # look up towards buildings and check for a grapple target
        pg.evaluate('__lift.setYaw(__lift.player.facing, -0.2)')
        time.sleep(0.6)
        print('aim index', pg.evaluate('__lift.aim()'))
        pg.screenshot(path=SH + 'play_aim.png')
        if pg.evaluate('__lift.aim()') >= 0:
            y0 = pg.evaluate('__lift.player.pos.y')
            pg.tap('#btnGrapple'); time.sleep(2.5)
            y1 = pg.evaluate('__lift.player.pos.y')
            print('grapple height %.1f -> %.1f' % (y0, y1))
            pg.screenshot(path=SH + 'play_after_zip.png')
        print('state', pg.evaluate('__lift.state'), 'alert', pg.evaluate('__lift.heist.alert'))
        b.close()
finally:
    srv.terminate()
print('\n'.join(l for l in logs if 'GPU stall' not in l)[:3000])
