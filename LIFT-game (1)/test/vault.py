import sys, time, json, subprocess, os
from playwright.sync_api import sync_playwright
os.chdir('/home/claude/lift/dist')
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8765'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(0.8)
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        pg = b.new_page(viewport={'width': 390, 'height': 844})
        pg.goto('http://localhost:8765/index.html')
        pg.wait_for_function('window.__lift && window.__lift.state === "menu"', timeout=60000)
        pg.click('#btnPlay'); time.sleep(0.5)
        print(pg.evaluate('''(() => { const L=__lift, c=L.city, j=L.job, v=j.vault;
          const covered = c.solidAt(v.x, v.y+1, v.z, j.target.id);
          const roof = c.roofAt(v.x, v.z);
          L.player.pos.set(v.x, v.y+0.5, v.z); L.player.vel.set(0,0,0);
          return {vault:[v.x,v.y,v.z], targetMax:j.target.maxY, covered, roofAtVault: roof, inside: c.inside(j.target, v.x, v.z)} })()'''))
        time.sleep(1.0)
        print(pg.evaluate('''(() => { const L=__lift, p=L.player.pos, v=L.job.vault; return {pos:[p.x,p.y,p.z], d: Math.hypot(p.x-v.x,p.z-v.z), dy: p.y-v.y, crack: L.heist.crack, zip: !!L.player.zip} })()'''))
        b.close()
finally:
    srv.terminate()
