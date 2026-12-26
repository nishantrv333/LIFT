import sys, time, json, subprocess, os
from playwright.sync_api import sync_playwright
os.chdir('/home/claude/lift/dist')
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8765'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(0.8)
SH='/home/claude/lift/shots/'
logs=[]
def ev(pg, js): return pg.evaluate(js)
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
        pg = ctx.new_page()
        pg.on('console', lambda m: logs.append(f'{m.type}: {m.text}') if m.type in ('error','warning') else None)
        pg.on('pageerror', lambda e: logs.append(f'PAGEERROR: {e}'))
        pg.add_init_script("localStorage.setItem('lift:settings', JSON.stringify({saver:true}))"); pg.goto('http://localhost:8765/index.html')
        pg.wait_for_function('window.__lift && window.__lift.state === "menu"', timeout=60000)
        time.sleep(2); pg.screenshot(path=SH+'menu.png')
        pg.tap('#btnPlay'); time.sleep(1.2); pg.screenshot(path=SH+'play_start.png')
        p0 = ev(pg,'[__lift.player.pos.x, __lift.player.pos.z]')
        pg.keyboard.down('w'); time.sleep(2.5); pg.keyboard.up('w')
        p1 = ev(pg,'[__lift.player.pos.x, __lift.player.pos.z]')
        print('walked %.1f m' % (((p1[0]-p0[0])**2+(p1[1]-p0[1])**2)**0.5))
        pg.screenshot(path=SH+'play_walk.png')
        # find a heading with a grapple target, then zip
        hit = ev(pg,'''(() => { for (let a=0;a<24;a++){ __lift.setYaw(a*Math.PI/12, 0.15); } return true })()''')
        got=-1
        for a in range(24):
            ev(pg, f'__lift.setYaw({a}*Math.PI/12, 0.12)'); time.sleep(0.25)
            got = ev(pg,'__lift.aim()')
            if got >= 0: break
        print('aim found at step', a, 'index', got)
        pg.screenshot(path=SH+'play_aim.png')
        y0 = ev(pg,'__lift.player.pos.y')
        pg.tap('#btnGrapple'); time.sleep(0.5); pg.screenshot(path=SH+'play_zip.png'); time.sleep(2.0)
        y1 = ev(pg,'__lift.player.pos.y')
        print('zip: height %.1f -> %.1f, grounded %s' % (y0, y1, ev(pg,'__lift.player.grounded')))
        pg.screenshot(path=SH+'play_roof.png')
        # teleport onto the vault and crack it
        ev(pg,'(() => { const v=__lift.job.vault; __lift.player.zip=null; __lift.player.pos.set(v.x, v.y+0.5, v.z); __lift.player.vel.set(0,0,0); __lift.setYaw(0.8, 0.55); })()')
        time.sleep(2.5); pg.screenshot(path=SH+'play_crack.png')
        pg.wait_for_function('__lift.heist.phase !== "in"', timeout=120000)
        print('phase after cracking:', ev(pg,'__lift.heist.phase'), 'crack', round(ev(pg,'__lift.heist.crack'),2), 'alert', round(ev(pg,'__lift.heist.alert'),1))
        # raise alert to see drones
        ev(pg,'__lift.heist.alert = 62'); time.sleep(2.0)
        print('drones', ev(pg,'__lift.heist.drones.length'))
        pg.screenshot(path=SH+'play_drones.png')
        ev(pg,'__lift.heist.alert = 20')
        # teleport to exit and win
        ev(pg,'(() => { const v=__lift.job.exit; __lift.player.pos.set(v.x, v.y+0.5, v.z); __lift.player.vel.set(0,0,0); for (const d of __lift.heist.drones) d.mesh.position.set(v.x+200, 300, v.z); })()')
        pg.wait_for_function('__lift.state === "result"', timeout=60000)
        print('state', ev(pg,'__lift.state'), 'phase', ev(pg,'__lift.heist.phase'), 'result title:', ev(pg,"document.querySelector('#result h2, #resTitle, .result h2')?.textContent || ''"))
        pg.screenshot(path=SH+'result.png')
        # landscape check
        pg.set_viewport_size({'width':844,'height':390})
        pg.tap('#btnAgain'); time.sleep(1.5); pg.screenshot(path=SH+'landscape.png')
        b.close()
finally:
    srv.terminate()
print('\n'.join(l for l in logs if 'GPU stall' not in l and 'fonts.g' not in l)[:2500] or 'no errors')
