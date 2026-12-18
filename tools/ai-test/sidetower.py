# Rush v362: Beim Vorrücken biegt eine Teilgruppe zu einem nahen Turm ab, der in der Front-Reihenfolge erst später käme; der Rest zieht weiter. Vorher: bash build.sh
import asyncio, subprocess, time
from playwright.async_api import async_playwright
JS = r"""(cfg) => { try { const R={};
 const run=s=>{ for(let n=0;n<s*10;n++){ simStep(0.1); updateFx(0.1,0.1); updateFog(); } };
 Object.assign(career,{wins:2,deck:startDeck(),offer:null}); cardSplit=()=>0; startCards(); params.paused=false; for (const u of units) if (!u.def.building) kill(u,true);
 const hq=units.find(u=>u.team==='blue'&&u.type==='hq'), dh=d=>Math.hypot(d.pos.x-hq.pos.x,d.pos.z-hq.pos.z);
 const land=derricks.filter(d=>!d.water&&d.owner!=='blue').sort((a,b)=>dh(a)-dh(b));
 // Seitenturm: ein Turm, der nicht der erste in der Reihenfolge ist; Truppen stehen 10 Felder davor
 const main=land[0]; let side=null; for(const d of land.slice(1)){ if(Math.hypot(d.pos.x-main.pos.x,d.pos.z-main.pos.z)>30){side=d;break;} } if(!side) return 'kein Seitenturm';
 side.owner=null; side.claim=null; side.prog=0;
 const dx=main.pos.x-side.pos.x, dz=main.pos.z-side.pos.z, n=Math.hypot(dx,dz), cx=side.pos.x+dx/n*10, cz=side.pos.z+dz/n*10;
 const tk=[0,1,2,3,4,5].map(i=>{ const p=freeSpot(cx+(i%3)*1.3-1.3,cz+Math.floor(i/3)*1.3,'tank',8,false); const u=spawn('tank','blue',p[0],p[1]); u.built=1; u.wave=true; return u; });
 cards.setStance('blue','advance',simTime); run(1.5); const t=cards.team('blue');
 R.frontZiel=t.obj.rig===main?'erster Turm':'anderes';
 const end=u=>u.path&&u.path.length?u.path[u.path.length-1]:null, to=(u,d)=>{const e=end(u);return e&&Math.hypot(e.x-d.pos.x,e.y-d.pos.z)<5;};
 R.zumSeitenturm=tk.filter(u=>u.side===side).length; R.zurFront=tk.filter(u=>!u.side&&(to(u,main)||Math.hypot(end(u)?.x-t.obj.x,end(u)?.y-t.obj.z)<8)).length;
 run(25); R.seitenturm=side.owner||'frei'; R.danachAbstecher=tk.filter(u=>u.alive&&u.side).length;
 // Sammeln hebt Abstecher auf
 cards.setStance('blue','gather',simTime); run(1.5); R.sammelnOhneAbstecher=tk.every(u=>!u.side);
 return JSON.stringify(R); } catch(e){ return 'ERR '+e.stack; } }"""
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8762'], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = await b.new_page(); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
            await pg.goto('http://localhost:8762/index.html'); await pg.wait_for_timeout(1500)
            print(await pg.evaluate('([s,c]) => __P.ev(s, c)', [JS, {}]), errs[:3])
    finally: srv.terminate()
asyncio.run(main())
