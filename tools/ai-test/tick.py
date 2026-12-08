# Prüft festen Simulationstakt (SIM_DT) und Interpolation der Anzeige headless. Vorher: bash build.sh
import asyncio, subprocess, time
from playwright.async_api import async_playwright
JS = r"""(cfg) => {
 demo=false; mode='game'; Object.assign(mapOpts,{size:96,format:2,type:'continents',seed:3}); generateWorld(2); lobby=defaultRoster(); previewSlots=[0,mapInfo.sites.blue.length]; startGame(); params.paused=false; eco.over=false;
 const hq=units.find(u=>u.team==='blue'&&u.type==='hq'); const tk=spawn('tank','blue',hq.pos.x+2,hq.pos.z+3); tk.built=1; tk.g={userData:{}, position:new THREE.Vector3().copy(tk.pos), rotation:{x:0,y:0,z:0}, visible:true}; tk.tur=null;
 command({t:'move',ids:[idOf(tk)],x:hq.pos.x+12,z:hq.pos.z+3});
 const t0=simTime; for(let i=0;i<40;i++) simStep(SIM_DT); const R={simZeit:+(simTime-t0).toFixed(2)};
 const a=tk.ip0.slice(), b=tk.ip1.slice(); renderInterp(0.5); R.mitte=+tk.g.position.x.toFixed(3); R.a=+a[0].toFixed(3); R.b=+b[0].toFixed(3); R.ok=R.mitte>Math.min(R.a,R.b)-1e-6 && R.mitte<Math.max(R.a,R.b)+1e-6 && R.a!==R.b;
 // Akkumulator wie in der Hauptschleife: 1 s echte Zeit bei 1× = 0,5 s Spielzeit = 10 Schritte
 let n=0; simAcc=0; const st=simStep; for(let f=0;f<60;f++){ const rate=params.speed*GAME_SPEED; simAcc=Math.min(simAcc+(1/60)*rate,SIM_DT*6); while(simAcc>=SIM_DT){ simAcc-=SIM_DT; simStep(SIM_DT); n++; } renderInterp(simAcc/SIM_DT); updateFx((1/60)*rate,1/60); }
 R.schritteProSekunde=n; R.fx={booms:booms.length,puffs:puffs.length};
 // Geschoss-Zwischenbild
 const e=spawn('tank','red',tk.pos.x+3,tk.pos.z); e.built=1; for(let i=0;i<200&&!shots.some(s=>s.started);i++) simStep(SIM_DT); const s=shots.find(s=>s.started&&!s.done); if(s){ placeShot(s,Math.min(1,s.t)); const p1=s.m.position.clone(); renderInterp(0.9); R.schussBewegt=s.m.position.distanceTo(p1)>0 || s.t>=1; }
 return JSON.stringify(R);
}"""
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8714'], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = await b.new_page(); errs=[]
            pg.on('pageerror', lambda e: errs.append(str(e)[:300]))
            await pg.goto('http://localhost:8714/index.html'); await pg.wait_for_timeout(1500)
            r = await pg.evaluate('([s,c]) => __P.ev(s, c)', [JS, {}]); print(r); print('errors', errs)
    finally: srv.terminate()
asyncio.run(main())
