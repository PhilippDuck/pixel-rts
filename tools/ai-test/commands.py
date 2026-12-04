# Prüft jeden Befehl der Befehlsschicht (applyCommand) headless. Vorher: bash build.sh
import asyncio, subprocess, time, re
from playwright.async_api import async_playwright
JS = r"""(cfg) => {
 demo=false; mode='game'; Object.assign(mapOpts,{size:96,format:2,type:'continents',seed:3}); generateWorld(2); lobby=defaultRoster(); previewSlots=[0,mapInfo.sites.blue.length]; startGame(); params.paused=false; eco.over=false; revealAll=true;
 let t=0; const run=s=>{ for(const e=t+s;t<e&&!eco.over;){ t+=0.1; simTime=t; updateUnits(0.1,t,0.1); updateMission(0.1,t); updateFx(0.1,0.1); updateFuel(0.1); updateFog(); } };
 const R={}, ok=(k,v)=>R[k]=!!v; eco.oil=5000; run(0.2);
 const hq=units.find(u=>u.team==='blue'&&u.type==='hq'), rh=units.find(u=>u.team==='red'&&u.type==='hq');
 const spot=ty=>{ for(let r=2;r<12;r++) for(let a=0;a<24;a++){ const x=tc(ti(hq.pos.x+Math.cos(a/24*6.283)*r)), z=tc(ti(hq.pos.z+Math.sin(a/24*6.283)*r)); if(!canPlace('blue',ty,x,z)) return [x,z]; } return null; };
 const sp=(ty,x,z)=>{ const u=spawn(ty,'blue',x,z); u.built=1; return u; };
 // Bauen
 const f=spot('factory'); const o0=eco.oil; const fid=command({t:'build',type:'factory',x:f[0],z:f[1]}); const fac=unitById(fid); ok('build', fac && fac.type==='factory' && eco.oil===o0-TYPES.factory.cost);
 ok('buildFremd', !applyCommand('blue',{t:'build',type:'tank',x:f[0],z:f[1]}));
 fac.built=1;
 // Ausbilden und Abbrechen
 command({t:'enqueue',id:idOf(fac),type:'tank'}); command({t:'enqueue',id:idOf(fac),type:'aa'}); ok('enqueue', fac.queue.length===2);
 const o1=eco.oil; command({t:'cancel',id:idOf(fac),i:1}); ok('cancel', fac.queue.length===1 && eco.oil===o1+TYPES.aa.cost);
 ok('enqueueFalsch', !command({t:'enqueue',id:idOf(fac),type:'plane'}));
 // Bewegen, Angreifen, Stopp
 const s1=sp('soldier',hq.pos.x+2,hq.pos.z+3), s2=sp('soldier',hq.pos.x+3,hq.pos.z+3);
 command({t:'move',ids:[idOf(s1),idOf(s2)],x:hq.pos.x+8,z:hq.pos.z+8}); ok('move', s1.path&&s1.path.length&&s2.path&&s2.path.length);
 const enemy=units.find(u=>u.team==='red'&&!u.def.building&&u.alive)||spawn('soldier','red',rh.pos.x,rh.pos.z);
 command({t:'attack',ids:[idOf(s1)],target:idOf(enemy)}); ok('attack', s1.attack===enemy);
 ok('attackEigene', !command({t:'attack',ids:[idOf(s1)],target:idOf(s2)}));
 command({t:'stop',ids:[idOf(s1),idOf(s2)]}); ok('stop', !s1.attack && !s1.path && !s2.path);
 ok('fremdeEinheit', (command({t:'move',ids:[idOf(enemy)],x:0,z:0})===false));
 // Sammelpunkt, Abschalten, Abreißen
 command({t:'rally',id:idOf(fac),x:hq.pos.x+6,z:hq.pos.z}); ok('rally', fac.rally && Math.abs(fac.rally.x-hq.pos.x-6)<0.01);
 command({t:'toggle',id:idOf(fac)}); ok('toggle', fac.off===true); command({t:'toggle',id:idOf(fac)});
 // Bunker ausbauen
 const bk=spot('bunker'); const bun=unitById(command({t:'build',type:'bunker',x:bk[0],z:bk[1]})); bun.built=1; const o2=eco.oil;
 command({t:'upgrade',id:idOf(bun),to:'cannon'}); ok('upgrade', bun.upTo==='cannon' && eco.oil===o2-TYPES.cannon.cost);
 const o3=eco.oil, r=refundOf(fac); command({t:'demolish',id:idOf(fac)}); ok('demolish', !fac.alive && eco.oil===o3+r); ok('hqBleibt', !command({t:'demolish',id:idOf(hq)}) && hq.alive);
 // Entlassen
 const o4=eco.oil, r2=refundOf(s2); command({t:'dismiss',ids:[idOf(s2)]}); ok('dismiss', !s2.alive && eco.oil===o4+r2);
 // Artillerie
 const ar=sp('arty',hq.pos.x+1,hq.pos.z-3); command({t:'bomb',ids:[idOf(ar)],x:hq.pos.x+15,z:hq.pos.z}); ok('bomb', ar.bomb && ar.bomb.x===hq.pos.x+15);
 // Flugplatz, Start, Rückflug
 const af=spot('airfield'); R.af=af; const air=unitById(command({t:'build',type:'airfield',x:af[0],z:af[1]})); air.built=1;
 command({t:'enqueue',id:idOf(air),type:'plane'}); air.prodT=999; run(1); const pl=units.find(u=>u.home===air&&u.alive); ok('jetGebaut', !!pl);
 if(pl){ pl.fuel=pl.def.fuel; command({t:'launch',id:idOf(air),plane:idOf(pl)}); ok('launch', pl.state==='takeoff'||pl.state==='fly'); run(4); command({t:'rtb',ids:[idOf(pl)]}); ok('rtb', pl.state==='rtb'||pl.state==='final'); }
 // Patrouille (Jet)
 if(pl){ run(30); pl.fuel=pl.def.fuel; command({t:'patrol',ids:[idOf(pl)],pts:[{x:hq.pos.x,z:hq.pos.z},{x:hq.pos.x+10,z:hq.pos.z}]}); ok('patrol', pl.patrol&&pl.patrol.length===2); command({t:'patstop',ids:[idOf(pl)]}); ok('patstop', !pl.patrol); }
 // Pionier: Mine und Räumen
 const pi=sp('pioneer',hq.pos.x+2,hq.pos.z-2); command({t:'job',ids:[idOf(pi)],job:{kind:'mine',x:hq.pos.x+5,z:hq.pos.z-5},shift:true}); ok('jobMine', pi.jobs&&pi.jobs.length===1);
 command({t:'job',ids:[idOf(pi)],job:{kind:'clear',r:{i0:1,i1:3,j0:1,j1:3}},shift:false}); ok('jobClear', pi.jobs.length===1&&pi.jobs[0].kind==='clear');
 ok('jobSeeOhneSchiff', !command({t:'job',ids:[idOf(pi)],job:{kind:'mine',x:0,z:0,sea:true},shift:true}));
 // Spielstand mit Befehls-uids
 const snap=JSON.parse(JSON.stringify(snapshot())); ok('snapshot', snap.units.length>0);
 R.log=cmdLog.length;
 return JSON.stringify(R);
}"""
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8713'], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = await b.new_page(); errs=[]
            pg.on('pageerror', lambda e: errs.append(str(e)[:300]))
            await pg.goto('http://localhost:8713/index.html'); await pg.wait_for_timeout(1500)
            r = await pg.evaluate('([s,c]) => __P.ev(s, c)', [JS, {}]); print(r); print('errors', errs)
    finally: srv.terminate()
asyncio.run(main())
