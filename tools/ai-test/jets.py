#!/usr/bin/env python3
"""Jet-Verluste unter Flak: Blau bekommt 4 Flak-Panzer ums HQ und 3 Flak-Stellungen Richtung Mitte; gemessen werden rote Jet-Verluste (jetL, davon Späher scoutL;
gekauft − alive), Zeit bis alle Bohrtürme bis auf einen bekannt sind, und ob das blaue HQ gesehen wurde. 8 Karten nacheinander. Ruft updateFog() auf (sonst sieht und beschießt Blau nichts).
Aufruf (nach build.sh): jets.py <sekunden>"""
import asyncio, subprocess, time, sys, json
from playwright.async_api import async_playwright
JS = r"""(cfg) => {
 demo=false; mode='game'; Object.assign(mapOpts,{size:cfg.size,format:2,type:cfg.type,seed:cfg.seed}); generateWorld(2); lobby=defaultRoster(); const rl=lobby.find(p=>p.id!=='blue'); rl.level='normal'; previewSlots=[0,mapInfo.sites.blue.length]; startGame(); params.paused=false; eco.over=false;
 const bh=units.find(u=>u.team==='blue'&&u.type==='hq'), rh=units.find(u=>u.team==='red'&&u.type==='hq'); const ok=k=>TH[k]>0&&!WALL[k]&&!BLOCK[k]; const put=(ty,x,z)=>{ const f=findTile(x,z,ok,6,false); if(f){ const u=spawn(ty,'blue',f[0],f[1]); if(u&&u.def.building) u.built=1; } };
 for(const [dx,dz] of [[5,0],[-5,0],[0,5],[0,-5]]) put('aa',bh.pos.x+dx,bh.pos.z+dz);
 for(const f of [0.35,0.5,0.65]) put('flak', bh.pos.x+(rh.pos.x-bh.pos.x)*f + (f===0.5?0:(f<0.5?8:-8)), bh.pos.z+(rh.pos.z-bh.pos.z)*f + (f===0.5?6:-6));
 const rec=[]; const q0=queueUnit; queueUnit=(b,ty)=>{ const n=b.queue.length; const r=q0(b,ty); if(ty==='plane'&&b.team==='red'&&b.queue.length>n) controllers.red.state.boughtPlanes=(controllers.red.state.boughtPlanes||0)+1; return r; }; const k0=kill; kill=(u,...a)=>{ if(u.type==='plane'&&u.team==='red'&&u.alive) rec.push(u.scouting?'scout':(u.op?u.op.plan:'frei')); return k0(u,...a); };
 const mem=memories[players.red.side]; let t=0, all1=null; const tot=derricks.length;
 while(t<cfg.T && !eco.over){ t+=0.2; simTime=t; updateUnits(0.2,t,0.2); updateMission(0.2,t); updateFx(0.2,0.2); if(Math.round(t*5)%2===0) updateFog(); if(all1===null && mem.towers.size>=tot-1) all1=Math.round(t); }
 const L=controllers.red.state.buyLog||[]; kill=k0;
 const bought=L.filter(x=>x[1]==='plane').length; const aaB=units.filter(u=>u.team==='blue'&&(u.type==='aa'||u.type==='flak')&&u.alive).length; return JSON.stringify({aaB, jetL: controllers.red.state.tele?.jetL||0, scoutL: controllers.red.state.tele?.scoutL||0, gekauft: (controllers.red.state.boughtPlanes||0), alive: units.filter(u=>u.team==='red'&&u.type==='plane'&&u.alive).length, lost: stats.teams?.red?.lost, tot: rec.length, scout: rec.filter(r=>r==='scout').length, other: rec.filter(r=>r!=='scout'), allBut1: all1, hqSeen: [...mem.seen.values()].some(m=>m.type==='hq'&&m.team==='blue')});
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
    import sys
    cfgs = [dict(type=t, seed=sd, size=sz, T=int(sys.argv[1])) for t, sd, sz in [('continents',7,72),('continents',3,72),('pangaea',11,72),('pangaea',5,96),('islands',4,96),('islands',9,72),('continents',2,96),('mountains',5,96)]]
    res = []
    for i, c in enumerate(cfgs): res.append(await one(c, 8800+i))
    for c, r, e in res: print(c['type'], c['seed'], c['size'], r, e[:1])
asyncio.run(main())
