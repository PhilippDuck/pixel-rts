# Rush-Ziel-Einsätze (Napalm, Luftschlag, Nebelwand): Linie per zwei Tipps, Wirkung, KI-Ziel, automatisches Zielen nach 15 s; Wasser-Markierung. Vorher: bash build.sh
import asyncio, subprocess, time
from playwright.async_api import async_playwright
JS = r"""(cfg) => { try { const R={};
 const run=s=>{ for(let n=0;n<s*10;n++){ simStep(0.1); updateFx(0.1,0.1); } };
 Object.assign(career,{wins:2,deck:startDeck(),offer:null}); cardSplit=()=>0; startCards(); cards.state().noStash=true; params.paused=false; cards.tick=()=>{}; for (const u of units) if (!u.def.building) kill(u,true);
 const hq=units.find(u=>u.team==='blue'&&u.type==='hq'), rhq=units.find(u=>u.team==='red'&&u.type==='hq'); const m={x:(hq.pos.x+rhq.pos.x)/2,z:(hq.pos.z+rhq.pos.z)/2};
 const put=(t,team,x,z)=>{ const p=freeSpot(x,z,t,14,false); const u=spawn(t,team,p[0],p[1]); u.built=1; u.wave=false; return u; };
 // Napalm per zwei Tipps
 const inf=put('soldier','red',m.x,m.z), tk=put('tank','red',m.x,m.z+2);
 const b=cards.team('blue'); b.hand=['napalm','inf','tank']; b.queued=false; const r=cards.pick('blue',0,simTime,true); cardPlayed('blue',r); R.zielmodus=!!rushAim&&rushAim.kind; renderCards(true); R.hinweis=document.getElementById('cardBank').textContent;
 let tapAt=null; groundHit=()=>tapAt; tapAt=new THREE.Vector3(inf.pos.x-4,0,inf.pos.z); rushTap(0,0); tapAt=new THREE.Vector3(inf.pos.x+4,0,inf.pos.z+2); rushTap(0,0); R.nachTipps=!rushAim;
 run(8); R.napalm={infanterie:inf.alive?Math.round(inf.hp):'tot', panzer:Math.round(tk.hp)+'/'+TYPES.tank.hp};
 // Luftschlag gegen Panzer
 const t2=[0,1].map(i=>put('tank','red',m.x+6,m.z-4+i*2)); lineStrike('blue','bombrun',{x:t2[0].pos.x,z:t2[0].pos.z-1},{x:t2[1].pos.x,z:t2[1].pos.z+1}); run(4); R.luftschlag=t2.map(u=>u.alive?Math.round(u.hp):'tot');
 // Nebelwand senkt Trefferchance
 const sh=put('tank','blue',m.x-12,m.z-8), tg=put('tank','red',m.x-8,m.z-8); const h0=hitChance(sh,tg); lineStrike('red','smoke',{x:tg.pos.x,z:tg.pos.z-3},{x:tg.pos.x,z:tg.pos.z+3}); R.nebel=[Math.round(h0*100),Math.round(hitChance(sh,tg)*100)];
 // KI: Napalm zielt selbst
 run(0.5); const rd=cards.team('red'); rd.hand=['napalm','inf','tank']; const z0=zones.length; cards.pick('red',0,simTime,true); R.kiZielt=zones.length>z0;
 // Spieler zielt nicht: nach 15 s automatisch
 b.hand=['bombrun','inf','tank']; b.queued=false; cardPlayed('blue',cards.pick('blue',0,simTime,true)); R.pausiert=params.paused; R.leiste=document.getElementById('aimTxt').textContent.slice(0,30); document.getElementById('aimAuto').click(); R.autoZiel=!rushAim; R.weiter=!params.paused;
 // Wasser-Markierung bei Sammeln
 cards.setStance('blue','gather',simTime); const wk=findTile(m.x,m.z,k=>TH[k]<0&&WD[k]>=2,60,false); tapAt=new THREE.Vector3(wk[0],0,wk[1]); rushTap(0,0); R.seeMarke=!!(b.marks&&b.marks.gatherSea); R.landMarke=!!(b.marks&&b.marks.gather);
 return JSON.stringify(R); } catch(e){ return 'ERR '+e.stack; } }"""
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8759'], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = await b.new_page(); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
            await pg.goto('http://localhost:8759/index.html'); await pg.wait_for_timeout(1500)
            print(await pg.evaluate('([s,c]) => __P.ev(s, c)', [JS, {}]), errs[:3])
    finally: srv.terminate()
asyncio.run(main())
