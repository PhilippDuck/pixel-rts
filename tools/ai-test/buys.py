#!/usr/bin/env python3
"""Kauf-Protokoll der roten KI: jede Anschaffung mit Öl, Top-Wünschen und Bedürfnissen. Aufruf (nach build.sh): buys.py <kartentyp> <seed> <sekunden>"""
import asyncio, subprocess, time, sys
from playwright.async_api import async_playwright
JS = r"""(cfg) => {
 demo=false; mode='game'; Object.assign(mapOpts,{size:96,format:2,type:cfg.type,seed:cfg.seed}); generateWorld(2); lobby=defaultRoster(); const rl=lobby.find(p=>p.id!=='blue'); rl.level='normal'; previewSlots=[0,mapInfo.sites.blue.length]; startGame(); params.paused=false; eco.over=false;
 const out=[]; let t=0, seen=0; while(t<cfg.T){ t+=0.2; simTime=t; updateUnits(0.2,t,0.2); updateMission(0.2,t); updateFx(0.2,0.2);
   const c=controllers.red, L=c.state.buyLog||[]; const last=L[L.length-1]; if(last && (last[0]!==seen)) { seen=last[0]; out.push(last[0]+'s '+last[1]+' | oel '+Math.round(c.state.oil)+' | wants '+JSON.stringify(c.state.wants)+' | needs '+JSON.stringify(c.state.needs)); } }
 return out.join('\n');
}"""
async def main():
    cfg = dict(type=sys.argv[1], seed=int(sys.argv[2]), T=int(sys.argv[3]))
    port = 8960 + int(sys.argv[2]) % 30
    srv = subprocess.Popen(['python3','-m','http.server',str(port)], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = await b.new_page()
            await pg.goto(f'http://localhost:{port}/index.html'); await pg.wait_for_timeout(1500)
            print(await pg.evaluate('([s,c]) => __P.ev(s, c)', [JS, cfg]))
    finally: srv.terminate()
asyncio.run(main())
