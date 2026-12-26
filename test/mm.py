# Minimap check: phone portrait, phone landscape, desktop; face the vault and confirm it shows ahead.
import sys, time, subprocess, os, json
from playwright.sync_api import sync_playwright
os.chdir('/home/claude/lift/dist')
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8767'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(0.8)
SH = '/home/claude/lift/shots/'
mapid = sys.argv[1] if len(sys.argv) > 1 else 'westminster'
logs = []
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        for name, vp, mob in ([('portrait', (390, 844), True)] if len(sys.argv) > 2 else [('portrait', (390, 844), True), ('landscape', (844, 390), True), ('desktop', (1280, 720), False)]):
            ctx = b.new_context(viewport={'width': vp[0], 'height': vp[1]}, device_scale_factor=2 if mob else 1, is_mobile=mob, has_touch=mob)
            ctx.add_init_script(f"localStorage.setItem('lift:map', JSON.stringify('{mapid}')); localStorage.setItem('lift:settings', JSON.stringify({{saver:true}}))")
            pg = ctx.new_page()
            pg.on('pageerror', lambda e: logs.append(f'PAGEERROR: {e}'))
            pg.goto('http://localhost:8767/index.html')
            pg.wait_for_function('window.__lift && window.__lift.state === "menu"', timeout=180000)
            (pg.tap if mob else pg.click)('#btnPlay'); time.sleep(1.2)
            # turn the camera to look at the vault: camera sits behind at (sin yaw, cos yaw)
            pg.evaluate("(() => { const P=__lift.player.pos, v=__lift.job.vault; const y=Math.atan2(-(v.x-P.x), -(v.z-P.z)); __lift.setYaw(y, 0.35); })()")
            time.sleep(1.5)
            box = pg.evaluate("(() => { const r=document.getElementById('minimap').getBoundingClientRect(); const o=document.querySelector('.obj').getBoundingClientRect(); const a=document.querySelector('.alert').getBoundingClientRect(); const g=document.getElementById('btnGrapple').getBoundingClientRect(); return {mm:[r.left|0,r.top|0,r.width|0], alertBottom:a.bottom|0, alertRight:a.right|0, grappleTop:g.top|0, objBottom:o.bottom|0}; })()")
            # where is the teal diamond on the minimap? scan canvas pixels for teal
            spot = pg.evaluate("""(() => { const c=document.querySelector('#minimap canvas'), g=c.getContext('2d'); const d=g.getImageData(0,0,c.width,c.height).data; let sx=0,sy=0,n=0; for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++){const i=(y*c.width+x)*4; if(d[i]<150&&d[i+1]>200&&d[i+2]>190){sx+=x;sy+=y;n++;}} return n?[(sx/n/c.width).toFixed(2),(sy/n/c.height).toFixed(2),n]:null; })()""")
            print(name, json.dumps(box), 'teal at (fraction of map)', spot)
            pg.screenshot(path=SH + f'mm_{name}.png')
            ctx.close()
        b.close()
finally:
    srv.terminate()
print('\n'.join(logs) or 'no errors')
