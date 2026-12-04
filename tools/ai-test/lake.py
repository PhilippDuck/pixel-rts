#!/usr/bin/env python3
"""Hafen-Test: legt einen künstlichen See mit einer freien Bohrinsel an (Gewässer ohne Verbindung zur eigenen Werft) und protokolliert alle 30 s,
ob die rote KI einen zweiten Hafen baut. Aufruf (nach build.sh): lake.py <kartentyp> <seed> <abstand> <sekunden>
abstand > 0: See in diesem Abstand vom roten HQ (eigenes Landstück → Werft bzw. Außenposten zu Fuß); abstand < 0: See auf einem fremden Landstück (→ Außenposten per Transportschiff).
Beispiele: lake.py islands 6 12 720   ·   lake.py islands 6 -1 720"""
import asyncio, subprocess, time, sys
from playwright.async_api import async_playwright
JS = r"""(cfg) => {
 demo=false; mode='game'; Object.assign(mapOpts,{size:96,format:2,type:cfg.type,seed:cfg.seed}); generateWorld(2); lobby=defaultRoster(); const rl=lobby.find(p=>p.id!=='blue'); rl.level='normal'; previewSlots=[0,mapInfo.sites.blue.length]; startGame(); params.paused=false; eco.over=false;
 const rh=units.find(u=>u.team===cfg.side&&u.type==='hq'); const sg=Math.sign(rh.pos.x)||1;
 // See: Fläche auf festem Land in Richtung cfg.dir vom HQ, Abstand cfg.dist
 let cx=null,cz=null; const hqs=units.filter(u=>u.type==='hq'); for(let a=0;a<(cfg.dist<0?4000:32)&&cx===null;a++){ let x,z; if(cfg.dist<0){ const k=Math.floor(Math.random()*N*N); x=tc(k%N); z=tc((k/N)|0); if(hqs.some(h=>Math.hypot(h.pos.x-x,h.pos.z-z)<12)||groundConnected(tileAt(x,z),tileAt(rh.pos.x,rh.pos.z))) continue; } else { const ang=a/32*6.283; x=rh.pos.x+Math.cos(ang)*cfg.dist; z=rh.pos.z+Math.sin(ang)*cfg.dist; } let ok=true; for(let dj=-5;dj<=5&&ok;dj++)for(let di=-5;di<=5;di++){const k=tileAt(x+di,z+dj); if(k<0||TH[k]<=0||BLOCK[k]||derricks.some(d=>Math.hypot(d.pos.x-x-di,d.pos.z-z-dj)<1.5)){ok=false;break;}} if(ok){cx=x;cz=z;} }
 if(cx===null){ const r=[]; for(let a=0;a<8;a++){const ang=a/8*6.283,x=rh.pos.x+Math.cos(ang)*cfg.dist,z=rh.pos.z+Math.sin(ang)*cfg.dist,k=tileAt(x,z); r.push(Math.round(x)+','+Math.round(z)+':'+(k<0?'out':TH[k]+(BLOCK[k]?'B':''))); } return 'kein Platz '+r.join(' ')+' hq '+rh.pos.x+','+rh.pos.z+' N '+N; }
 for(let dj=-3;dj<=3;dj++)for(let di=-3;di<=3;di++){ if(Math.hypot(di,dj)>3.3) continue; const k=tileAt(cx+di,cz+dj); TH[k]=-1; WD[k]=3; WALL[k]=0; FOREST[k]=0; }
 landVer++;
 const d=derricks.find(d=>d.water&&!d.owner); d.pos.x=tc(ti(cx)); d.pos.z=tc(ti(cz));
 for(const m of Object.values(memories)) m.towers.set(d,null);
 const out=['See bei '+Math.round(cx-rh.pos.x)+','+Math.round(cz-rh.pos.z)+' vom HQ'];
 let t=0; while(t<cfg.T){ t+=0.2; simTime=t; updateUnits(0.2,t,0.2); updateMission(0.2,t); updateFx(0.2,0.2);
   if(Math.round(t*5)%(5*30)===0){ const c=controllers[cfg.side], dbg=c.debug(); out.push(Math.round(t)+' '+(dbg.harbor||'-')+' | wants '+JSON.stringify(dbg.wants)+' | bld '+units.filter(u=>u.team===cfg.side&&u.def.building&&u.alive).map(u=>u.type+(u.built<1?'*':'')+'@'+Math.round(u.pos.x-rh.pos.x)+','+Math.round(u.pos.z-rh.pos.z)).join(' ')+' | See-Turm '+(d.owner||'-')+' | oel '+Math.round(c.state.oil)+' need '+c.state.need+' site '+JSON.stringify(c.state.harborSite)+' cp '+(c.state.harborSite?canPlace(cfg.side,'yard',...c.state.harborSite):'')+' | boote '+units.filter(u=>u.team===cfg.side&&u.alive&&u.def.dom==='sea').length); } }
 return out.join('\n');
}"""
async def main():
    cfg = dict(type=sys.argv[1], seed=int(sys.argv[2]), side='red', dist=float(sys.argv[3]), T=int(sys.argv[4]))
    port = 8993 + int(sys.argv[2]) % 50
    srv = subprocess.Popen(['python3','-m','http.server',str(port)], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = await b.new_page(); errs=[]
            pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
            await pg.goto(f'http://localhost:{port}/index.html'); await pg.wait_for_timeout(1500)
            print(await pg.evaluate('([s,c]) => __P.ev(s, c)', [JS, cfg])); print(errs)
    finally: srv.terminate()
asyncio.run(main())
