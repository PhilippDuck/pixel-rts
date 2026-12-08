# Rush-Ziel-Einsätze (Napalm, Luftschlag, Nebelwand): Linie per zwei Tipps, Wirkung, KI-Ziel, automatisches Zielen nach 15 s; Wasser-Markierung. Vorher: bash build.sh
import asyncio, subprocess, time
from playwright.async_api import async_playwright
JS = r"""(cfg) => { try { const R={};
 const run=s=>{ for(let n=0;n<s*10;n++){ simStep(0.1); updateFx(0.1,0.1); } };
 const check=(ok,message)=>{if(!ok) throw new Error(message);};
 Object.assign(career,{wins:2,deck:startDeck(),offer:null,tutDone:true}); cardSplit=()=>0; startCards(); cards.state().noStash=true; params.paused=false; params.rushAuto=false; cards.tick=()=>{}; for (const u of units) if (!u.def.building) kill(u,true);
 const hq=units.find(u=>u.team==='blue'&&u.type==='hq'), rhq=units.find(u=>u.team==='red'&&u.type==='hq'); const m={x:(hq.pos.x+rhq.pos.x)/2,z:(hq.pos.z+rhq.pos.z)/2};
 const put=(t,team,x,z)=>{ const p=freeSpot(x,z,t,14,false); const u=spawn(t,team,p[0],p[1]); u.built=1; u.wave=false; return u; };
 // Napalm per zwei Tipps
 const inf=put('soldier','red',m.x,m.z), tk=put('tank','red',m.x,m.z+2);
 const b=cards.team('blue'); b.hand=['napalm','inf','tank']; b.queued=false; const r=cards.pick('blue',0,simTime,true); cardPlayed('blue',r); R.zielmodus=!!rushAim&&rushAim.kind; renderCards(true); R.hinweis=document.getElementById('cardBank').textContent;
 let tapAt=null; groundHit=()=>tapAt; tapAt=new THREE.Vector3(inf.pos.x-4,0,inf.pos.z); rushTap(0,0); tapAt=new THREE.Vector3(inf.pos.x+4,0,inf.pos.z+2); rushTap(0,0); R.nachTipps=!rushAim;
 const flight=airRuns[0], saved=JSON.parse(JSON.stringify(snapshot())).rushAir;
 check(flight?.kind==='napalm' && zones.length===0 && saved.strikes.length===4,'Napalm wirkt vor dem Abwurf.');
 renderAirStrikes(flight.start);
 check(airMeshes.has(flight) && tileAt(flight.a.x-flight.dx*flight.entry,flight.a.z-flight.dz*flight.entry)<0,
   'Der Flieger muss jenseits des Kartenrands starten.');
 renderAirStrikes(flight.pass+0.2);
 check(airMeshes.has(strikes[0]),'Der Abwurf ist nicht sichtbar.');
 run(Math.max(8,flight.end-simTime+0.1)); R.napalm={infanterie:inf.alive?Math.round(inf.hp):'tot', panzer:Math.round(tk.hp)+'/'+TYPES.tank.hp};
 check(!airRuns.includes(flight) && !airMeshes.has(flight),'Der Flieger verschwindet am Kartenrand nicht.');
 // Luftschlag gegen Panzer
 const t2=[0,1].map(i=>put('tank','red',m.x+6,m.z-4+i*2)); lineStrike('blue','bombrun',{x:t2[0].pos.x,z:t2[0].pos.z-1},{x:t2[1].pos.x,z:t2[1].pos.z+1}); run(4); R.luftschlag=t2.map(u=>u.alive?Math.round(u.hp):'tot');
 // Nebelwand senkt Trefferchance
 const sh=put('tank','blue',m.x-12,m.z-8), tg=put('tank','red',m.x-8,m.z-8); const h0=hitChance(sh,tg); lineStrike('red','smoke',{x:tg.pos.x,z:tg.pos.z-3},{x:tg.pos.x,z:tg.pos.z+3});
 check(!inSmoke(tg),'Der Nebel wirkt vor dem Abwurf.'); run(4); check(inSmoke(tg),'Der Nebel fehlt nach dem Abwurf.'); R.nebel=[Math.round(h0*100),Math.round(hitChance(sh,tg)*100)];
 // KI: Napalm zielt selbst
 const rd=cards.team('red'), r0=airRuns.length;
 memories[players.red.side].seen.set(sh,{type:'tank',team:'blue',x:sh.pos.x,z:sh.pos.z,t:simTime});
 rd.stash=['napalm']; cards.useStash('red',0,simTime); R.kiZielt=airRuns.length>r0;
 check(R.kiZielt,'Die KI startet ihren Napalm-Flieger nicht.');
 const land=freeSpot(hq.pos.x,hq.pos.z+4,'soldier',8,false);
 const troops=()=>units.filter(u=>u.alive&&(u.type==='soldier'||u.type==='atinf')&&u.team==='blue').length, beforeDrop=troops();
 lineStrike('blue','airdrop',{x:land[0],z:land[1]});
 const drop=strikes.at(-1); check(drop.drop&&drop.release<drop.t&&troops()===beforeDrop,'Die Trupps stehen vor dem Abwurf am Ziel.');
 run(drop.t-simTime+0.1); check(troops()===beforeDrop+2,'Nach dem Abwurf fehlen Fallschirmjäger.');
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
