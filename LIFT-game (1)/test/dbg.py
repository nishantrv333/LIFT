import sys, time, json, subprocess, os
from playwright.sync_api import sync_playwright
os.chdir('/home/claude/lift/dist')
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8765'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(0.8)
logs=[]
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
        pg = ctx.new_page()
        pg.on('console', lambda m: logs.append(f'{m.type}: {m.text} {m.location.get("url","")}'))
        pg.on('requestfailed', lambda r: logs.append('FAILED ' + r.url))
        pg.on('response', lambda r: logs.append(f'{r.status} {r.url}') if r.status >= 400 else None)
        pg.goto('http://localhost:8765/index.html')
        pg.wait_for_function('window.__lift && window.__lift.state === "menu"', timeout=60000)
        pg.tap('#btnPlay'); time.sleep(0.5)
        fps = pg.evaluate('''new Promise(r => { let n=0; const t0=performance.now(); function f(){ n++; if (performance.now()-t0 < 2000) requestAnimationFrame(f); else r(n/2); } requestAnimationFrame(f); })''')
        print('fps', fps)
        info = pg.evaluate('''(() => { const L=__lift, p=L.player.pos, c=L.city;
          const ids=c.query(p.x,p.z,30); let near=[]; for(const id of ids){const b=c.b[id]; near.push([Math.round(c.closest(b,p.x,p.z).d), Math.round(b.maxY)])}
          near.sort((a,b)=>a[0]-b[0]);
          let cnt=0; for(let i=0;i<c.anchorCount;i++){ const dx=c.anchors[4*i]-p.x, dz=c.anchors[4*i+2]-p.z; if (Math.hypot(dx,dz)<78) cnt++; }
          return {pos:[p.x,p.y,p.z], facing:L.player.facing, near: near.slice(0,8), anchorsWithin78: cnt} })()''')
        print(json.dumps(info))
        # brute force aim scan around 360 degrees
        res = pg.evaluate('''(() => { const L=__lift, c=L.city, p=L.player.pos; const out=[];
          for (let a=0;a<12;a++){ const yaw=a*Math.PI/6; for (const pitch of [-0.3, 0.0, 0.3]) {
            const eye={x:p.x+Math.sin(yaw)*7*Math.cos(pitch), y:p.y+1.7+Math.sin(pitch)*7, z:p.z+Math.cos(yaw)*7*Math.cos(pitch)};
            const tx=p.x-eye.x, ty=p.y+1.7-eye.y, tz=p.z-eye.z; const l=Math.hypot(tx,ty,tz);
            const i=c.findAnchor(eye,{x:tx/l,y:ty/l,z:tz/l},p); out.push([a,pitch,i]); } } return out; })()''')
        print('aim scan hits', sum(1 for r in res if r[2] >= 0), 'of', len(res))
        # movement test: hold w for 2s, measure distance
        p0 = pg.evaluate('[__lift.player.pos.x, __lift.player.pos.z]')
        pg.keyboard.down('w'); time.sleep(2); pg.keyboard.up('w')
        p1 = pg.evaluate('[__lift.player.pos.x, __lift.player.pos.z, __lift.player.vel.x, __lift.player.vel.z]')
        print('moved', ((p1[0]-p0[0])**2+(p1[1]-p0[1])**2)**0.5, 'vel', p1[2:])
        b.close()
finally:
    srv.terminate()
print('\n'.join(l for l in logs if 'GPU stall' not in l)[:2000])
