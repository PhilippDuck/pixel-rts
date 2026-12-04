#!/usr/bin/env python3
"""Flotte vor der Küste: ab Sekunde 240 liegen 2 blaue Kreuzer und 2 Zerstörer vor dem roten HQ (mit updateFog). Ausgabe: was Rot danach kauft (Soldaten sind dagegen nutzlos), Werften, überlebende Schiffe. Aufruf (nach build.sh): navy.py"""
import asyncio, subprocess, time, sys, json
from playwright.async_api import async_playwright
JS = r"""(cfg) => {
 demo=false; mode='game'; Object.assign(mapOpts,{size:cfg.size,format:2,type:cfg.type,seed:cfg.seed}); generateWorld(2); lobby=defaultRoster(); const rl=lobby.find(p=>p.id!=='blue'); rl.level='normal'; previewSlots=[0,mapInfo.sites.blue.length]; startGame(); params.paused=false; eco.over=false;
 const rh=units.find(u=>u.team==='red'&&u.type==='hq'); let t=0, fleet=[]; const buys=[];
 const q0=queueUnit; queueUnit=(b,ty)=>{ const n=b.queue.length; const r=q0(b,ty); if(b.team==='red'&&b.queue.length>n&&t>=cfg.at) buys.push(ty); return r; };
 const pb=placeBuilding; placeBuilding=(team,ty,x,z)=>{ const r=pb(team,ty,x,z); if(team==='red'&&t>=cfg.at) buys.push(ty); return r; };
 while(t<cfg.T && !eco.over){ t+=0.2; simTime=t; updateUnits(0.2,t,0.2); updateMission(0.2,t); updateFx(0.2,0.2); if(Math.round(t*5)%2===0) updateFog();
   if(t>=cfg.at && !fleet.length){ const sea=k=>TH[k]<-0.6&&WD[k]>=3; for(const [ty,r,a] of [['cruiser',16,0],['cruiser',16,1.2],['destroyer',11,0.6],['destroyer',11,-0.6]]){ for(let i=0;i<24;i++){ const ang=a+i*0.26, x=rh.pos.x+Math.cos(ang)*r, z=rh.pos.z+Math.sin(ang)*r, k=tileAt(x,z); if(k>=0&&sea(k)){ const u=spawn(ty,'blue',tc(ti(x)),tc(ti(z))); u.attack=rh; fleet.push(u); break; } } } } }
 queueUnit=q0; placeBuilding=pb; const c={}; for(const b of buys) c[b]=(c[b]||0)+1;
 return JSON.stringify({flotte: fleet.length, flotteLebt: fleet.filter(u=>u.alive).length, hqHp: rh.alive?Math.round(rh.hp):0, kaeufe: c, wants: controllers.red.state.wants});
}"""
async def one(cfg, port):
    srv = subprocess.Popen(['python3','-m','http.server',str(port)], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = await b.new_page(); errs=[]
            pg.on('pageerror', lambda e: errs.append(str(e)[:150]))
            await pg.goto(f'http://localhost:{port}/index.html'); await pg.wait_for_timeout(1500)
            r = await pg.evaluate('([s,c]) => __P.ev(s, c)', [JS, cfg]); await b.close(); return cfg, r, errs
    finally: srv.terminate()
async def main():
    cfgs = [dict(type=t, seed=sd, size=sz, T=480, at=240) for t, sd, sz in [('islands',4,96),('islands',9,72),('continents',7,72),('pangaea',11,72)]]
    for i, c in enumerate(cfgs):
        c2, r, e = await one(c, 8700+i); print(c2['type'], c2['seed'], r, e[:1])
asyncio.run(main())
