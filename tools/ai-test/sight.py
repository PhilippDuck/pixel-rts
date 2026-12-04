#!/usr/bin/env python3
"""Aufklärungs-Messung: wie lange braucht die rote KI (ohne Gegenspieler-Bot), bis sie alle Bohrtürme bzw. alle bis auf einen kennt? 8 Karten parallel. Aufruf (nach build.sh): sight.py"""
import asyncio, subprocess, time, sys, json
from playwright.async_api import async_playwright
JS = r"""(cfg) => {
 demo=false; mode='game'; Object.assign(mapOpts,{size:cfg.size,format:2,type:cfg.type,seed:cfg.seed}); generateWorld(2); lobby=defaultRoster(); const rl=lobby.find(p=>p.id!=='blue'); rl.level='normal'; previewSlots=[0,mapInfo.sites.blue.length]; startGame(); params.paused=false; eco.over=false;
 const mem=memories[players.red.side]; let t=0, full=null, half=null; const tot=derricks.length;
 while(t<cfg.T && full===null){ t+=0.2; simTime=t; updateUnits(0.2,t,0.2); updateMission(0.2,t); updateFx(0.2,0.2); const k=mem.towers.size; if(half===null && k>=tot-1) half=Math.round(t); if(k>=tot) full=Math.round(t); }
 return JSON.stringify({full, allBut1: half, tot, water: derricks.filter(d=>d.water).length, missingW: derricks.filter(d=>!mem.towers.has(d)&&d.water).length, missingL: derricks.filter(d=>!mem.towers.has(d)&&!d.water).length});
}"""
async def one(cfg, port):
    srv = subprocess.Popen(['python3','-m','http.server',str(port)], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = await b.new_page()
            await pg.goto(f'http://localhost:{port}/index.html'); await pg.wait_for_timeout(1500)
            r = await pg.evaluate('([s,c]) => __P.ev(s, c)', [JS, cfg]); await b.close(); return cfg, r
    finally: srv.terminate()
async def main():
    cfgs = [dict(type=t, seed=sd, size=sz, T=600) for t, sd, sz in [('continents',7,72),('continents',3,72),('pangaea',11,72),('pangaea',5,96),('islands',4,96),('islands',9,72),('continents',2,96),('mountains',5,96)]]
    res = await asyncio.gather(*[one(c, 8850+i) for i, c in enumerate(cfgs)])
    for c, r in res: print(c['type'], c['seed'], c['size'], r)
asyncio.run(main())
