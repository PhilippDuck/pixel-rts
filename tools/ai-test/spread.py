# Rush: Besatzung bleibt am Turm, die anderen ziehen weiter; bei Angriff zurück; Eroberung schneller mit mehr Einheiten. Vorher: bash build.sh
import asyncio, subprocess, time
from playwright.async_api import async_playwright
JS = r"""(cfg) => { try { const R={};
 const run=s=>{ for(let n=0;n<s*10;n++){ simStep(0.1); updateFx(0.1,0.1); updateFog(); } };
 Object.assign(career,{wins:2,deck:startDeck(),offer:null}); cardSplit=()=>0; startCards(); params.paused=false; for (const u of units) if (!u.def.building) kill(u,true);
 const hq=units.find(u=>u.team==='blue'&&u.type==='hq'); const ds=derricks.filter(d=>!d.water&&!d.owner).sort((a,b)=>Math.hypot(a.pos.x-hq.pos.x,a.pos.z-hq.pos.z)-Math.hypot(b.pos.x-hq.pos.x,b.pos.z-hq.pos.z));
 const d1=ds[0]; const tk=[0,1,2,3].map(i=>{ const p=freeSpot(d1.pos.x+(i%2)*1.2-0.6,d1.pos.z+Math.floor(i/2)*1.2-0.6,'tank',6,false); const u=spawn('tank','blue',p[0],p[1]); u.built=1; u.wave=true; return u; });
 cards.setStance('blue','advance',simTime); run(1.5); const t=cards.team('blue');
 R.zielNachSichern=t.obj.rig===d1?'erster Turm':'weiter'; R.bleiben=tk.filter(u=>Math.hypot(u.pos.x-d1.pos.x,u.pos.z-d1.pos.z)<3.3&&!(u.path&&u.path.length)).length; R.ziehenWeiter=tk.filter(u=>u.path&&u.path.length).length;
 // Gegner taucht am ersten Turm auf
 d1.owner=null; d1.claim=null; d1.prog=0; const p=freeSpot(d1.pos.x+5,d1.pos.z,'tank',6,false); const e=spawn('tank','red',p[0],p[1]); e.built=1; e.wave=false; run(1.2); R.zielBeiAngriff=t.obj.rig===d1?'zurück zum ersten':'weiter';
 // Eroberungstempo
 for(const u of units) if(!u.def.building) kill(u,true); const d2=ds[2]||ds[1]; d2.owner=d2.claim=null; d2.prog=0; const one=spawn('soldier','blue',d2.pos.x+1,d2.pos.z); one.built=1; one.pin=one.pos.clone(); cards.tick=()=>{};
 for(let n=0;n<20;n++){ simStep(0.1); one.pos.copy(one.pin); } const p1=d2.prog; d2.prog=0; d2.claim=null; const more=[0,1,2].map(i=>{ const u=spawn('soldier','blue',d2.pos.x-1,d2.pos.z+i*0.6-0.6); u.built=1; u.pin=u.pos.clone(); return u; });
 for(let n=0;n<20;n++){ simStep(0.1); for(const u of [one,...more]) u.pos.copy(u.pin); } R.tempo=[Math.round(p1*100), Math.round(d2.prog*100)];
 return JSON.stringify(R); } catch(e){ return 'ERR '+e.stack; } }"""
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8761'], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = await b.new_page(); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
            await pg.goto('http://localhost:8761/index.html'); await pg.wait_for_timeout(1500)
            print(await pg.evaluate('([s,c]) => __P.ev(s, c)', [JS, {}]), errs[:3])
    finally: srv.terminate()
asyncio.run(main())
