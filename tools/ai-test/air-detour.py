# Jagdbomber und Flak-Gürtel im Rush: (A) beschädigte Jabos hinter 12 Flak-Panzern fliegen heim,
# (B) volle Jabos starten vom Flugplatz zur Front. Gemessen: Überlebende und Zeit in Flak-Reichweite.
# Vorher: bash build.sh ; Aufruf: python3 air-detour.py
import asyncio, subprocess, time
from playwright.async_api import async_playwright
JS = r"""(cfg) => { try { const R={};
 Object.assign(career,{wins:2,deck:startDeck(),offer:null}); startCards(cfg.seed); params.paused=false; for (const u of units) if (!u.def.building) kill(u,true);
 cards.state().teams?.red && (cards.state().teams.red.handT=1e9);
 const hq=units.find(u=>u.team==='blue'&&u.type==='hq'), rhq=units.find(u=>u.team==='red'&&u.type==='hq'), fld=units.find(u=>u.team==='blue'&&u.type==='airfield');
 const ax=rhq.pos.x-fld.pos.x, az=rhq.pos.z-fld.pos.z, L=Math.hypot(ax,az), ux=ax/L, uz=az/L;
 const mx=fld.pos.x+ux*L*cfg.f, mz=fld.pos.z+uz*L*cfg.f; const aas=[];
 const at=(x,z,t,team)=>{ const p=freeSpot(x,z,t,8,false); if(!p) return null; const u=spawn(t,team,p[0],p[1]); u.built=1; return u; };
 for(let i=-3;i<3;i++) for(const s of [-2,2]) { const a=at(mx+ux*s-uz*i*4,mz+uz*s+ux*i*4,'aa','red'); if(a) aas.push(a); }
 const tgt=at(mx+ux*22,mz+uz*22,'tank','red');
 if(cfg.mode==='A') for(const a of aas) noteAA('blue',a);
 const rw=runway(fld); R.anflug=Math.round(Math.min(...aas.map(a=>Math.hypot(a.pos.x-(rw.x-rw.dx*12),a.pos.z-(rw.z-rw.dz*12))))); R.platz=Math.round(Math.min(...aas.map(a=>Math.hypot(a.pos.x-fld.pos.x,a.pos.z-fld.pos.z))));
 const planes=[];
 for(const k of [0,1]){ let p;
   if(cfg.mode==='A'){ p=spawn('plane','blue',mx+ux*16-uz*k*2,mz+uz*16+ux*k*2); p.state='rtb'; p.autoRtb=true; p.pos.y=8; p.hp=55; p.heading=Math.atan2(-ux,-uz); }
   else { p=spawn('plane','blue',fld.pos.x,fld.pos.z); p.home=fld; p.state='parked'; }
   p.built=1; p.wave=true; p.home=fld; planes.push(p); }
 const why=[]; const k0=kill; kill=(u,...a)=>{ if(planes.includes(u)&&u.alive) why.push(Math.round(t)+'s hp'+Math.round(u.hp)+' fuel'+Math.round(u.fuel)+' '+u.state); return k0(u,...a); }; let zone=0, t=0; const inZ=p=>aas.filter(a=>a.alive&&Math.hypot(a.pos.x-p.pos.x,a.pos.z-p.pos.z)<12).length;
 const home0=aas.map(a=>[a.pos.x,a.pos.z]); while(t<cfg.T){ simStep(0.05); aas.forEach((a,i)=>{ a.pos.x=home0[i][0]; a.pos.z=home0[i][1]; a.path=null; }); t+=0.05; if(Math.round(t*20)%4===0) updateFog(); for(const p of planes) if(p.alive&&p.state!=='parked'&&p.state!=='roll') zone+=inZ(p)*0.05; }
 R.ueberlebt=planes.filter(p=>p.alive).length+'/2'; R.zonenSek=Math.round(zone); kill=k0; R.flak=aas.length; R.tod=why; R.zustand=planes.map(p=>p.alive?p.state+' '+Math.round(p.hp):'tot').join(', ');
 return JSON.stringify(R); } catch(e){ return 'ERR '+e.stack; } }"""
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8761'], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
            for cfg in [dict(mode=m,f=.45,T=t,seed=sd) for sd in [11,23,37] for m,t in [('A',40),('B',70)]]:
                pg = await b.new_page(); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
                await pg.goto('http://localhost:8761/index.html'); await pg.wait_for_timeout(1500)
                print(cfg['mode'], await pg.evaluate('([s,c]) => __P.ev(s, c)', [JS, cfg]), errs[:3]); await pg.close()
            await b.close()
    finally: srv.terminate()
asyncio.run(main())
